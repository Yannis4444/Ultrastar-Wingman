import {
  choiceLabel,
  COOKIES_SETTING,
  isMultiline,
  isPath,
  labelize,
  pathTail,
  readOpenFolds,
  SETTING_LINKS,
  settingPath,
  writeOpenFold,
} from "./settings";

beforeEach(() => window.localStorage.clear());

test("the settings that need an outside page link to it", () => {
  expect(SETTING_LINKS["downloads.ytdlp_arguments"]).toEqual({
    label: "Help with yt-dlp options",
    href: "https://yannis4444.github.io/Ultrastar-Wingman/help/downloads/#pass-your-own-options-to-yt-dlp",
  });
  expect(SETTING_LINKS[COOKIES_SETTING]).toEqual({
    label: "Help with browser cookies",
    href: "https://yannis4444.github.io/Ultrastar-Wingman/help/downloads/#use-a-browsers-cookies",
  });
  // The public site, never the backend's `usdb.base_url`.
  expect(SETTING_LINKS["usdb.username"]).toEqual({
    label: "Open usdb.animux.de",
    href: "https://usdb.animux.de/",
  });
  // What to do when no phone can open the address, and the whole single
  // sign-on setup: both too long for a line under a field.
  expect(SETTING_LINKS["host.join_url"]).toEqual({
    label: "Help with connecting phones",
    href: "https://yannis4444.github.io/Ultrastar-Wingman/start/join/#the-qr-code-has-the-wrong-address",
  });
  expect(SETTING_LINKS["auth.oidc_enabled"]).toEqual({
    label: "Help with single sign-on",
    href: "https://yannis4444.github.io/Ultrastar-Wingman/people/single-sign-on/",
  });
  expect(Object.keys(SETTING_LINKS)).toHaveLength(5);
});

// The words a host would use, not the key's: a folder, a program, an address.
test.each([
  ["usdx.base_path", "Ultrastar Deluxe folder"],
  ["usdx.executable", "Program file"],
  ["usdx.avatars_dir", "Pictures folder"],
  ["usdx.songs_dir", "Ultrastar Deluxe's songs folder"],
  ["usdx.ultrastar_db", "Scores file"],
  ["songs.directory", "Songs folder"],
  ["songs.additional_directories", "Other song folders"],
  ["usdb.username", "USDB username"],
  ["usdb.password", "USDB password"],
  ["usdb.base_url", "USDB address"],
  ["downloads.video_format", "Video quality"],
  ["downloads.normalize_loudness", "Even out loudness"],
  ["downloads.parallel", "Downloads at once"],
  ["downloads.ytdlp_path", "yt-dlp program"],
  ["downloads.ytdlp_arguments", "Extra yt-dlp options"],
  ["downloads.ffmpeg", "ffmpeg program"],
  ["karaoke.player_colors", "Singers at once"],
  ["karaoke.rest_skipped_songs", "Give skipped songs a rest"],
  ["host.join_url", "Address for phones"],
  ["auth.oidc_enabled", "Offer single sign-on"],
  ["auth.oidc_issuer", "Provider address"],
  ["auth.oidc_client_id", "Client ID"],
  ["auth.oidc_display_name", "Login button name"],
])("labelize(%s) is %s", (key, label) => {
  expect(labelize(key)).toBe(label);
});

// A key nobody named still gets a label out of its last segment.
test.each([
  ["usdx.config_file", "Config file"],
  ["karaoke.fair_wishes", "Fair wishes"],
  ["host.check_for_updates", "Check for updates"],
  ["sound.master_volume", "Master volume"],
  ["other.base_url", "Base URL"],
  ["other.ytdlp_path", "yt-dlp path"],
  ["other.oidc_client_id", "OIDC client ID"],
  ["other.avatars_dir", "Avatars directory"],
])("labelize(%s) falls back to %s", (key, label) => {
  expect(labelize(key)).toBe(label);
});

test("a key that outgrew its name keeps it and says what it does", () => {
  expect(labelize("sound.reel_preview")).toBe("Song preview");
  // Only that exact key: another one ending the same way is labelled as ever.
  expect(labelize("other.reel_preview")).toBe("Reel preview");
});

test("the sound effects switch says which effects", () => {
  expect(labelize("sound.effects")).toBe("Sound effects");
  // And the volume under it says whose it is, like the switch it follows.
  expect(labelize("sound.effects_volume")).toBe("Sound effects volume");
  expect(labelize("sound.preview_volume")).toBe("Song preview volume");
});

test("a key without a group prefix still gets a label", () => {
  expect(labelize("parallel_downloads")).toBe("Parallel downloads");
});

test("a choice is called by its name, and an unnamed one by its value", () => {
  expect(labelize(COOKIES_SETTING)).toBe("Browser cookies");
  expect(choiceLabel(COOKIES_SETTING, "")).toBe("Not selected");
  expect(choiceLabel(COOKIES_SETTING, "firefox")).toBe("Firefox");
  expect(choiceLabel(COOKIES_SETTING, "netscape")).toBe("netscape");
  expect(choiceLabel("other.setting", "raw")).toBe("raw");
});

test("a setting's address is the page with its key as the hash", () => {
  expect(settingPath(COOKIES_SETTING)).toBe(
    "/settings#downloads.cookies_from_browser",
  );
});

test("a setting holds several lines by its key, not by its description", () => {
  expect(isMultiline("songs.additional_directories")).toBe(true);
  expect(isMultiline("songs.directory")).toBe(false);
  // Its description mentions lines nowhere, and a sentence that did would
  // still not turn it into a textarea.
  expect(isMultiline("downloads.ytdlp_arguments")).toBe(false);
});

test("the settings that hold a path are known, and nothing else is one", () => {
  expect(isPath("usdx.base_path")).toBe(true);
  expect(isPath("songs.directory")).toBe(true);
  expect(isPath("usdb.username")).toBe(false);
  // Several paths, one per line: a textarea, which shows its start.
  expect(isPath("songs.additional_directories")).toBe(false);
});

test.each([
  ["C:\\Games\\Karaoke\\UltraStar Deluxe", "…\\Karaoke\\UltraStar Deluxe"],
  ["C:\\Karaoke\\songs", "C:\\Karaoke\\songs"],
  ["/home/host/karaoke/usdx/songs", "…/usdx/songs"],
  ["D:/songs/", "D:/songs"],
  ["  C:\\a\\b\\c\\d\\  ", "…\\c\\d"],
  ["songs", "songs"],
  ["", ""],
])("the end of the path %s is %s", (path, tail) => {
  expect(pathTail(path)).toBe(tail);
});

test("a fold a device opened is remembered, per group", () => {
  expect(readOpenFolds()).toEqual(new Set());

  writeOpenFold("Downloads", true);
  writeOpenFold("Songs", true);
  expect(readOpenFolds()).toEqual(new Set(["Downloads", "Songs"]));

  writeOpenFold("Downloads", false);
  expect(readOpenFolds()).toEqual(new Set(["Songs"]));
});

test("whatever else is stored there reads as no fold open", () => {
  for (const stored of ["{", '"Songs"', '{"Songs":true}', "[1,null]"]) {
    window.localStorage.setItem("wingman.settings.folds", stored);
    expect(readOpenFolds()).toEqual(new Set());
  }
});
