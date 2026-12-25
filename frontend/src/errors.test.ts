import {
  BUNDLED_USDX_NOTE,
  errorDetail,
  errorMessage,
  explainUsdxProblem,
  explainUsdxProblems,
  groupMessage,
  handOutMessage,
  missingPermission,
  settingMessage,
  setupHeadline,
  usdxFieldProblems,
  usdxGroupProblems,
  usdxLaunchRefusal,
  usdxProblems,
  validationMessage,
} from "./errors";

test("a 422 is read as the sentence the model refused it with", () => {
  const refusal = {
    detail: [
      {
        type: "value_error",
        loc: ["body", "definition", 0],
        msg: "Value error, '(a+' is not a valid regular expression: missing ), unterminated subpattern at position 0",
      },
    ],
  };

  expect(validationMessage(refusal)).toBe(
    "'(a+' is not a valid regular expression: missing ), unterminated subpattern at position 0.",
  );
  // The slug path must not read a list as one, and this path must not read a
  // slug or the USDX report as a validation error.
  expect(errorDetail(refusal)).toBeNull();
  expect(validationMessage({ detail: "already_playing" })).toBeNull();
  expect(
    validationMessage({ detail: { error: "usdx_not_configured" } }),
  ).toBeNull();
  expect(validationMessage(null)).toBeNull();
  expect(validationMessage({ detail: [] })).toBeNull();
  expect(validationMessage({ detail: [{ loc: ["body"] }] })).toBeNull();
});

test("a string detail is passed through, a permission denial is named", () => {
  expect(errorDetail({ detail: "already_playing" })).toBe("already_playing");
  expect(missingPermission({ detail: "missing_permission:karaoke.sing" })).toBe(
    "karaoke.sing",
  );
  expect(errorMessage({ detail: "already_playing" }, "Nope.")).toBe("Nope.");
  expect(
    errorMessage({ detail: "missing_permission:karaoke.stop" }, "Nope."),
  ).toBe("You may not stop the running song. Ask the host for access.");
  // A guest has a way of their own.
  expect(
    errorMessage({ detail: "missing_permission:karaoke.stop" }, "Nope.", null),
  ).toBe(
    "You may not stop the running song. Log in or ask the host for access.",
  );
  // A right this frontend has no words for is not named, its code least of all.
  expect(errorMessage({ detail: "missing_permission:x.y" }, "Nope.")).toBe(
    "You may not do this. Ask the host for access.",
  );
});

test("every refusal of the groups API has its own sentence", () => {
  for (const [slug, sentence] of [
    ["admin_required", "Only an administrator can change who is in Admin"],
    ["built_in_group", "Guest, User, and Admin are built in."],
    ["admin_not_editable", "Admin holds every right, always."],
    ["duplicate_group_name", "A group with that name already exists."],
    ["unknown_group", "That group no longer exists."],
    ["not_assignable", "Nobody is put in Guest or User."],
    ["last_admin", "There has to be one administrator left."],
  ])
    expect(groupMessage({ detail: slug }, "Nope.")).toContain(sentence);
  // A missing right is the ordinary 403, and anything else the fallback.
  const refusal = { detail: "missing_permission:tags.manage" };
  expect(groupMessage(refusal, "Nope.")).toBe(errorMessage(refusal, "Nope."));
  expect(groupMessage({ detail: "something_else" }, "Nope.")).toBe("Nope.");
  // No sentence anywhere says "role" any more.
  expect(
    errorMessage({ detail: "missing_permission:x.y" }, "Nope."),
  ).not.toMatch(/role/);
});

test("a right that was to be handed out is told from the write's own", () => {
  const missing = (capability: string) => ({
    detail: `missing_permission:${capability}`,
  });
  const NOT_HELD = "You can only hand out a right you hold yourself.";

  for (const [own, other] of [
    ["permissions.manage", "users.manage"],
    ["users.manage", "permissions.manage"],
  ] as const) {
    expect(handOutMessage(missing(own), "Nope.", own)).toBe(
      errorMessage(missing(own), "Nope."),
    );
    expect(handOutMessage(missing(other), "Nope.", own)).toBe(NOT_HELD);
    expect(handOutMessage(missing("songs.delete"), "Nope.", own)).toBe(
      NOT_HELD,
    );
    // Everything else is the groups API's own words, or the fallback.
    expect(handOutMessage({ detail: "last_admin" }, "Nope.", own)).toBe(
      "There has to be one administrator left.",
    );
    expect(handOutMessage(null, "Nope.", own)).toBe("Nope.");
  }
});

test("the USDX report comes out of the object detail", () => {
  const problems = ["'songs.directory' is not set"];

  expect(
    usdxProblems({ detail: { error: "usdx_not_configured", problems } }),
  ).toEqual(problems);
  // Same body through the generic path: still an object, so still no slug.
  expect(
    errorDetail({ detail: { error: "usdx_not_configured", problems } }),
  ).toBeNull();
});

test("every other error shape stays out of the USDX path", () => {
  // A FastAPI validation error is an object detail too, and must not be read as
  // a setup problem.
  expect(
    usdxProblems({ detail: [{ loc: ["body"], msg: "field required" }] }),
  ).toBeNull();
  expect(usdxProblems({ detail: { error: "already_playing" } })).toBeNull();
  expect(usdxProblems({ detail: "already_playing" })).toBeNull();
  expect(usdxProblems({})).toBeNull();
  expect(usdxProblems(null)).toBeNull();
  // Shaped right but with junk in the list: the strings survive, the rest goes.
  expect(
    usdxProblems({
      detail: { error: "usdx_not_configured", problems: ["a", 7, null] },
    }),
  ).toEqual(["a"]);
});

test("each backend problem gets its own explanation", () => {
  const explained = [
    "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'",
    "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
    "'usdx.avatars_dir' is not set and cannot be derived from 'usdx.base_path'",
    "'usdx.ultrastar_db' is not set and cannot be derived from 'usdx.base_path'",
    "'usdx.songs_dir' is not set and cannot be derived from 'usdx.base_path'",
    "'usdx.executable' is not a file: C:\\usdx\\nope.exe",
    "'usdx.base_path' holds no ultrastardx.exe: C:\\usdx\\ultrastardx.exe",
    "'songs.directory' is not set",
    "'songs.directory' is not a directory: D:\\gone",
    "cannot start 'C:\\usdx\\ultrastardx.exe': [WinError 216] not compatible",
  ].map(explainUsdxProblem);

  // Every one of them is turned into something else, and into something of its
  // own — no two settings share a sentence.
  expect(new Set(explained).size).toBe(explained.length);
  // No settings key leaks into the prose.
  expect(
    explained.every(
      (sentence) =>
        !sentence.includes("usdx.") && !sentence.includes("songs.directory"),
    ),
  ).toBe(true);
  expect(explained[5]).toContain("Correct Program file");
  expect(explained[5]).not.toContain("nope.exe");
  expect(explained[6]).toContain("no Ultrastar Deluxe program in");
  expect(explained[8]).toContain("does not exist");
  // A failed launch arrives as a path problem as well, and its raw text is the one
  // that would put a host path (and a WinError) in front of a party guest.
  expect(explained[9]).toContain("refused to start");
  expect(explained[9]).not.toContain("C:\\usdx");
  expect(explained[9]).not.toContain("WinError");
});

test("the bundled folder's problems say what to do, and name no path", () => {
  const ascii = explainUsdxProblem(
    "the bundled Ultrastar Deluxe is in a folder that is not plain ASCII: C:\\Users\\Jürgen\\AppData\\Local\\Programs\\Ultrastar Wingman\\usdx",
  );
  const writable = explainUsdxProblem(
    "the bundled songs folder cannot be written to: C:\\Karaoke\\Ultrastar Wingman\\usdx\\songs",
  );

  expect(ascii).toContain("cannot start songs from there");
  expect(ascii).toContain("install it again into a plain folder");
  expect(writable).toContain("Give your Windows account the right to change");
  for (const sentence of [ascii, writable]) {
    expect(sentence).not.toContain("Jürgen");
    expect(sentence).not.toContain("C:\\Karaoke\\Ultrastar Wingman\\usdx");
    expect(sentence).not.toContain("bundled");
  }
});

test("an unknown problem is shown as it came", () => {
  expect(explainUsdxProblem("something entirely new")).toBe(
    "something entirely new",
  );
});

test("a refused launch is the song that is playing, or the setup in words", () => {
  expect(usdxLaunchRefusal({ detail: "already_playing" })).toEqual([
    "A song is playing right now. Ultrastar Deluxe is busy with it.",
  ]);
  const problems = ["something entirely new", "something else"];
  expect(
    usdxLaunchRefusal({ detail: { error: "usdx_not_configured", problems } }),
  ).toEqual(problems.map(explainUsdxProblem));
  // Anything else is the caller's to word.
  expect(usdxLaunchRefusal({ detail: "invalid_host_token" })).toBeNull();
  expect(usdxLaunchRefusal(new TypeError("Failed to fetch"))).toBeNull();
});

const NOTHING_SET = [
  "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'",
  "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
  "'usdx.avatars_dir' is not set and cannot be derived from 'usdx.base_path'",
  "'usdx.ultrastar_db' is not set and cannot be derived from 'usdx.base_path'",
  "'usdx.songs_dir' is not set and cannot be derived from 'usdx.base_path'",
  "'songs.directory' is not set",
];

test("an empty Ultrastar Deluxe folder is one problem, not five", () => {
  const listed = explainUsdxProblems(NOTHING_SET);

  expect(listed).toEqual([
    {
      sentence: explainUsdxProblem(NOTHING_SET[0]),
      setting: "usdx.base_path",
    },
    {
      sentence: explainUsdxProblem(NOTHING_SET[5]),
      setting: "songs.directory",
    },
  ]);
  // The refusal of a launch counts the same way: the row in the settings and
  // the host screen draw two sentences for it, never six.
  expect(
    usdxLaunchRefusal({
      detail: { error: "usdx_not_configured", problems: NOTHING_SET },
    }),
  ).toEqual(listed.map(({ sentence }) => sentence));
});

test("a program file without a folder is one sentence that says to fill in the folder", () => {
  // The program is typed in under Advanced, the folder is empty: the four
  // other paths cannot be worked out. Four sentences about files said nothing
  // about what to do.
  const listed = explainUsdxProblems(NOTHING_SET.slice(1));

  expect(listed).toEqual([
    {
      sentence:
        "Ultrastar Deluxe is only partly set up. Fill in the Ultrastar Deluxe folder, the folder that contains ultrastardx.exe, and Wingman finds the rest in it.",
      setting: "usdx.base_path",
    },
    {
      sentence: explainUsdxProblem(NOTHING_SET[5]),
      setting: "songs.directory",
    },
  ]);
  // Under the folder's own field, quietly, and nothing at the group's head.
  expect(usdxFieldProblems(NOTHING_SET.slice(1, 5))).toEqual({
    "usdx.base_path": {
      text: "Needed before a song can start.",
      missing: true,
    },
  });
  expect(usdxGroupProblems(NOTHING_SET.slice(1, 5))).toEqual([]);
});

test("a wrong program file is the program file's problem, never the folder's", () => {
  const wrongProgram = [
    "'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe",
  ];

  expect(explainUsdxProblems(wrongProgram)).toEqual([
    {
      sentence:
        "The program file set for Ultrastar Deluxe does not exist. Correct Program file, or empty it and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
      setting: "usdx.executable",
    },
  ]);
  expect(usdxFieldProblems(wrongProgram)).toEqual({
    "usdx.executable": {
      text: "That file does not exist. Correct it, or empty the field and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
      missing: false,
    },
  });

  // A folder that holds no program is the folder's.
  const wrongFolder = [
    "'usdx.base_path' holds no ultrastardx.exe: C:\\usdx\\ultrastardx.exe",
  ];
  expect(explainUsdxProblems(wrongFolder)[0].setting).toBe("usdx.base_path");
  expect(Object.keys(usdxFieldProblems(wrongFolder))).toEqual([
    "usdx.base_path",
  ]);
});

test("a problem no setting fixes names no setting", () => {
  const listed = explainUsdxProblems([
    "the bundled Ultrastar Deluxe is missing: C:\\Karaoke\\usdx\\ultrastardx.exe",
    "cannot start 'C:\\usdx\\ultrastardx.exe': [WinError 216] not compatible",
    "something entirely new",
  ]);

  expect(listed.map(({ setting }) => setting)).toEqual([null, null, null]);
  // The bundled program is put back by the setup, never by a setting.
  expect(listed[0].sentence).toContain("Run the Wingman setup again");
  expect(listed[2].sentence).toBe("something entirely new");
});

test("a folder problem is said under the field that fixes it", () => {
  // An empty box is a thing to do, said quietly.
  expect(usdxFieldProblems(NOTHING_SET)).toEqual({
    "usdx.base_path": {
      text: "Needed before a song can start.",
      missing: true,
    },
    "songs.directory": {
      text: "Needed before a song can start.",
      missing: true,
    },
  });

  const wrong = usdxFieldProblems([
    "'usdx.base_path' holds no ultrastardx.exe: C:\\nope\\ultrastardx.exe",
    "'songs.directory' is not a directory: C:\\Karaoke\\Sonsg",
  ]);
  // A stored value that does not work is an error.
  expect(wrong["usdx.base_path"]).toEqual({
    text: expect.stringContaining("no Ultrastar Deluxe program") as string,
    missing: false,
  });
  expect(wrong["songs.directory"].text).toContain("That folder does not exist");
  // No path of the host's is repeated under the field that already shows it.
  expect(JSON.stringify(wrong)).not.toContain("Sonsg");

  // A bundled problem and a failed start belong to no field.
  expect(
    usdxFieldProblems([
      "the bundled Ultrastar Deluxe is missing: C:\\x\\ultrastardx.exe",
      "cannot start 'C:\\usdx\\ultrastardx.exe': nope",
    ]),
  ).toEqual({});
});

test("a problem with no field of its own heads the Ultrastar Deluxe group", () => {
  // Said under their fields, so the head of the group stays empty.
  expect(usdxGroupProblems(NOTHING_SET)).toEqual([]);

  const missing =
    "the bundled Ultrastar Deluxe is missing: C:\\x\\ultrastardx.exe";
  expect(usdxGroupProblems([missing, "'songs.directory' is not set"])).toEqual([
    explainUsdxProblem(missing),
  ]);
});

describe("settingMessage", () => {
  const FALLBACK = "Could not save the setting. Try again.";

  test("shows the registry's sentence as it is", () => {
    const detail = "Enter a whole number from 1 to 10.";
    expect(settingMessage({ detail }, FALLBACK)).toBe(detail);
  });

  test.each([
    { detail: "setting 'downloads.parallel': between 1 and 10" },
    { detail: "unknown setting 'downloads.nope'" },
    { detail: "some_slug" },
    { detail: [{ msg: "Input should be a valid string" }] },
    "Internal Server Error",
    undefined,
  ])("never draws what is no sentence: %j", (error) => {
    expect(settingMessage(error, FALLBACK)).toBe(FALLBACK);
  });

  test("words the two refusals that are slugs", () => {
    expect(settingMessage({ detail: "usdx_bundled" }, FALLBACK)).toBe(
      BUNDLED_USDX_NOTE,
    );
    expect(
      settingMessage(
        { detail: "missing_permission:settings.manage" },
        FALLBACK,
      ),
    ).toMatch(/^You may not change settings/);
  });
});

test.each([
  [[], "Ultrastar Deluxe is not set up yet."],
  [["'songs.directory' is not set"], "Wingman cannot find your songs."],
  [
    [
      "'usdx.base_path' holds no ultrastardx.exe",
      "'songs.directory' is not set",
    ],
    "Ultrastar Deluxe is not set up yet.",
  ],
  [
    ["the bundled Ultrastar Deluxe is missing: C:\\usdx\\ultrastardx.exe"],
    "Ultrastar Deluxe is not ready.",
  ],
])("the setup banner names what is wrong: %j", (problems, headline) => {
  expect(setupHeadline(problems)).toBe(headline);
});
