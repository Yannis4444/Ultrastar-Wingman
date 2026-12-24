import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, type ComponentType } from "react";
import type { SettingRead } from "../api";
import {
  listSettingsOptions,
  listSettingsQueryKey,
  usdxStatusOptions,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { Icon, type IconName } from "../components/icons";
import JoinUrlField from "../components/JoinUrlField";
import KaraokeSlotsField from "../components/KaraokeSlotsField";
import LoudnessPassRow from "../components/LoudnessPassRow";
import PageHeader from "../components/PageHeader";
import RunUsdxRow from "../components/RunUsdxRow";
import SettingField from "../components/SettingField";
import VideoQualityField from "../components/VideoQualityField";
import VolumeField from "../components/VolumeField";
import { BUNDLED_USDX_NOTE } from "../errors";
import { useSettingFromHash } from "../hooks/useSettingFromHash";
import { useWingmanEvent, type WingmanEvent } from "../hooks/useWingmanEvents";
import "./Settings.css";

interface SettingChanged extends WingmanEvent {
  key: string;
  value: SettingRead["value"];
}

/** Task-first page order; unknown groups land at the end in registry order. */
const GROUP_ORDER = [
  "Karaoke",
  "Host",
  "Sound",
  "Songs",
  "USDX",
  "USDB",
  "Downloads",
  "Auth",
];

/** One glyph per section, so a group is found by shape before it is read. */
const GROUP_ICONS: Record<string, IconName> = {
  Karaoke: "users",
  Host: "tv",
  Sound: "volume",
  Songs: "music",
  USDX: "mic",
  USDB: "globe",
  Downloads: "download",
  Auth: "shield",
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
  USDX: RunUsdxRow,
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

/** The group a Wingman that brings its own Ultrastar Deluxe has no settings
    in, and keeps anyway: its Launch row still has a job. */
const USDX_GROUP = "USDX";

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

  useSettingFromHash(settings.data !== undefined);

  useWingmanEvent<SettingChanged>("setting.changed", ({ key, value }) => {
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

  const renderField = (setting: SettingRead) => {
    const Field = CUSTOM_FIELDS[setting.key] ?? SettingField;
    const Action = mayManage ? SETTING_ACTIONS[setting.key] : undefined;
    return (
      <Fragment key={setting.key}>
        <Field setting={setting} readOnly={!mayManage} />
        {Action && <Action />}
      </Fragment>
    );
  };

  if (auth.loaded && !mayView) {
    return (
      <div className="settings-page">
        <PageHeader title="Settings" back="/user" />
        <p className="settings-notice">
          Wingman's settings are for the host. Log in on the User tab, or ask
          the host to give your account the rights.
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
        <p className="error-notice settings-notice" role="alert">
          Could not load the settings.
        </p>
      )}

      {groups.map(([group, rows]) => {
        const Action = GROUP_ACTIONS[group];
        // Both halves keep the registry's order; the split only decides which
        // of the two a setting is listed in.
        const plain = rows.filter((setting) => !setting.advanced);
        const advanced = rows.filter((setting) => setting.advanced);
        return (
          // Open by default: the host collapses what they do not care about,
          // and nothing is hidden from a first-time visit.
          <details key={group} className="settings-group" open>
            <summary>
              <Icon
                name={GROUP_ICONS[group] ?? "gear"}
                className="settings-group-icon"
              />
              {/* No count: a group renders as many rows as its settings need,
                  and "1" above four slot rows was simply wrong. */}
              <span className="settings-group-name">{group}</span>
            </summary>
            {Action && <Action readOnly={!mayManage} bundled={bundled} />}
            {/* Where the path fields would be, saying why they are not. */}
            {group === USDX_GROUP && bundled && (
              <p className="section-note settings-bundled-note">
                {BUNDLED_USDX_NOTE}
                {usdxDir !== null && <> It is in {usdxDir}.</>}
              </p>
            )}
            {plain.map(renderField)}
            {advanced.length > 0 && (
              // Closed by default, and inside the group it belongs to rather
              // than in an "Advanced" section of its own: a host looking for
              // the USDX executable still looks under USDX.
              <details className="settings-advanced">
                <summary>Advanced</summary>
                {advanced.map(renderField)}
              </details>
            )}
          </details>
        );
      })}
    </div>
  );
}
