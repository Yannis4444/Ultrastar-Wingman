import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import type {
  BuiltInTagUpdate,
  PlayerRead,
  TagList,
  TagPermissionInput,
  TagRead,
  TagUpdate,
} from "../api";
import {
  createTagMutation,
  deleteTagMutation,
  listTagsOptions,
  listTagsQueryKey,
  listUsersOptions,
  replaceTagPermissionsMutation,
  updateBuiltInTagMutation,
  updateTagMutation,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import ConfirmModal from "../components/ConfirmModal";
import EditorActions from "../components/EditorActions";
import { GRAY_TICKS_NOTE, THROUGH_USER } from "../components/GroupCapabilities";
import GroupSquare from "../components/GroupSquare";
import { Icon, PICKER_ICON_NAMES } from "../components/icons";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import PageHeader from "../components/PageHeader";
import PlayerAvatar from "../components/PlayerAvatar";
import RowButton from "../components/RowButton";
import {
  askForAccess,
  errorDetail,
  errorMessage,
  groupMessage,
} from "../errors";
import { ADMIN, GUEST, TRUSTED_GROUP_ID, USER, isBuiltIn } from "../groups";
import { useGroups } from "../hooks/useGroups";
import { useUserLookup } from "../hooks/useUserLookup";
import { useWingmanEvent } from "../hooks/useWingmanEvents";
import { leaveDeleted } from "../leaveDeleted";
import {
  type BuiltInTagId,
  BUILT_IN_TAGS,
  builtInTags,
  DEFAULT_BUILT_IN_TAGS,
  isBuiltInTagId,
  KIND_OPTIONS,
  TAG_COLORS,
  tagColorClass,
  tagGlyph,
  type TagColor,
} from "../tags";
// The checkbox cells and the hint are the capability list's (§4), so every
// grid of checkboxes in the app sits on the same metrics.
import "../components/GroupCapabilities.css";
import "./Tags.css";
import "./TagEditor.css";

type Action = TagPermissionInput["action"];

/**
 * The three rights, in the order §7 puts them, with the sentence that says what
 * denying one does to somebody else. The wording matters more here than
 * anywhere else on the page: `view_songs` is the only one that hides content.
 */
const ACTIONS: { action: Action; label: string; description: string }[] = [
  {
    action: "view",
    label: "See tag",
    description:
      "The tag exists for them: it can be filtered on, and it shows on a song.",
  },
  {
    action: "view_songs",
    label: "See songs",
    description:
      "They may see the songs carrying it at all. Untick it and those songs are gone from the list, the search, and the reel.",
  },
  {
    action: "assign",
    label: "Tag songs",
    description:
      "They may put the tag on a song and take it off again. Needs See tag as well.",
  },
];

const COLOR_LABELS: Record<TagColor, string> = {
  neutral: "Neutral",
  blue: "Blue",
  pink: "Pink",
  gold: "Gold",
};

/**
 * What a fresh tag is for before anybody says otherwise, written out here and
 * copied from no existing tag: everybody knows it and sees its songs, Trusted
 * may set it. Starting from "nobody" would be worse than useless: a
 * `tags.manage` holder who is not an administrator would not be granted `view`
 * on the tag they just made, and it would disappear from their own list. User's
 * row reaches every account, Trusted's members included; Trusted's *Tag songs*
 * is drawn and sent only while the group exists (the host may have deleted it).
 */
const NEW_TAG_GRANTS: [Action, string][] = [
  ["view", GUEST],
  ["view", USER],
  ["view_songs", GUEST],
  ["view_songs", USER],
  ["assign", TRUSTED_GROUP_ID],
];

type Subject = "group" | "user";

/** One grant, as a string so a draft is a plain `Set`. */
function grantKey(action: Action, kind: Subject, id: string): string {
  return `${action}|${kind}|${id}`;
}

/** A grant key back into the row the API wants. */
function grantRow(entry: string): TagPermissionInput {
  const [action, kind, ...rest] = entry.split("|");
  const id = rest.join("|");
  return kind === "group"
    ? { action: action as Action, group_id: id }
    : { action: action as Action, user_id: id };
}

function sameGrants(left: Set<string>, right: Set<string>): boolean {
  return (
    left.size === right.size && [...left].every((entry) => right.has(entry))
  );
}

/** One account named on the tag. `username` is null when the account is gone —
 *  the row stays so the grant can be taken away on purpose rather than by
 *  accident. */
interface Person {
  id: string;
  username: string | null;
  playerId: string | null;
  avatarVersion: number | null;
}

/** What the tag looked like when the draft was seeded, to measure a PATCH
 *  against. Not the latest answer from the server: somebody else recolouring
 *  the tag must not be undone by a reader who only touched the name. */
interface Draft {
  name: string;
  icon: string | null;
  color: TagColor;
  showInList: boolean;
  hideByDefault: boolean;
}

const NEW_DRAFT: Draft = {
  name: "",
  icon: null,
  color: "neutral",
  showInList: false,
  hideByDefault: false,
};

/** `PlayerAvatar` wants a player; a person named on a tag is an account that
 *  may not have one. Without a player id there is no picture to ask for, so the
 *  initial letter is the whole avatar. */
function asPlayer(person: Person): PlayerRead {
  return {
    id: person.playerId ?? "",
    name: person.username ?? "?",
    registered: true,
    hidden: false,
    has_avatar: person.playerId !== null && person.avatarVersion !== null,
    avatar_version: person.avatarVersion,
  };
}

/**
 * The tag editor, at `/user/tags/new`, `/user/tags/:tagId` — and, on the eight
 * reserved ids, on a built-in mark or facet.
 *
 * The built-in half is its own component rather than a dozen `builtIn &&`
 * branches threaded through the 500 lines below: of that form it keeps at most
 * three controls, and everything else (the name, the icon picker, the hiding,
 * the matrix, the people rows, Delete, the duplicate-name error, the draft
 * measured against a base) exists for a `tags` row it does not have.
 * The pieces they do share are the shared classes and `tagColorClass`, so the
 * fork costs no duplicated logic. The dispatch happens before either one's
 * hooks, so neither renders a form it then has to unpick.
 */
export default function TagEditor() {
  const { tagId } = useParams();
  if (tagId !== undefined && isBuiltInTagId(tagId))
    return <BuiltInTagEditor builtInId={tagId} />;
  return <RealTagEditor />;
}

/**
 * One tag: what it is called, what it looks like, and who it is for. Serves
 * both `/user/tags/new` and `/user/tags/:tagId` — the sections are the same
 * either way, only the way out differs (create and go to the tag, or save and
 * stay). A §6 sub-page gated on `tags.manage`.
 */
function RealTagEditor() {
  const { tagId } = useParams();
  const creating = tagId === undefined;
  const draftId = tagId ?? "new";
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const auth = useAuth();
  const allowed = auth.loaded && auth.can("tags.manage");

  // A create ends on the tag it made, at a route of its own — so React is free
  // to remount this component and the fact that the press landed has to travel
  // with the navigation rather than in a `useState`. Without it the row falls
  // through to "Nothing has changed yet." on the tag that press has just made,
  // which reads as a Save that did nothing.
  const justCreated =
    (useLocation().state as { created?: boolean } | null)?.created === true;

  const tags = useQuery({ ...listTagsOptions(), enabled: allowed });
  const groups = useGroups(allowed);
  // One row per group but Admin, in the backend's one order (§9.4): Admin
  // holds every tag by rule and is no subject a row could name.
  const groupRows = (groups.data?.groups ?? []).filter(
    (group) => group.id !== ADMIN,
  );
  const listed = new Set(groupRows.map((group) => group.id));

  // There is no GET /tags/{id}: the listing is the one request, and it is the
  // one the admin list already made.
  const found = tags.data?.tags.find((tag) => tag.id === tagId);

  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [color, setColor] = useState<TagColor>("neutral");
  const [showInList, setShowInList] = useState(false);
  const [hideByDefault, setHideByDefault] = useState(false);
  const [grants, setGrants] = useState<Set<string>>(new Set());
  const [people, setPeople] = useState<Person[]>([]);
  // Which groups the people named on the tag are in, for the warnings about
  // them — asked only once there is somebody to know it of.
  const accounts = useQuery({
    ...listUsersOptions(),
    enabled: allowed && auth.can("users.view") && people.length > 0,
  });
  const [base, setBase] = useState<Draft>(NEW_DRAFT);
  const [baseGrants, setBaseGrants] = useState<Set<string>>(new Set());
  const [seeded, setSeeded] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** Take the draft from a tag the server answered with. */
  const seedFrom = (tag: TagRead) => {
    const next = new Set<string>();
    const named: Person[] = [];
    for (const row of tag.permissions ?? []) {
      if (row.user_id !== null) {
        next.add(grantKey(row.action, "user", row.user_id));
        if (!named.some((person) => person.id === row.user_id))
          named.push({
            id: row.user_id,
            username: row.username,
            playerId: row.player_id ?? null,
            avatarVersion: row.avatar_version ?? null,
          });
      } else if (row.group_id !== null) {
        // Kept even for a group the listing does not hold: it is drawn
        // nowhere and left out of the body (`permissionRows`).
        next.add(grantKey(row.action, "group", row.group_id));
      }
      // A row naming neither a group nor an account is dropped rather than sent
      // back: the API refuses a subjectless row, and it would take every other
      // row of the PUT down with it.
    }
    setName(tag.name);
    setIcon(tag.icon);
    setColor(tag.color as TagColor);
    setShowInList(tag.show_in_list);
    setHideByDefault(tag.hide_by_default);
    setGrants(next);
    setBaseGrants(new Set(next));
    setPeople(named);
    setBase({
      name: tag.name.trim(),
      icon: tag.icon,
      color: tag.color as TagColor,
      showInList: tag.show_in_list,
      hideByDefault: tag.hide_by_default,
    });
    setError(null);
    setSaved(false);
  };

  // Seeded once, and re-seeded when the page is reused for another tag. A
  // `tags.changed` refetch while somebody is typing must not rewrite the field
  // under their cursor, so the draft is tagged with the id it came from.
  if (seeded !== draftId) {
    if (creating) {
      setSeeded(draftId);
      const next = new Set(
        NEW_TAG_GRANTS.map(([action, group]) =>
          grantKey(action, "group", group),
        ),
      );
      setName("");
      setIcon(null);
      setColor("neutral");
      setShowInList(false);
      setHideByDefault(false);
      setGrants(next);
      setBaseGrants(new Set());
      setPeople([]);
      setBase(NEW_DRAFT);
      setError(null);
      setSaved(false);
    } else if (found !== undefined) {
      setSeeded(draftId);
      seedFrom(found);
    }
  }

  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: listTagsQueryKey() });

  useWingmanEvent("tags.changed", refresh);
  // The count the delete confirmation names is on the listing too.
  useWingmanEvent("song_tags.changed", refresh);

  const { search, setSearch, searching, suggestions, clear } =
    useUserLookup(allowed);
  /** Where the keyboard goes on once somebody was picked from the matches. */
  const searchField = useRef<HTMLInputElement>(null);

  const create = useMutation(createTagMutation());
  const update = useMutation(updateTagMutation());
  const replace = useMutation(replaceTagPermissionsMutation());
  const remove = useMutation({
    ...deleteTagMutation(),
    onSuccess: () => {
      // Out of the cache first, so nothing draws a tag that is gone.
      queryClient.setQueryData<TagList>(listTagsQueryKey(), (old) =>
        old === undefined
          ? old
          : { ...old, tags: old.tags.filter((tag) => tag.id !== tagId) },
      );
      refresh();
      leaveDeleted(navigate, "/user/tags");
    },
    onError: (cause) =>
      setError(errorMessage(cause, "Could not delete the tag.")),
  });

  const trimmed = name.trim();

  /** The cells of the icon picker: the allowlist, and after it the tag's own
   *  glyph when that is one the picker does not offer — a tag made before the
   *  list changed keeps its icon choosable rather than losing it on the next
   *  save. Keyed to the *saved* icon, not the live choice: trying another glyph
   *  must not make the cell the reader came in on vanish from the grid. */
  const pickerIcons: readonly string[] = useMemo(
    () =>
      base.icon !== null &&
      !(PICKER_ICON_NAMES as readonly string[]).includes(base.icon)
        ? [...PICKER_ICON_NAMES, base.icon]
        : PICKER_ICON_NAMES,
    [base.icon],
  );

  const has = (action: Action, kind: Subject, id: string) =>
    grants.has(grantKey(action, kind, id));

  /** A box drawn ticked on User's behalf: in the row of a person or of a group
   *  that adds to User, an action User holds on this tag and the row has no
   *  grant of its own for. It is locked and never sent. */
  const throughUser = (action: Action, kind: Subject, id: string) =>
    !(kind === "group" && isBuiltIn(id)) &&
    has(action, "group", USER) &&
    !has(action, kind, id);

  /** What a subject ends up with on this tag: its own row, or User's. */
  const holds = (action: Action, kind: Subject, id: string) =>
    has(action, kind, id) || throughUser(action, kind, id);

  const toggle = (action: Action, kind: Subject, id: string, on: boolean) => {
    setSaved(false);
    setGrants((old) => {
      const next = new Set(old);
      if (on) next.add(grantKey(action, kind, id));
      else next.delete(grantKey(action, kind, id));
      return next;
    });
  };

  /** Only what the reader actually changed — a PATCH names nothing else, and an
   *  explicit `icon: null` is the only way to clear one. */
  const changes = (): TagUpdate => {
    const body: TagUpdate = {};
    if (trimmed !== base.name) body.name = trimmed;
    if (icon !== base.icon) body.icon = icon;
    if (color !== base.color) body.color = color;
    if (showInList !== base.showInList) body.show_in_list = showInList;
    if (hideByDefault !== base.hideByDefault)
      body.hide_by_default = hideByDefault;
    return body;
  };

  const permissionRows = (): TagPermissionInput[] =>
    [...grants]
      .map(grantRow)
      // A row for a group `GET /groups` does not hold (deleted since, or a hand
      // edit) is left out: the backend would refuse it as `unknown_group` and
      // take every other row of the write down with it. Admin is no subject
      // either (`not_assignable`).
      .filter(
        (row) =>
          row.group_id == null ||
          (row.group_id !== ADMIN &&
            (groups.data === undefined || listed.has(row.group_id))),
      );

  const fieldsChanged = Object.keys(changes()).length > 0;
  const grantsChanged = !sameGrants(grants, baseGrants);
  const pending = creating || fieldsChanged || grantsChanged;
  /** A save that landed: this one, or the create this page was arrived at by. */
  const acknowledged = saved || (justCreated && !pending && !saving);

  /** Why Save is grey, in the row that is always on screen: a disabled button
   *  that does not say why reads as a broken app — and so is a Save that can be
   *  pressed from anywhere in the form and goes nowhere without a word, which
   *  is what the `error` line points at (the sentence itself is the
   *  `role="alert"` notice at the head of the form, not a copy in here). */
  const saveNote = saving
    ? "Saving…"
    : trimmed === ""
      ? "It needs a name before it can be saved."
      : error !== null
        ? "It did not go through. The message at the top of the page says why."
        : !pending && !acknowledged
          ? "Nothing has changed yet."
          : null;

  const save = async () => {
    if (trimmed === "" || !pending) return;
    setSaving(true);
    setError(null);
    try {
      if (creating) {
        const made = await create.mutateAsync({
          body: {
            name: trimmed,
            icon,
            color,
            show_in_list: showInList,
            hide_by_default: hideByDefault,
            permissions: permissionRows(),
          },
        });
        // Into the cache before the route changes, so the editor at the new URL
        // has its tag whether or not React kept this component mounted — and
        // whether or not the refetch below brings it back (a manager who did
        // not grant themselves "See tag" is not shown their own tag).
        queryClient.setQueryData<TagList>(listTagsQueryKey(), (old) =>
          old === undefined
            ? // The built-ins are the listing's other half; without an answer to
              // seed them from, their defaults are what the app draws anyway.
              { tags: [made], built_ins: [] }
            : {
                ...old,
                tags: [...old.tags.filter((tag) => tag.id !== made.id), made],
              },
        );
        setSeeded(made.id);
        seedFrom(made);
        refresh();
        // `created`, so the action row acknowledges the press on the other side
        // of the navigation (`justCreated`).
        void navigate(`/user/tags/${encodeURIComponent(made.id)}`, {
          replace: true,
          state: { created: true },
        });
        return;
      }
      let latest = found;
      const body = changes();
      if (Object.keys(body).length > 0)
        latest = await update.mutateAsync({
          path: { tag_id: tagId },
          body,
        });
      if (grantsChanged)
        latest = await replace.mutateAsync({
          path: { tag_id: tagId },
          body: { permissions: permissionRows() },
        });
      if (latest !== undefined) seedFrom(latest);
      setSaved(true);
      refresh();
    } catch (cause) {
      setSaved(false);
      setError(
        errorDetail(cause) === "duplicate_tag_name"
          ? `A tag called "${trimmed}" already exists. Pick another name.`
          : // A group deleted since the page read them (`unknown_group`).
            groupMessage(cause, "Could not save the tag."),
      );
    } finally {
      setSaving(false);
    }
  };

  /** Everybody the group rows and the people rows speak for, by name. */
  const subjects: { name: string; kind: Subject; id: string }[] = [
    ...groupRows.map((group) => ({
      name: group.name,
      kind: "group" as const,
      id: group.id,
    })),
    ...people.map((person) => ({
      name: person.username ?? "a deleted account",
      kind: "user" as const,
      id: person.id,
    })),
  ];

  // A tagger who may not see the songs they tag loses each one the moment they
  // tag it, and cannot untag it again. The weaker "the filter is always empty"
  // warning skips those: it would say the same thing about the same people. A
  // group's members and every named person also hold User's rows, so both are
  // measured with them. A person's other groups may show them the songs as
  // well, and an administrator sees every song. A reader who may not list the
  // accounts cannot know either, so nothing is claimed about a person then
  // rather than something that may be false.
  const maySeeThroughGroup = (id: string) => {
    const account = accounts.data?.users.find((user) => user.id === id);
    return (
      account === undefined ||
      account.groups.some(
        (group) => group === ADMIN || has("view_songs", "group", group),
      )
    );
  };
  const cannotSeeSongs = (subject: { kind: Subject; id: string }) =>
    !holds("view_songs", subject.kind, subject.id) &&
    !(subject.kind === "user" && maySeeThroughGroup(subject.id));
  const lockedOut = subjects.filter(
    (subject) =>
      holds("assign", subject.kind, subject.id) && cannotSeeSongs(subject),
  );
  const emptyFilter = subjects.filter(
    (subject) =>
      holds("view", subject.kind, subject.id) &&
      cannotSeeSongs(subject) &&
      // A ticked Tag songs is what sends somebody to the warning above.
      !holds("assign", subject.kind, subject.id),
  );

  const grayTicks = subjects.some((subject) =>
    ACTIONS.some(({ action }) => throughUser(action, subject.kind, subject.id)),
  );

  const named = new Set(people.map((person) => person.id));
  const matches = (suggestions.data?.users ?? []).filter(
    (user) => !named.has(user.id),
  );
  // Every song carrying the tag, the ones this manager may not see included:
  // what a delete takes the tag off is not what the assignments listing shows.
  const songs = found?.song_count ?? 0;

  const submit = () => {
    // The same door `save` keeps: a save that would turn straight around again
    // is nothing to press.
    if (trimmed === "" || !pending || saving) return;
    void save();
  };
  // Only once the listing has answered and still does not know this tag: a
  // draft already seeded keeps its form, including the tag a manager has just
  // hidden from themselves.
  const gone =
    !creating && tags.isSuccess && found === undefined && seeded !== draftId;

  return (
    <div className="tags-page tag-editor">
      <PageHeader title={creating ? "New tag" : "Edit tag"} back="/user/tags" />

      {/* Nothing until /auth/me answered: `can` says yes while it is in flight. */}
      {auth.loaded && (
        <>
          {!allowed && (
            <p className="settings-notice">
              Tags are set up by trusted accounts and the host.{" "}
              {askForAccess(auth.user)}
            </p>
          )}

          {allowed && (
            <>
              {tags.isPending && <Loading />}

              {tags.isError && (
                <LoadError
                  className="tags-notice"
                  message="Could not load the tags."
                  error={tags.error}
                  onRetry={() => void tags.refetch()}
                />
              )}

              {gone && (
                <p className="error-notice tags-notice" role="alert">
                  This tag is gone.{" "}
                  <Link to="/user/tags">Back to the tags</Link>
                </p>
              )}

              {seeded === draftId && (
                <>
                  {error && (
                    <p className="error-notice tags-notice" role="alert">
                      {error}
                    </p>
                  )}

                  <form
                    className="tag-editor-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      submit();
                    }}
                  >
                    <label className="tag-editor-field">
                      <span>Name</span>
                      <input
                        className="text-input text-input-quiet"
                        value={name}
                        maxLength={32}
                        onChange={(event) => {
                          setSaved(false);
                          setName(event.target.value);
                        }}
                      />
                    </label>

                    <h2 id="tag-icon">Icon</h2>
                    <div
                      className="tag-icons"
                      role="group"
                      aria-labelledby="tag-icon"
                    >
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="No icon"
                        aria-pressed={icon === null}
                        onClick={() => {
                          setSaved(false);
                          setIcon(null);
                        }}
                      >
                        <Icon name="close" />
                      </button>
                      {pickerIcons.map((glyph) => (
                        <button
                          key={glyph}
                          type="button"
                          className="icon-button"
                          aria-label={glyph}
                          aria-pressed={icon === glyph}
                          onClick={() => {
                            setSaved(false);
                            setIcon(glyph);
                          }}
                        >
                          {/* The colour rides on the glyph, not on the cell:
                              the cell's hover repaints `color`, and a chosen
                              cell must keep the tag's colour under the
                              pointer. */}
                          <Icon
                            name={tagGlyph(glyph)}
                            className={
                              icon === glyph ? tagColorClass(color) : undefined
                            }
                          />
                        </button>
                      ))}
                    </div>

                    <h2 id="tag-colour">Color</h2>
                    <div
                      className="tag-colours"
                      role="radiogroup"
                      aria-labelledby="tag-colour"
                    >
                      {TAG_COLORS.map((option) => (
                        <label
                          key={option}
                          className={`tag-colour ${tagColorClass(option)}`}
                        >
                          <input
                            type="radio"
                            className="visually-hidden"
                            name="tag-colour"
                            value={option}
                            checked={color === option}
                            onChange={() => {
                              setSaved(false);
                              setColor(option);
                            }}
                          />
                          <span className="tag-colour-text">
                            <Icon name={tagGlyph(icon)} />
                            {COLOR_LABELS[option]}
                          </span>
                        </label>
                      ))}
                    </div>

                    <div className="tag-flags">
                      <label className="tag-check">
                        <input
                          type="checkbox"
                          checked={showInList}
                          onChange={(event) => {
                            setSaved(false);
                            setShowInList(event.target.checked);
                          }}
                        />
                        <span>Show in song list</span>
                      </label>
                      <p className="tag-flag-hint">
                        Every song carrying the tag wears its icon on the song
                        list, beside the favorite heart. Leave it off for a tag
                        most songs would end up with.
                      </p>
                      <label className="tag-check">
                        <input
                          type="checkbox"
                          checked={hideByDefault}
                          onChange={(event) => {
                            setSaved(false);
                            setHideByDefault(event.target.checked);
                          }}
                        />
                        <span>Hide songs by default</span>
                      </label>
                      <p className="tag-flag-hint">
                        The songs stay out of the song list and the reel until
                        somebody asks for them in the filter. Everybody who may
                        see the tag can still find them.
                      </p>
                    </div>

                    <h2 id="tag-permissions">Permissions</h2>
                    <p className="perm-hint">
                      Administrators are not in the table: they see every tag
                      and may set every one, so nothing here can hide a song
                      from the host.
                    </p>
                    {/* What each column means, said once above both grids. */}
                    <dl className="tag-actions">
                      {ACTIONS.map(({ action, label, description }) => (
                        <div key={action} className="tag-action">
                          <dt>{label}</dt>
                          <dd id={`tag-perm-${action}`}>{description}</dd>
                        </div>
                      ))}
                    </dl>
                    {/* The rows wait for `GET /groups`; without it the grid
                        would be a bare head reading as "no groups at all". */}
                    {groups.isPending && <Loading />}
                    {groups.isError && (
                      <LoadError
                        className="tags-notice"
                        message="Could not load the groups."
                        error={groups.error}
                        onRetry={() => void groups.refetch()}
                      />
                    )}
                    {/* One row per group, the three actions as its columns:
                        the people grid's shape, so any number of groups fits
                        and groups and people read alike (§9.4). */}
                    <div className="tag-people tag-groups">
                      <div className="tag-people-head" aria-hidden="true">
                        <span />
                        <span />
                        {ACTIONS.map(({ action, label }) => (
                          <span key={action} className="tag-people-head-cell">
                            {label}
                          </span>
                        ))}
                        <span />
                      </div>
                      <ul
                        className="tag-people-list"
                        aria-labelledby="tag-permissions"
                      >
                        {groupRows.map((group) => (
                          <li key={group.id} className="tag-people-row">
                            <GroupSquare groupId={group.id} />
                            {/* A name the host typed may be cut short here;
                                the title gives it back. */}
                            <span
                              className="tag-person-name"
                              title={group.name}
                            >
                              {group.name}
                            </span>
                            {ACTIONS.map(({ action, label }) => {
                              const locked = throughUser(
                                action,
                                "group",
                                group.id,
                              );
                              const reasonId = `tag-perm-${action}-${group.id}-reason`;
                              return (
                                // A label, so the tap target is the whole cell
                                // and not just the box in the middle of it.
                                <label className="perm-cell" key={action}>
                                  <input
                                    type="checkbox"
                                    aria-label={`${label} for ${group.name}`}
                                    aria-describedby={
                                      locked
                                        ? `tag-perm-${action} ${reasonId}`
                                        : `tag-perm-${action}`
                                    }
                                    checked={
                                      locked || has(action, "group", group.id)
                                    }
                                    disabled={locked}
                                    title={locked ? THROUGH_USER : undefined}
                                    onChange={(event) =>
                                      toggle(
                                        action,
                                        "group",
                                        group.id,
                                        event.target.checked,
                                      )
                                    }
                                  />
                                  {locked && (
                                    <span
                                      className="visually-hidden"
                                      id={reasonId}
                                    >
                                      {THROUGH_USER}
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                            {/* The people rows' trailing control column,
                                empty: a group is not taken off a tag, its
                                boxes are. */}
                            <span />
                          </li>
                        ))}
                      </ul>
                    </div>

                    {grayTicks && (
                      <p className="section-note">{GRAY_TICKS_NOTE}</p>
                    )}

                    {lockedOut.length > 0 && (
                      <p className="tag-warning">
                        {lockedOut.map((subject) => subject.name).join(", ")}{" "}
                        may tag songs without seeing them: a song would vanish
                        the moment they tag it, and they could not undo it. Tick
                        See songs as well.
                      </p>
                    )}
                    {emptyFilter.length > 0 && (
                      <p className="tag-warning">
                        {emptyFilter.map((subject) => subject.name).join(", ")}{" "}
                        may see the tag but none of its songs, so the filter for
                        it is always empty.
                      </p>
                    )}

                    <h2 id="tag-people">Specific people</h2>
                    <p className="tag-editor-hint">
                      One account at a time, on top of what its groups already
                      hold.
                    </p>

                    <label className="tag-editor-field">
                      <span>Add people</span>
                      <input
                        ref={searchField}
                        className="text-input text-input-quiet"
                        type="search"
                        placeholder="Search by username"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        // The list below follows the typing. Enter would be the
                        // form's Save.
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.preventDefault();
                        }}
                      />
                    </label>

                    {searching && (
                      <>
                        {suggestions.isPending && <Loading />}
                        {suggestions.isError && (
                          <p className="error-notice tags-notice" role="alert">
                            Could not search for accounts.
                          </p>
                        )}
                        {suggestions.isSuccess && matches.length === 0 && (
                          <p className="tag-editor-hint">
                            {(suggestions.data?.users ?? []).length > 0
                              ? "Everybody matching that is already on the tag."
                              : "No account matches that."}
                          </p>
                        )}
                        {matches.length > 0 && (
                          <ul
                            className="tag-matches"
                            aria-label="Matching accounts"
                          >
                            {matches.map((user) => (
                              <li key={user.id}>
                                <div className="tag-match-row">
                                  <PlayerAvatar
                                    player={asPlayer({
                                      id: user.id,
                                      username: user.username,
                                      playerId: user.player_id,
                                      avatarVersion: user.avatar_version,
                                    })}
                                  />
                                  <span className="tag-person-name">
                                    {user.username}
                                  </span>
                                  <RowButton
                                    icon="user-plus"
                                    label={`Add ${user.username}`}
                                    field={searchField}
                                    onClick={() => {
                                      setSaved(false);
                                      setPeople((old) => [
                                        ...old,
                                        {
                                          id: user.id,
                                          username: user.username,
                                          playerId: user.player_id,
                                          avatarVersion: user.avatar_version,
                                        },
                                      ]);
                                      // A person is added to be given
                                      // something, and nothing is worth less
                                      // than a row of empty boxes.
                                      setGrants((old) =>
                                        new Set(old).add(
                                          grantKey("view", "user", user.id),
                                        ),
                                      );
                                      clear();
                                    }}
                                  />
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}

                    {people.length === 0 ? (
                      <p className="tag-editor-hint">
                        Nobody is named on this tag on their own. The groups
                        above decide.
                      </p>
                    ) : (
                      <div className="tag-people">
                        <div className="tag-people-head" aria-hidden="true">
                          <span />
                          <span />
                          {ACTIONS.map(({ action, label }) => (
                            <span key={action} className="tag-people-head-cell">
                              {label}
                            </span>
                          ))}
                          <span />
                        </div>
                        <ul
                          className="tag-people-list"
                          aria-labelledby="tag-people"
                        >
                          {people.map((person) => {
                            const who = person.username ?? "a deleted account";
                            return (
                              <li key={person.id} className="tag-people-row">
                                <PlayerAvatar player={asPlayer(person)} />
                                <span className="tag-person-name">{who}</span>
                                {ACTIONS.map(({ action, label }) => {
                                  const locked = throughUser(
                                    action,
                                    "user",
                                    person.id,
                                  );
                                  const reasonId = `tag-perm-${action}-${person.id}-reason`;
                                  return (
                                    <label className="perm-cell" key={action}>
                                      <input
                                        type="checkbox"
                                        aria-label={`${label} for ${who}`}
                                        aria-describedby={
                                          locked
                                            ? `tag-perm-${action} ${reasonId}`
                                            : `tag-perm-${action}`
                                        }
                                        checked={
                                          locked ||
                                          has(action, "user", person.id)
                                        }
                                        disabled={locked}
                                        title={
                                          locked ? THROUGH_USER : undefined
                                        }
                                        onChange={(event) =>
                                          toggle(
                                            action,
                                            "user",
                                            person.id,
                                            event.target.checked,
                                          )
                                        }
                                      />
                                      {locked && (
                                        <span
                                          className="visually-hidden"
                                          id={reasonId}
                                        >
                                          {THROUGH_USER}
                                        </span>
                                      )}
                                    </label>
                                  );
                                })}
                                <RowButton
                                  icon="close"
                                  label={`Remove ${who}`}
                                  danger
                                  onClick={() => {
                                    setSaved(false);
                                    setPeople((old) =>
                                      old.filter(
                                        (other) => other.id !== person.id,
                                      ),
                                    );
                                    setGrants((old) => {
                                      const next = new Set(old);
                                      for (const { action } of ACTIONS)
                                        next.delete(
                                          grantKey(action, "user", person.id),
                                        );
                                      return next;
                                    });
                                  }}
                                />
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {/* Save and Delete on one line at the bottom of the screen,
                        the shared row of every full-page editor. Inside the
                        form: Save is its submit button, and anything after it
                        would end up below the row once the reader reaches the
                        foot. */}
                    <EditorActions
                      note={saveNote}
                      saved={acknowledged}
                      saveDisabled={trimmed === "" || !pending || saving}
                    >
                      {!creating && (
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={remove.isPending}
                          onClick={() => setDeleting(true)}
                        >
                          Delete tag
                        </button>
                      )}
                    </EditorActions>
                  </form>
                </>
              )}
            </>
          )}
        </>
      )}

      {deleting && (
        <ConfirmModal
          title="Delete tag"
          message={
            songs === 0
              ? `Delete "${base.name}"? No song carries it, so nothing but the tag itself goes. Everybody it was granted to loses it.`
              : `Delete "${base.name}"? It comes off the ${songs === 1 ? "one song" : `${songs} songs`} carrying it and everybody it was granted to loses it. The songs themselves stay in the library.`
          }
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setDeleting(false);
            remove.mutate({ path: { tag_id: tagId ?? "" } });
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </div>
  );
}

/**
 * What a built-in is, in about two lines on a phone: whose mark it is or where
 * the value comes from, which is why the page below holds a control or three
 * and not the tag editor's dozen.
 */
const BUILT_IN_WHY: Record<BuiltInTagId, string> = {
  favorites:
    "Everybody sees a heart on their own favorites only. You can change its color and where it shows.",
  sung: "Everybody sees a microphone on songs they sang. You can change its color and where it shows.",
  duet: "Wingman knows a duet by its song file. You can change the mark's color and where it shows.",
  video:
    "Wingman marks songs that come with a video. You can change the mark's color and where it shows.",
  genre:
    "Wingman reads the genre from the song file. The song's own view shows it either way.",
  language:
    "Wingman reads the language from the song file. The song's own view shows it either way.",
  edition:
    "Wingman reads the edition from the song file. The song's own view shows it either way.",
  decade:
    "Wingman works out the decade from the year in the song file. A song without a year has none.",
};

/** What *Show in song list* does, per kind. A mark is one reader's own; a facet
 *  is a fact about the song and is off the rows until somebody wants it. */
const SHOW_IN_LIST_HINT: Record<"mark" | "boolean", string> = {
  mark: "Draws the mark in the song list. When this is off, the filter still works.",
  boolean: "Draws the mark on every such song in the song list.",
};

/**
 * A built-in — a mark or one of the six facets — at `/user/tags/favorites`,
 * `/user/tags/duet`, `/user/tags/genre` and the rest. A tag id is 32 hex
 * characters, so none of the eight words can ever be one, and they share the
 * tag rows' idiom without being tags.
 *
 * One form, three shapes: what it holds is exactly the options the kind has
 * (`KIND_OPTIONS`, mirroring the backend), because a `PATCH` naming any other
 * one is a 422.
 */
function BuiltInTagEditor({ builtInId }: { builtInId: BuiltInTagId }) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const allowed = auth.loaded && auth.can("tags.manage");

  // The same listing the admin page made: there is no GET for one built-in
  // either, and all eight come down with the tags.
  const tags = useQuery({ ...listTagsOptions(), enabled: allowed });
  const stored = builtInTags(tags.data?.built_ins)[builtInId];

  const kind = BUILT_IN_TAGS[builtInId].kind;
  const options = KIND_OPTIONS[kind];
  const hasColor = options.includes("color");
  const hasShowInList = options.includes("show_in_list");
  const hasShowInFilter = options.includes("show_in_filter");

  const [color, setColor] = useState<TagColor>("neutral");
  const [showInList, setShowInList] = useState(true);
  const [showInFilter, setShowInFilter] = useState(true);
  // What the server last said, to measure the fields against — so a save
  // somebody else made does not come back as "you have unsaved changes".
  const [base, setBase] = useState({
    color: "neutral" as TagColor,
    showInList: true,
    showInFilter: true,
  });
  const [seeded, setSeeded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Seeded once, and re-seeded when the page is reused for another built-in. A
  // `tags.changed` refetch while somebody is choosing must not move the pills
  // under their hand, so the draft is tagged with the built-in it came from.
  if (tags.isSuccess && seeded !== builtInId) {
    const latest = {
      color: stored.color as TagColor,
      showInList: stored.show_in_list,
      showInFilter: stored.show_in_filter,
    };
    setSeeded(builtInId);
    setColor(latest.color);
    setShowInList(latest.showInList);
    setShowInFilter(latest.showInFilter);
    setBase(latest);
    setError(null);
    setSaved(false);
  }

  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: listTagsQueryKey() });
  useWingmanEvent("tags.changed", refresh);

  const update = useMutation(updateBuiltInTagMutation());

  const pending =
    color !== base.color ||
    showInList !== base.showInList ||
    showInFilter !== base.showInFilter;

  const save = async () => {
    if (!pending) return;
    setError(null);
    // Only the options this kind has: a colour on *Genre* is a 422, and it is
    // the one place a client can get that wrong.
    const body: BuiltInTagUpdate = {};
    if (hasColor) body.color = color;
    if (hasShowInList) body.show_in_list = showInList;
    if (hasShowInFilter) body.show_in_filter = showInFilter;
    try {
      const answered = await update.mutateAsync({
        path: { built_in_id: builtInId },
        body,
      });
      // The response is the shape every built-in has, so an option this kind
      // has not got comes back null; the defaults stand in rather than a cast.
      const fallback = DEFAULT_BUILT_IN_TAGS[builtInId];
      const latest = {
        color: (answered.color ?? fallback.color) as TagColor,
        showInList: answered.show_in_list ?? fallback.show_in_list,
        showInFilter: answered.show_in_filter ?? fallback.show_in_filter,
      };
      setColor(latest.color);
      setShowInList(latest.showInList);
      setShowInFilter(latest.showInFilter);
      setBase(latest);
      setSaved(true);
      refresh();
    } catch (cause) {
      setSaved(false);
      setError(errorMessage(cause, "Could not save the built-in."));
    }
  };

  const glyph = BUILT_IN_TAGS[builtInId].icon;
  const name = BUILT_IN_TAGS[builtInId].name;

  return (
    <div className="tags-page tag-editor">
      <PageHeader title={name} back="/user/tags" />

      {/* Nothing until /auth/me answered: `can` says yes while it is in flight. */}
      {auth.loaded && (
        <>
          {!allowed && (
            <p className="settings-notice">
              Tags are set up by trusted accounts and the host.{" "}
              {askForAccess(auth.user)}
            </p>
          )}

          {allowed && (
            <>
              {tags.isPending && <Loading />}

              {tags.isError && (
                <LoadError
                  className="tags-notice"
                  message="Could not load the tags."
                  error={tags.error}
                  onRetry={() => void tags.refetch()}
                />
              )}

              {seeded === builtInId && (
                <>
                  {error && (
                    <p className="error-notice tags-notice" role="alert">
                      {error}
                    </p>
                  )}

                  <form
                    className="tag-editor-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save();
                    }}
                  >
                    <p className="tag-editor-hint">{BUILT_IN_WHY[builtInId]}</p>

                    {hasColor && (
                      <>
                        <h2 id="tag-colour">Color</h2>
                        <div
                          className="tag-colours"
                          role="radiogroup"
                          aria-labelledby="tag-colour"
                        >
                          {TAG_COLORS.map((option) => (
                            <label
                              key={option}
                              className={`tag-colour ${tagColorClass(option)}`}
                            >
                              <input
                                type="radio"
                                className="visually-hidden"
                                name="tag-colour"
                                value={option}
                                checked={color === option}
                                onChange={() => {
                                  setSaved(false);
                                  setColor(option);
                                }}
                              />
                              <span className="tag-colour-text">
                                <Icon name={glyph} />
                                {COLOR_LABELS[option]}
                              </span>
                            </label>
                          ))}
                        </div>
                      </>
                    )}

                    <div className="tag-flags">
                      {hasShowInList && (
                        <>
                          <label className="tag-check">
                            <input
                              type="checkbox"
                              checked={showInList}
                              onChange={(event) => {
                                setSaved(false);
                                setShowInList(event.target.checked);
                              }}
                            />
                            <span>Show in song list</span>
                          </label>
                          <p className="tag-flag-hint">
                            {kind === "mark"
                              ? SHOW_IN_LIST_HINT.mark
                              : SHOW_IN_LIST_HINT.boolean}
                          </p>
                        </>
                      )}

                      {hasShowInFilter && (
                        <>
                          <label className="tag-check">
                            <input
                              type="checkbox"
                              checked={showInFilter}
                              onChange={(event) => {
                                setSaved(false);
                                setShowInFilter(event.target.checked);
                              }}
                            />
                            <span>Show in filter</span>
                          </label>
                          <p className="tag-flag-hint">
                            {kind === "valued"
                              ? `Adds a chip for ${name} to the Filter panel, with the values in your library.`
                              : `Adds a chip for ${name} to the Filter panel.`}
                          </p>
                        </>
                      )}
                    </div>

                    {/* The same sticky row as every other editor, with nothing
                        beside Save: a built-in cannot be deleted. */}
                    <EditorActions
                      note={
                        update.isPending
                          ? "Saving…"
                          : error !== null
                            ? "It did not go through. The message at the top of the page says why."
                            : !pending && !saved
                              ? "Nothing has changed yet."
                              : null
                      }
                      saved={saved}
                      saveDisabled={!pending || update.isPending}
                    />
                  </form>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
