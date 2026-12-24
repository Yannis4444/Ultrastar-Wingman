import {
  choiceLabel,
  COOKIES_SETTING,
  labelize,
  SETTING_LINKS,
  settingPath,
} from "./settings";

test("the three settings that need an outside page link to it", () => {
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
  expect(Object.keys(SETTING_LINKS)).toHaveLength(3);
});

test.each([
  ["usdb.base_url", "Base URL"],
  ["usdb.username", "Username"],
  ["songs.additional_directories", "Additional directories"],
  ["usdx.base_path", "Base path"],
  ["usdx.ultrastar_db", "Ultrastar DB"],
  ["usdx.avatars_dir", "Avatars directory"],
  ["downloads.ytdlp_path", "yt-dlp path"],
  ["downloads.ytdlp_arguments", "yt-dlp arguments"],
  ["downloads.ffmpeg", "ffmpeg"],
  ["downloads.parallel", "Parallel"],
  ["auth.oidc_client_id", "OIDC client ID"],
  ["auth.oidc_enabled", "OIDC enabled"],
  ["host.check_for_updates", "Check for updates"],
])("labelize(%s) is %s", (key, label) => {
  expect(labelize(key)).toBe(label);
});

test("a key that outgrew its name keeps it and says what it does", () => {
  expect(labelize("sound.reel_preview")).toBe("Song preview");
  // Only that exact key: another one ending the same way is labelled as ever.
  expect(labelize("other.reel_preview")).toBe("Reel preview");
});

test("the sound effects switch says which effects", () => {
  expect(labelize("sound.effects")).toBe("Sound effects");
  // The volume beside it keeps its generic label.
  expect(labelize("sound.effects_volume")).toBe("Effects volume");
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
