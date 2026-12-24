import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState, type ComponentType } from "react";
import type { SettingRead } from "../api";
import {
  getJoinInfoOptions,
  listSettingsOptions,
  listSettingsQueryKey,
  usdxStatusOptions,
  usdxStatusQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { Icon, type IconName } from "../components/icons";
import JoinUrlField from "../components/JoinUrlField";
import KaraokeSlotsField from "../components/KaraokeSlotsField";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import LoudnessPassRow from "../components/LoudnessPassRow";
import PageHeader from "../components/PageHeader";
import RunUsdxRow from "../components/RunUsdxRow";
import SettingField from "../components/SettingField";
import VideoQualityField from "../components/VideoQualityField";
import VolumeField from "../components/VolumeField";
import {
  BUNDLED_USDX_NOTE,
  usdxFieldProblems,
  usdxGroupProblems,
} from "../errors";
import { useSettingFromHash } from "../hooks/useSettingFromHash";
import { useWingmanEvent, type WingmanEvent } from "../hooks/useWingmanEvents";
import {
  COOKIES_REPLACED_NOTE,
  COOKIES_SETTING,
  readOpenFolds,
  SONGS_FOLDER_SETTING,
  writeOpenFold,
  YTDLP_OPTIONS_SETTING,
} from "../settings";
import {
  groupSummary,
  SINGLE_SIGN_ON_NEEDED,
  singleSignOnGaps,
  type SummaryInput,
} from "../settingsSummary";
import "./Settings.css";

interface SettingChanged extends WingmanEvent {
  key: string;
  value: SettingRead["value"];
}

/** The group a Wingman that brings its own Ultrastar Deluxe has no settings
    in, and keeps anyway: its Open row still has a job. */
const USDX_GROUP = "Ultrastar Deluxe";

/**
 * The page's order, by need: what a song cannot start without, then what
 * brings songs in, then the party, then what most hosts never open. Unknown
 * groups land at the end in registry order.
 */
const GROUP_ORDER = [
  USDX_GROUP,
  "Songs",
  "Downloads",
  "Karaoke",
  "Sound",
  "Host screen",
  "Single sign-on",
];

/** One glyph per section, so a group is found by shape before it is read. */
const GROUP_ICONS: Record<string, IconName> = {
  [USDX_GROUP]: "mic",
  Songs: "music",
  Downloads: "download",
  Karaoke: "users",
  Sound: "volume",
  "Host screen": "tv",
  "Single sign-on": "shield",
};

/** What a group's fold of seldom-used settings says first, where the rows in
    it need a word in common. */
const FOLD_NOTES: Record<string, string | undefined> = {
  [USDX_GROUP]:
    "Leave these empty. Each one replaces a path Wingman works out from the folder above.",
};

/**
 * Settings whose stored form is not what a person should be typing, or whose
 * effect only makes sense next to something the registry cannot know (the
 * address the join URL currently resolves to). Everything else is rendered
 * from its value type alone.
 */
const CUSTOM_FIELDS: Record<
  string,
  ComponentType<{ setting: SettingRead; readOnly: boolean }> | undefined
> = {
  "karaoke.player_colors": KaraokeSlotsField,
  // A volume is set by ear against the room; a number box turns "a bit quieter"
  // into typing, tabbing and typing again.
  "sound.master_volume": VolumeField,
  "sound.music_volume": VolumeField,
  "sound.preview_volume": VolumeField,
  "sound.effects_volume": VolumeField,
  "host.join_url": JoinUrlField,
  "downloads.video_format": VideoQualityField,
};

/**
 * Rows a section opens with that are not settings at all. They belong to the
 * area they act on, not to a page of their own.
 */
const GROUP_ACTIONS: Record<
  string,
  ComponentType<{ readOnly: boolean; bundled: boolean }> | undefined
> = {
  [USDX_GROUP]: RunUsdxRow,
};

/**
 * Rows that follow one setting, for what that setting cannot do by itself.
 * Not settings, so drawn only for `settings.manage`: there is nothing in them
 * to read without pressing it. The Normalize loudness switch tags every
 * download; the row under it tags the songs that were there before.
 */
const SETTING_ACTIONS: Record<string, ComponentType | undefined> = {
  "downloads.normalize_loudness": LoudnessPassRow,
};

/** A change to one of these moves what `GET /karaoke/status` reports. */
function movesStatus(key: string): boolean {
  return key.startsWith("usdx.") || key === SONGS_FOLDER_SETTING;
}

function groupRank(group: string): number {
  const index = GROUP_ORDER.indexOf(group);
  return index === -1 ? GROUP_ORDER.length : index;
}

export default function Settings() {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const mayView = auth.can("settings.view");
  const mayManage = auth.can("settings.manage");

  // `auth.loaded`: `can` says yes while /auth/me is in flight, and a guest
  // would fire the request only to flash a 403.
  const settings = useQuery({
    ...listSettingsOptions(),
    enabled: auth.loaded && mayView,
  });
  // The setup banner's own query and cache entry. A Wingman that brings its
  // own Ultrastar Deluxe lists no USDX settings, and this is how the page
  // tells that apart from a list that has not arrived.
  const status = useQuery({
    ...usdxStatusOptions(),
    enabled: auth.loaded && mayView && auth.can("songs.view"),
  });
  const bundled = status.data?.bundled === true;
  const usdxDir = status.data?.usdx_dir ?? null;
  // The address phones open, for the Host screen's line. `JoinUrlField`'s own
  // query and cache entry.
  const join = useQuery({
    ...getJoinInfoOptions(),
    enabled: auth.loaded && mayView,
  });

  // What the reader did to a group on this visit. Not kept: the page opens the
  // way it always opens, every group closed under one line of how it is set,
  // and a group with a problem open by itself.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // The folds of seldom-used settings this device left open, and how each
  // stands on this visit once it was opened or closed, which outranks both that
  // memory and a problem that opened it.
  const [folds, setFolds] = useState(readOpenFolds);
  const [foldToggled, setFoldToggled] = useState<Record<string, boolean>>({});

  const openedByLink = useSettingFromHash(settings.data !== undefined);

  useWingmanEvent<SettingChanged>("setting.changed", ({ key, value }) => {
    // A folder that was just saved may not exist: ask again whether a song
    // can start, so the field says so itself.
    if (movesStatus(key))
      void queryClient.invalidateQueries({ queryKey: usdxStatusQueryKey() });
    // A secret arrives masked as null: refetch instead of writing that mask
    // (and a guessed `is_set`) into the cache.
    if (value === null) {
      void queryClient.invalidateQueries({ queryKey: listSettingsQueryKey() });
      return;
    }
    queryClient.setQueryData<SettingRead[]>(listSettingsQueryKey(), (old) =>
      old?.map((row) => (row.key === key ? { ...row, value } : row)),
    );
  });

  // A group's settings stay in the order the backend declares them; only the
  // groups themselves are sorted.
  const groups = useMemo(() => {
    const byGroup = new Map<string, SettingRead[]>();
    for (const setting of settings.data ?? []) {
      const rows = byGroup.get(setting.group);
      if (rows) rows.push(setting);
      else byGroup.set(setting.group, [setting]);
    }
    // Not before the settings themselves: a lone USDX section on a page that
    // is still loading would be the only thing on it.
    if (bundled && settings.data !== undefined && !byGroup.has(USDX_GROUP)) {
      byGroup.set(USDX_GROUP, []);
    }
    return [...byGroup].sort(([a], [b]) => groupRank(a) - groupRank(b));
  }, [settings.data, bundled]);

  const problems = useMemo(
    () => status.data?.problems ?? [],
    [status.data?.problems],
  );
  // Said under the field that fixes each, and at the head of the Ultrastar
  // Deluxe group where no field does.
  const groupProblems = useMemo(() => usdxGroupProblems(problems), [problems]);
  // Single sign-on switched on without its provider or its client: the two
  // fields the login button waits for say so, the way an empty folder does.
  const fieldProblems = useMemo(() => {
    const byField = usdxFieldProblems(problems);
    for (const key of singleSignOnGaps(settings.data ?? []))
      byField[key] = { text: SINGLE_SIGN_ON_NEEDED, missing: true };
    return byField;
  }, [problems, settings.data]);
  // The host's own yt-dlp options may name a cookie source, which the page
  // cannot see: while there are any, the Browser cookies field says what that
  // would mean for it.
  const ownYtdlpOptions =
    settings.data?.find((row) => row.key === YTDLP_OPTIONS_SETTING)?.is_set ===
    true;

  const summaryInput: SummaryInput = {
    settings: settings.data ?? [],
    bundled,
    problems: status.data?.problems ?? null,
    joinUrl: join.data?.url ?? null,
  };

  const renderField = (setting: SettingRead) => {
    const Custom = CUSTOM_FIELDS[setting.key];
    const Action = mayManage ? SETTING_ACTIONS[setting.key] : undefined;
    return (
      <Fragment key={setting.key}>
        {Custom ? (
          <Custom setting={setting} readOnly={!mayManage} />
        ) : (
          <SettingField
            setting={setting}
            readOnly={!mayManage}
            problem={fieldProblems[setting.key]}
            note={
              setting.key === COOKIES_SETTING && ownYtdlpOptions
                ? COOKIES_REPLACED_NOTE
                : undefined
            }
          />
        )}
        {Action && <Action />}
      </Fragment>
    );
  };

  if (auth.loaded && !mayView) {
    return (
      <div className="settings-page">
        <PageHeader title="Settings" back="/user" />
        <p className="settings-notice">
          {auth.user === null
            ? "Wingman's settings are for the host. Log in on the User tab, or ask the host to give your account the rights."
            : "You may not see Wingman's settings. Ask the host for access."}
        </p>
      </div>
    );
  }

  return (
    <div className="settings-page page-foot">
      <PageHeader title="Settings" back="/user" />

      {mayView && !mayManage && (
        <p className="settings-notice">
          You can see the settings but not change them.
        </p>
      )}

      {settings.isError && (
        <LoadError
          className="settings-notice"
          message="Could not load the settings."
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      )}

      {/* Said once for the page: no field has a Save button to look for. */}
      {mayManage && settings.data !== undefined && (
        <p className="section-note settings-saves">
          Changes save as you make them.
        </p>
      )}

      {mayView && settings.isPending && <Loading />}

      {groups.map(([group, rows]) => {
        const Action = GROUP_ACTIONS[group];
        // Both halves keep the registry's order; the split only decides which
        // of the two a setting is listed in.
        const plain = rows.filter((setting) => !setting.advanced);
        const advanced = rows.filter((setting) => setting.advanced);
        const summary = groupSummary(group, summaryInput);
        // Closed, so the page is seven lines and not seven screens: the
        // owner's request of 2026-12-24 that it not overwhelm a host who is
        // no technician. A group that keeps a song from starting opens by
        // itself: the one thing on the page that has to be done must not wait
        // behind a tap.
        const open = toggled[group] ?? summary?.problem === true;
        // A stored value behind Advanced that does not work (a program file
        // that is not there) opens the fold it is in: the sentence under that
        // field is the only place that says which field it is.
        const foldOpen =
          foldToggled[group] ??
          (folds.has(group) ||
            advanced.some(
              (setting) => fieldProblems[setting.key]?.missing === false,
            ));
        const marked =
          summary?.problem === true || summary?.unfinished === true;
        return (
          <details
            key={group}
            className="settings-group"
            open={open}
            // Also how a link to one setting is heard: `useSettingFromHash`
            // opens the element itself, and the page follows.
            onToggle={(event) => {
              // React hands the Advanced fold's own `toggle` on to this one,
              // which says nothing about the group: a fold this device left
              // open would close a group that has a problem.
              if (event.target !== event.currentTarget) return;
              const now = event.currentTarget.open;
              setToggled((old) =>
                old[group] === now ? old : { ...old, [group]: now },
              );
            }}
          >
            <summary>
              <Icon
                name={GROUP_ICONS[group] ?? "gear"}
                className="settings-group-icon"
              />
              <span className="settings-group-head">
                {/* No count: a group renders as many rows as its settings
                    need, and "1" above four slot rows was simply wrong. */}
                <span className="settings-group-name">{group}</span>
                {/* How the group is set, in a few words. Drawn for a closed
                    group alone (`Settings.css`): an open one says it in its
                    fields. */}
                {summary !== null && (
                  <span
                    className={
                      marked
                        ? "settings-group-state settings-group-state-problem"
                        : "settings-group-state"
                    }
                  >
                    {marked && <Icon name="alert" />}
                    {/* In pieces, so a line too long for the row gives way in
                        the name and keeps what it says about the group. */}
                    <span className="settings-group-state-text">
                      <span className="settings-group-state-parts">
                        {summary.parts.map((part, index) => (
                          <span
                            // A line's pieces never move: the index is theirs.
                            key={index}
                            className={`settings-group-state-part${
                              part.cut === null
                                ? " settings-group-state-keep"
                                : part.cut === "start"
                                  ? " settings-group-state-from-start"
                                  : ""
                            }`}
                          >
                            {/* The dot between two pieces, real text so the
                                line reads the same when it is read out or
                                copied; `Settings.css` places it. */}
                            {index > 0 && (
                              <span className="settings-group-state-dot">
                                {" \u00b7 "}
                              </span>
                            )}
                            {part.cut === "start" ? (
                              // Cut at its start (`Settings.css`), read left
                              // to right all the same.
                              <bdo dir="ltr">{part.text}</bdo>
                            ) : (
                              part.text
                            )}
                          </span>
                        ))}
                      </span>
                    </span>
                  </span>
                )}
              </span>
            </summary>
            {Action && <Action readOnly={!mayManage} bundled={bundled} />}
            {/* Where the path fields would be, saying why they are not. */}
            {group === USDX_GROUP && bundled && (
              <p className="section-note settings-bundled-note">
                {BUNDLED_USDX_NOTE}
                {usdxDir !== null && <> It is in {usdxDir}.</>}
              </p>
            )}
            {/* What is wrong and has no field to stand under. */}
            {group === USDX_GROUP && groupProblems.length > 0 && (
              <div
                className="error-notice settings-group-problems"
                role="status"
              >
                {groupProblems.map((sentence) => (
                  <p key={sentence}>{sentence}</p>
                ))}
              </div>
            )}
            {plain.map(renderField)}
            {advanced.length > 0 && (
              // Closed until this device opens it, and inside the group it
              // belongs to rather than in a section of its own: a host looking
              // for the program file still looks under Ultrastar Deluxe.
              <details
                className="settings-advanced"
                open={foldOpen}
                onToggle={(event) => {
                  const now = event.currentTarget.open;
                  // Whoever opened it, it holds for the visit: a fold a
                  // problem opened must not shut on the reader who has just
                  // fixed that problem in it.
                  setFoldToggled((old) =>
                    old[group] === now ? old : { ...old, [group]: now },
                  );
                  // The page's own doing (a problem, the device's memory, a
                  // link to a setting in here) is not the reader's choice, and
                  // is not remembered as one.
                  const byLink = openedByLink(event.currentTarget);
                  if (byLink || now === foldOpen) return;
                  writeOpenFold(group, now);
                  setFolds(readOpenFolds());
                }}
              >
                <summary>Advanced</summary>
                {FOLD_NOTES[group] !== undefined && (
                  <p className="section-note settings-fold-note">
                    {FOLD_NOTES[group]}
                  </p>
                )}
                {advanced.map(renderField)}
              </details>
            )}
          </details>
        );
      })}
    </div>
  );
}
