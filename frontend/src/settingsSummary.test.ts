import type { SettingRead } from "./api";
import { groupSummary, type SummaryInput } from "./settingsSummary";

function setting(
  key: string,
  value: SettingRead["value"],
  overrides: Partial<SettingRead> = {},
): SettingRead {
  return {
    key,
    value,
    value_type: typeof value === "boolean" ? "bool" : "str",
    default: "",
    group: "Any",
    description: "",
    secret: false,
    advanced: false,
    choices: null,
    is_set: value !== "" && value !== null,
    ...overrides,
  };
}

function input(
  settings: SettingRead[] = [],
  overrides: Partial<SummaryInput> = {},
): SummaryInput {
  return {
    settings,
    bundled: false,
    problems: [],
    joinUrl: null,
    ...overrides,
  };
}

const NOT_SET =
  "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'";

test("Ultrastar Deluxe is named by the end of its folder", () => {
  expect(
    groupSummary(
      "Ultrastar Deluxe",
      input([
        setting("usdx.base_path", "C:\\Games\\Karaoke\\UltraStar Deluxe"),
      ]),
    ),
  ).toEqual({ text: "…\\Karaoke\\UltraStar Deluxe", problem: false });
});

test.each([
  [NOT_SET, "Folder not set"],
  [
    "'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe",
    "No ultrastardx.exe in the folder",
  ],
  [
    "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
    "A path is missing",
  ],
])("the Ultrastar Deluxe problem %s reads %s", (problem, text) => {
  expect(
    groupSummary(
      "Ultrastar Deluxe",
      input([setting("usdx.base_path", "C:\\nope")], { problems: [problem] }),
    ),
  ).toEqual({ text, problem: true });
});

test("an Ultrastar Deluxe whose paths were all typed in says so", () => {
  expect(
    groupSummary("Ultrastar Deluxe", input([setting("usdx.base_path", "")])),
  ).toEqual({ text: "Paths set one by one", problem: false });
});

test("a bundled Ultrastar Deluxe says where it comes from, or what is wrong with it", () => {
  expect(
    groupSummary("Ultrastar Deluxe", input([], { bundled: true })),
  ).toEqual({ text: "Comes with this installation", problem: false });
  for (const [problem, text] of [
    [
      "the bundled Ultrastar Deluxe is missing: C:\\x",
      "The program is missing",
    ],
    [
      "the bundled Ultrastar Deluxe is in a folder that is not plain ASCII: C:\\ä",
      "Cannot start songs from its folder",
    ],
    [
      "the bundled songs folder cannot be written to: C:\\x\\songs",
      "Its songs folder cannot be written to",
    ],
  ]) {
    expect(
      groupSummary(
        "Ultrastar Deluxe",
        input([], { bundled: true, problems: [problem] }),
      ),
    ).toEqual({ text, problem: true });
  }
});

test("Songs is the end of its folder, and how many more there are", () => {
  const folder = setting("songs.directory", "D:\\Karaoke\\Library\\songs");
  expect(groupSummary("Songs", input([folder]))).toEqual({
    text: "…\\Library\\songs",
    problem: false,
  });
  expect(
    groupSummary(
      "Songs",
      input([
        folder,
        setting("songs.additional_directories", "E:\\more\n\n  \nF:\\old"),
      ]),
    )?.text,
  ).toBe("…\\Library\\songs · 2 more folders");
  expect(
    groupSummary(
      "Songs",
      input([folder, setting("songs.additional_directories", "E:\\more")]),
    )?.text,
  ).toBe("…\\Library\\songs · 1 more folder");
});

test("a songs folder that is missing or not there is a problem", () => {
  expect(
    groupSummary(
      "Songs",
      input([setting("songs.directory", "")], {
        problems: ["'songs.directory' is not set"],
      }),
    ),
  ).toEqual({ text: "Folder not set", problem: true });
  expect(
    groupSummary(
      "Songs",
      input([setting("songs.directory", "D:\\gone")], {
        problems: ["'songs.directory' is not a directory: D:\\gone"],
      }),
    ),
  ).toEqual({ text: "Folder not found", problem: true });
  // A reader the status tells nothing still reads the plain fact.
  expect(
    groupSummary("Songs", input([setting("songs.directory", "")])),
  ).toEqual({ text: "Folder not set", problem: false });
});

test("Downloads says whose account and whose cookies", () => {
  expect(groupSummary("Downloads", input())?.text).toBe(
    "No USDB account · no browser cookies",
  );
  const password = setting("usdb.password", null, {
    secret: true,
    is_set: true,
  });
  expect(
    groupSummary(
      "Downloads",
      input([
        setting("usdb.username", "singer"),
        password,
        setting("downloads.cookies_from_browser", "firefox"),
      ]),
    ),
  ).toEqual({ text: "USDB: singer · Firefox cookies", problem: false });
  expect(
    groupSummary(
      "Downloads",
      input([
        setting("usdb.username", "singer"),
        { ...password, is_set: false },
      ]),
    )?.text,
  ).toBe("USDB: singer, no password · no browser cookies");
});

test("no line ever carries a secret, whatever a list holds", () => {
  // A list no backend sends: every secret with a value, and a secret under a
  // key a line reads as text.
  const settings = [
    setting("usdb.username", "hunter2", { secret: true }),
    setting("usdb.password", "hunter2", { secret: true }),
    setting("downloads.ytdlp_arguments", "--password hunter2", {
      secret: true,
    }),
    setting("auth.oidc_enabled", true),
    setting("auth.oidc_client_secret", "hunter2", { secret: true }),
    setting("auth.oidc_display_name", "hunter2", { secret: true }),
  ];
  for (const group of [
    "Ultrastar Deluxe",
    "Songs",
    "Downloads",
    "Karaoke",
    "Sound",
    "Host screen",
    "Single sign-on",
  ]) {
    expect(
      groupSummary(group, input(settings, { joinUrl: "http://a:1" }))?.text ??
        "",
    ).not.toContain("hunter2");
  }
});

test("Karaoke counts the singers", () => {
  expect(
    groupSummary(
      "Karaoke",
      input([setting("karaoke.player_colors", "blue,red,green,yellow")]),
    )?.text,
  ).toBe("4 singers at once");
  expect(
    groupSummary("Karaoke", input([setting("karaoke.player_colors", "blue")]))
      ?.text,
  ).toBe("1 singer at once");
});

test("Sound says the volume and only what is switched off", () => {
  const volume = setting("sound.master_volume", 80, { value_type: "int" });
  expect(
    groupSummary(
      "Sound",
      input([
        volume,
        setting("sound.reel_preview", true),
        setting("sound.effects", true),
      ]),
    )?.text,
  ).toBe("Volume 80%");
  expect(
    groupSummary(
      "Sound",
      input([
        volume,
        setting("sound.reel_preview", false),
        setting("sound.effects", false),
      ]),
    )?.text,
  ).toBe("Volume 80% · song preview off · sound effects off");
});

test("the host screen's line is the address as somebody would type it", () => {
  expect(
    groupSummary(
      "Host screen",
      input([], { joinUrl: "http://192.168.0.10:8080/" }),
    )?.text,
  ).toBe("Phones open 192.168.0.10:8080");
  expect(
    groupSummary(
      "Host screen",
      input([setting("host.check_for_updates", false)], {
        joinUrl: "https://party.example",
      }),
    )?.text,
  ).toBe("Phones open party.example · update check off");
  // Nothing known yet, nothing said.
  expect(groupSummary("Host screen", input())).toBeNull();
});

test("single sign-on is off, or on under the name of its button", () => {
  expect(
    groupSummary("Single sign-on", input([setting("auth.oidc_enabled", false)]))
      ?.text,
  ).toBe("Off");
  expect(
    groupSummary(
      "Single sign-on",
      input([
        setting("auth.oidc_enabled", true),
        setting("auth.oidc_display_name", "Company login"),
      ]),
    )?.text,
  ).toBe("On · Company login");
});

test("a group nobody wrote a line for has none", () => {
  expect(groupSummary("Brand new", input())).toBeNull();
});
