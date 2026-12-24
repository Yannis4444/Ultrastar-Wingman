import type { SettingRead } from "./api";
import {
  groupSummary,
  singleSignOnGaps,
  type SummaryInput,
} from "./settingsSummary";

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
  ).toMatchObject({
    text: "…\\Karaoke\\UltraStar Deluxe",
    // A path gives way at its start: its end is the folder's own name.
    parts: [{ text: "…\\Karaoke\\UltraStar Deluxe", cut: "start" }],
    problem: false,
  });
});

test.each([
  [NOT_SET, "Folder not set"],
  [
    "'usdx.base_path' holds no ultrastardx.exe: C:\\nope\\ultrastardx.exe",
    "No ultrastardx.exe in the folder",
  ],
  // The override under Advanced: the folder may be right, and is not blamed.
  [
    "'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe",
    "Program file not found",
  ],
  // A program typed in by hand and no folder: still the folder to fill in.
  [
    "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
    "Folder not set",
  ],
])("the Ultrastar Deluxe problem %s reads %s", (problem, text) => {
  expect(
    groupSummary(
      "Ultrastar Deluxe",
      input([setting("usdx.base_path", "C:\\nope")], { problems: [problem] }),
    ),
  ).toMatchObject({ text, problem: true, unfinished: false });
});

const OVERRIDES = [
  "usdx.executable",
  "usdx.config_file",
  "usdx.ultrastar_db",
  "usdx.avatars_dir",
  "usdx.songs_dir",
].map((key) => setting(key, `C:\\Games\\${key}`));

test.each([[[]], [null]])(
  "an Ultrastar Deluxe whose paths were all typed in says so (problems: %j)",
  (problems) => {
    expect(
      groupSummary(
        "Ultrastar Deluxe",
        input([setting("usdx.base_path", ""), ...OVERRIDES], { problems }),
      ),
    ).toMatchObject({ text: "Paths set one by one", problem: false });
  },
);

test("without a folder and without an answer about it, nothing is said to be set", () => {
  // The status is on its way, failed, or not this reader's to ask for.
  for (const paths of [[], OVERRIDES.slice(1)])
    expect(
      groupSummary(
        "Ultrastar Deluxe",
        input([setting("usdx.base_path", ""), ...paths], { problems: null }),
      ),
    ).toMatchObject({ text: "Folder not set", problem: true });
});

test("a problem nobody has words for still marks the Ultrastar Deluxe group", () => {
  const unknown = "'usdx.songs_dir' is on a drive that is not connected: E:\\";
  const settings = [
    setting("usdx.base_path", "C:\\Games\\USDX"),
    setting("songs.directory", "D:\\songs"),
  ];
  for (const bundled of [false, true])
    expect(
      groupSummary(
        "Ultrastar Deluxe",
        input(settings, { bundled, problems: [unknown] }),
      ),
    ).toMatchObject({ text: "Not ready", problem: true });
  expect(
    groupSummary("Songs", input(settings, { problems: [unknown] })),
  ).toMatchObject({ problem: false });
  // Beside one with words, the words are said.
  expect(
    groupSummary(
      "Ultrastar Deluxe",
      input(settings, { problems: [unknown, NOT_SET] }),
    ),
  ).toMatchObject({ text: "Folder not set", problem: true });
});

test("a bundled Ultrastar Deluxe says where it comes from, or what is wrong with it", () => {
  expect(
    groupSummary("Ultrastar Deluxe", input([], { bundled: true })),
  ).toMatchObject({ text: "Comes with this installation", problem: false });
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
    ).toMatchObject({ text, problem: true });
  }
});

test("Songs is the end of its folder, and how many more there are", () => {
  const folder = setting("songs.directory", "D:\\Karaoke\\Library\\songs");
  expect(groupSummary("Songs", input([folder]))).toMatchObject({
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
    ),
  ).toMatchObject({
    text: "…\\Library\\songs · 2 more folders",
    // The folder gives way, the count never does.
    parts: [
      { text: "…\\Library\\songs", cut: "start" },
      { text: "2 more folders", cut: null },
    ],
  });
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
  ).toMatchObject({ text: "Folder not set", problem: true });
  expect(
    groupSummary(
      "Songs",
      input([setting("songs.directory", "D:\\gone")], {
        problems: ["'songs.directory' is not a directory: D:\\gone"],
      }),
    ),
  ).toMatchObject({ text: "Folder not found", problem: true });
  // A reader the status tells nothing still reads the plain fact.
  expect(
    groupSummary("Songs", input([setting("songs.directory", "")])),
  ).toMatchObject({ text: "Folder not set", problem: false });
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
  ).toMatchObject({
    text: "USDB: singer · Firefox cookies",
    problem: false,
    unfinished: false,
  });
  // However long the account's name is, it is the piece that gives way: the
  // missing password and the cookies stay on the line.
  expect(
    groupSummary(
      "Downloads",
      input([
        setting("usdb.username", "singer"),
        { ...password, is_set: false },
      ]),
    ),
  ).toMatchObject({
    text: "USDB: singer · no password · no browser cookies",
    parts: [
      { text: "USDB: singer", cut: "end" },
      { text: "no password", cut: null },
      { text: "no browser cookies", cut: null },
    ],
  });
});

test("Downloads claims nothing about cookies while the host's own yt-dlp options are set", () => {
  // They are a secret and may name a cookie source, which then replaces the
  // browser chosen here. The page cannot look, so the line does not guess.
  const options = setting("downloads.ytdlp_arguments", null, {
    secret: true,
    is_set: true,
  });
  const account = [
    setting("usdb.username", "singer"),
    setting("usdb.password", null, { secret: true, is_set: true }),
  ];

  for (const browser of ["", "edge"]) {
    const text = groupSummary(
      "Downloads",
      input([
        ...account,
        options,
        setting("downloads.cookies_from_browser", browser),
      ]),
    )?.text;
    expect(text).toBe("USDB: singer · own yt-dlp options");
    expect(text).not.toContain("cookies");
  }
  // Cleared again, the line is about the browser again.
  expect(
    groupSummary(
      "Downloads",
      input([
        ...account,
        { ...options, is_set: false },
        setting("downloads.cookies_from_browser", "edge"),
      ]),
    )?.text,
  ).toBe("USDB: singer · Edge cookies");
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
        setting("auth.oidc_issuer", "https://login.example"),
        setting("auth.oidc_client_id", "wingman"),
        setting("auth.oidc_display_name", "Company login"),
      ]),
    ),
  ).toMatchObject({
    text: "On · Company login",
    // "On" is the state and stays; the provider's name gives way.
    parts: [
      { text: "On", cut: null },
      { text: "Company login", cut: "end" },
    ],
    problem: false,
    unfinished: false,
  });
});

test("single sign-on switched on without its provider or client is not called on", () => {
  // The backend offers the login button only once all three are there
  // (`auth/oidc.py`), so "On" alone would be false.
  const on = setting("auth.oidc_enabled", true);
  const name = setting("auth.oidc_display_name", "SSO");
  const issuer = setting("auth.oidc_issuer", "https://login.example");
  const client = setting("auth.oidc_client_id", "wingman");

  for (const settings of [
    [on, name],
    [on, name, issuer],
    [on, name, client, setting("auth.oidc_issuer", "   ")],
  ]) {
    expect(groupSummary("Single sign-on", input(settings))).toMatchObject({
      text: "On, but not set up",
      // Marked, and never opened by itself: no song waits for it.
      problem: false,
      unfinished: true,
    });
  }
  expect(singleSignOnGaps([on, name])).toEqual([
    "auth.oidc_issuer",
    "auth.oidc_client_id",
  ]);
  expect(singleSignOnGaps([on, issuer])).toEqual(["auth.oidc_client_id"]);
  expect(singleSignOnGaps([on, issuer, client])).toEqual([]);
  // Switched off, nothing waits for either field.
  expect(singleSignOnGaps([setting("auth.oidc_enabled", false)])).toEqual([]);
});

test("a line's text is its pieces joined by a middle dot", () => {
  const summary = groupSummary(
    "Host screen",
    input([setting("host.check_for_updates", false)], {
      joinUrl: "https://a-very-long-name-for-the-party.example",
    }),
  );
  expect(summary?.parts).toEqual([
    {
      text: "Phones open a-very-long-name-for-the-party.example",
      cut: "end",
    },
    { text: "update check off", cut: null },
  ]);
  expect(summary?.text).toBe(
    summary?.parts.map((part) => part.text).join(" · "),
  );
});

test("a group nobody wrote a line for has none", () => {
  expect(groupSummary("Brand new", input())).toBeNull();
});
