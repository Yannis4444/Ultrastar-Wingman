import type { Condition, SelectorClause } from "./api";
import {
  achievementColorClass,
  achievementDescription,
  achievementGlyph,
  achievementIconUrl,
  achievementName,
  combinesAsAny,
  COMPARATOR_LABELS,
  COMPARATORS,
  conditionHasProgress,
  conditionProblem,
  emptyRuleNote,
  conditionSentence,
  conditionsNote,
  conditionTarget,
  holdersLine,
  importSummary,
  isMasked,
  MAX_PATTERN_LENGTH,
  METRIC_DESCRIPTIONS,
  METRIC_LABELS,
  METRICS,
  progressFraction,
  progressLabel,
  REGEX_NOTE,
  SELECTOR_FIELD_KINDS,
  SELECTOR_FIELD_OPS,
  SELECTOR_FIELDS,
  SELECTOR_OP_LABELS,
  selectorOpFor,
  songMode,
} from "./achievements";
import {
  achievementRead,
  condition,
  maskedAchievementRead,
} from "./test/achievements";

describe("achievementIconUrl", () => {
  it("names the icon endpoint of the achievement, at the row size", () => {
    // Every badge the app draws today is a row's 40px or the TV's, and the
    // shipped pictures are over a megabyte each, so `small` is the default.
    expect(achievementIconUrl("a-golden")).toBe(
      "/api/v1/achievements/a-golden/icon?size=small",
    );
  });

  it("escapes an id that would otherwise change the path", () => {
    expect(achievementIconUrl("a/b?c")).toBe(
      "/api/v1/achievements/a%2Fb%3Fc/icon?size=small",
    );
  });

  it("keeps one stable URL when there is no version to add", () => {
    // No picture, a file that has gone, or a masked row: `icon_version` is
    // null, and the URL must not gain a query that changes on every render.
    expect(achievementIconUrl("a-golden", null)).toBe(
      achievementIconUrl("a-golden"),
    );
  });

  it("carries the row's version, so a replaced picture is fetched again", () => {
    expect(achievementIconUrl("a-golden", 3)).toBe(
      "/api/v1/achievements/a-golden/icon?size=small&v=3",
    );
  });

  it("asks for the whole picture when a view wants one badge large", () => {
    expect(achievementIconUrl("a-golden", 3, "full")).toBe(
      "/api/v1/achievements/a-golden/icon?size=full&v=3",
    );
  });
});

describe("achievementGlyph", () => {
  it("takes the glyph the achievement names", () => {
    expect(achievementGlyph("crown")).toBe("crown");
  });

  it("falls back to the feature's own glyph, never to nothing", () => {
    expect(achievementGlyph(null)).toBe("trophy");
    // A glyph a newer backend knows and this build does not.
    expect(achievementGlyph("unicorn")).toBe("trophy");
  });
});

describe("achievementColorClass", () => {
  it("uses the tags' four classes and no others", () => {
    expect(achievementColorClass("gold")).toBe("tag-color-gold");
    expect(achievementColorClass("blue")).toBe("tag-color-blue");
  });

  it("reads an unknown colour as the plain one", () => {
    expect(achievementColorClass("chartreuse")).toBe("tag-color-neutral");
  });
});

describe("a masked achievement", () => {
  it("is the one whose name the API blanked", () => {
    expect(isMasked(maskedAchievementRead())).toBe(true);
    expect(isMasked(achievementRead())).toBe(false);
    // Hidden but earned: the whole row comes through, and nothing is masked.
    expect(isMasked(achievementRead({ hidden: true }))).toBe(false);
  });

  it("stands in for the name and the sentence without giving either away", () => {
    const masked = maskedAchievementRead();
    expect(achievementName(masked)).toBe("Hidden achievement");
    expect(achievementDescription(masked)).toBe(
      "Earn it to find out what this is.",
    );
  });

  it("leaves an ordinary row exactly as it came", () => {
    const row = achievementRead();
    expect(achievementName(row)).toBe("Golden Voice");
    expect(achievementDescription(row)).toBe("Score 9,000 or more in a song.");
  });
});

describe("holdersLine", () => {
  it("counts the players who hold it", () => {
    const line = (count: number) =>
      holdersLine(achievementRead({ holder_count: count }));
    expect(line(3)).toBe("Earned by 3 players");
    expect(line(1)).toBe("Earned by 1 player");
    expect(line(0)).toBe("Nobody has earned this yet");
  });

  it("calls the one holder first on the host screen, where it is the singer", () => {
    const singer = (count: number) =>
      holdersLine(achievementRead({ holder_count: count }), { singer: true });
    expect(singer(1)).toBe("First to earn it");
    expect(singer(2)).toBe("Earned by 2 players");
  });

  it("draws no line without a count, and none for a masked row", () => {
    expect(holdersLine(achievementRead({ holder_count: null }))).toBeNull();
    expect(
      holdersLine(achievementRead({ holder_count: undefined })),
    ).toBeNull();
    expect(holdersLine(maskedAchievementRead({ holder_count: 5 }))).toBeNull();
  });
});

describe("progress", () => {
  it("is the fraction of the target reached", () => {
    expect(progressFraction(7, 10)).toBeCloseTo(0.7);
    expect(progressLabel(7, 10)).toBe("7 / 10");
  });

  it("never runs past the target", () => {
    expect(progressFraction(14, 10)).toBe(1);
    expect(progressLabel(14, 10)).toBe("10 / 10");
  });

  it("draws an empty bar for nothing done yet", () => {
    // The answer for a party-scoped bar between parties, and the reason the
    // two functions test for `null` rather than for a falsy number: zero is a
    // bar standing at nothing, which is not the same as having no bar.
    expect(progressFraction(0, 10)).toBe(0);
    expect(progressLabel(0, 10)).toBe("0 / 10");
  });

  it("draws no bar when there is no progress to draw", () => {
    // A masked row, and one whose conditions are none of them monotone.
    expect(progressFraction(null, 10)).toBeNull();
    expect(progressFraction(3, null)).toBeNull();
    expect(progressLabel(null, null)).toBeNull();
  });

  it("draws none for a target nobody has to reach", () => {
    expect(progressFraction(0, 0)).toBeNull();
    expect(progressLabel(2, -1)).toBeNull();
  });
});

describe("importSummary", () => {
  const NAMES: Record<string, string> = {
    "a-golden": "Golden Voice",
    "a-duet": "Duettist",
    "a-night": "Night Owl",
    "a-early": "Early Bird",
  };
  const nameOf = (id: string): string => NAMES[id] ?? id;

  it("names both halves while there are few enough to read", () => {
    expect(
      importSummary({ created: ["a-golden"], updated: ["a-duet"] }, nameOf),
    ).toBe("Added Golden Voice and updated Duettist.");
  });

  it("counts instead of listing once a side runs long", () => {
    expect(
      importSummary(
        {
          created: [],
          updated: ["a-golden", "a-duet", "a-night", "a-early"],
        },
        nameOf,
      ),
    ).toBe("Updated 4 achievements.");
  });

  it("says nothing about a side nothing happened on", () => {
    expect(
      importSummary({ created: ["a-golden", "a-duet"], updated: [] }, nameOf),
    ).toBe("Added Golden Voice and Duettist.");
  });

  it("falls back to the id of an achievement the page has not seen yet", () => {
    // What a just-created one is until the refetch lands — and an id is still
    // truer than a blank.
    expect(
      importSummary({ created: ["a-stranger"], updated: [] }, nameOf),
    ).toBe("Added a-stranger.");
  });

  it("never answers with nothing at all", () => {
    expect(importSummary({ created: [], updated: [] }, nameOf)).toBe(
      "The archive held nothing to import.",
    );
  });
});

describe("conditionTarget", () => {
  it("is the value itself for `at least`", () => {
    expect(conditionTarget(condition({ comparator: ">=", value: 9000 }))).toBe(
      9000,
    );
  });

  it("is one past it for `more than` — that has to be exceeded", () => {
    expect(conditionTarget(condition({ comparator: ">", value: 9000 }))).toBe(
      9001,
    );
  });

  it("is nothing at all for the three that count downwards", () => {
    for (const comparator of ["=", "<=", "<"] as const)
      expect(conditionTarget(condition({ comparator }))).toBeNull();
  });

  it("is nothing for a target everybody has already reached", () => {
    expect(
      conditionTarget(condition({ comparator: ">=", value: 0 })),
    ).toBeNull();
    expect(conditionHasProgress(condition({ comparator: ">", value: 0 }))).toBe(
      true,
    );
    expect(conditionHasProgress(condition({ comparator: "<" }))).toBe(false);
  });
});

describe("the editor's vocabulary", () => {
  it("names every metric the backend has, once each", () => {
    expect([...METRICS].sort()).toEqual(Object.keys(METRIC_LABELS).sort());
    // `METRIC_LABELS` and `METRIC_DESCRIPTIONS` are keyed by the generated
    // `Condition["metric"]`, so a metric the backend added and this file has
    // not is a type error rather than a missing option. This is the other
    // half: one the editor offers and nothing describes.
    expect([...METRICS].sort()).toEqual(
      Object.keys(METRIC_DESCRIPTIONS).sort(),
    );
    expect(METRIC_LABELS.any_score).toBe("Any score");
    expect(METRIC_LABELS.different_artists).toBe("Different artists");
    expect(METRIC_LABELS.number_of_wins).toBe("Number of wins");
    expect(METRIC_LABELS.different_decades).toBe("Different decades");
  });

  it("says of the three counting metrics what does not count", () => {
    // The traps: no year is no decade, no genre is no genre, and the same-song
    // count is about one song rather than about a run of it.
    expect(METRIC_DESCRIPTIONS.different_decades).toContain("no year");
    expect(METRIC_DESCRIPTIONS.different_genres).toContain("no genre");
    expect(METRIC_DESCRIPTIONS.most_sings_of_one_song).toContain(
      "other songs in between",
    );
  });

  it("says of a win the two things that are not obvious", () => {
    // The traps the host cannot see in the label: a song nobody else sang is
    // not a win, and a tie at the top is one for everybody who holds it.
    expect(METRIC_DESCRIPTIONS.number_of_wins).toContain("nobody else");
    expect(METRIC_DESCRIPTIONS.number_of_wins).toContain("both singers");
  });

  it("names every comparator, loosest first", () => {
    expect([...COMPARATORS]).toEqual([">=", ">", "=", "<=", "<"]);
    expect([...COMPARATORS].sort()).toEqual(
      Object.keys(COMPARATOR_LABELS).sort(),
    );
    expect(COMPARATOR_LABELS[">="]).toBe("at least");
  });

  it("gives every selector field a kind and at least one operator", () => {
    for (const field of SELECTOR_FIELDS) {
      expect(SELECTOR_FIELD_KINDS[field]).toBeDefined();
      expect(SELECTOR_FIELD_OPS[field].length).toBeGreaterThan(0);
    }
    expect([...SELECTOR_FIELD_OPS.year]).toEqual(["=", ">=", "<="]);
    expect([...SELECTOR_FIELD_OPS.is_duet]).toEqual(["equals"]);
  });

  it("offers a pattern on every text field and on no other", () => {
    for (const field of [
      "title",
      "artist",
      "genre",
      "language",
      "edition",
    ] as const)
      expect(SELECTOR_FIELD_OPS[field]).toContain("regex");
    for (const field of ["year", "is_duet", "has_video"] as const)
      expect(SELECTOR_FIELD_OPS[field]).not.toContain("regex");
    // Last of the four, being the specialist: a fresh text clause starts on
    // `contains`, which is what a host reaches for.
    expect([...SELECTOR_FIELD_OPS.title]).toEqual([
      "contains",
      "equals",
      "starts_with",
      "regex",
    ]);
    expect(SELECTOR_OP_LABELS.regex).toBe("matches regex");
  });

  it("says all four things nobody can guess about a pattern", () => {
    // Where it matches, whether case counts, who has the last word, and the one
    // shape the backend refuses outright — that last one said here rather than
    // checked, because deciding it needs a regex parser.
    expect(REGEX_NOTE).toContain("anywhere in the field");
    expect(REGEX_NOTE).toContain("ignores case");
    expect(REGEX_NOTE).toContain("(?-i:Love)");
    expect(REGEX_NOTE).toContain("refuses");
    expect(REGEX_NOTE).toContain("wrap one around another");
  });
});

describe("selectorOpFor", () => {
  it("keeps the operator when the new field takes it", () => {
    expect(selectorOpFor("artist", "starts_with")).toBe("starts_with");
  });

  it("falls to the field's own first one when it does not", () => {
    // Genre `contains …` switched to Year: `contains` is not a year question.
    expect(selectorOpFor("year", "contains")).toBe("=");
    expect(selectorOpFor("is_duet", "contains")).toBe("equals");
  });
});

describe("songMode", () => {
  it("is 'all' while a condition names neither songs nor a match", () => {
    expect(songMode(condition())).toBe("all");
  });

  it("reads the mode off the data, never off a flag beside it", () => {
    expect(songMode(condition({ songs: { ids: [] } }))).toBe("ids");
    expect(
      songMode(condition({ match: { combine: "all", clauses: [] } })),
    ).toBe("match");
  });
});

describe("conditionProblem", () => {
  it("does not call a rule nobody has filled in yet a mistake", () => {
    for (const op of ["contains", "regex"] as const)
      expect(
        conditionProblem(
          condition({
            match: {
              combine: "all",
              clauses: [{ field: "title", op, value: "" }],
            },
          }),
        ),
      ).toBeNull();
  });

  it("finds nothing wrong with an ordinary condition", () => {
    expect(conditionProblem(condition())).toBeNull();
    expect(
      conditionProblem(condition({ score_filter: { min: 9000, max: null } })),
    ).toBeNull();
    // The ends may meet: exactly 9000 is one score, not none.
    expect(
      conditionProblem(condition({ score_filter: { min: 9000, max: 9000 } })),
    ).toBeNull();
  });

  it("refuses a minimum above the maximum, the way the models do", () => {
    expect(
      conditionProblem(condition({ score_filter: { min: 9000, max: 5000 } })),
    ).toMatch(/at most/i);
  });

  it("refuses a pattern past the cap", () => {
    const withPattern = (value: string) =>
      conditionProblem(
        condition({
          match: {
            combine: "all",
            clauses: [{ field: "title", op: "regex", value }],
          },
        }),
      );
    expect(withPattern("a".repeat(MAX_PATTERN_LENGTH + 1))).toMatch(
      /longer than 200/i,
    );
    expect(withPattern("a".repeat(MAX_PATTERN_LENGTH))).toBeNull();
  });

  it("lets a pattern this browser cannot compile through, Python being the judge", () => {
    // `(?P<name>…)` is Python's named group and throws in `new RegExp`;
    // `(?<name>…)` is the browser's and Python refuses it. Neither may be
    // refused here: Save is gated on this function, and a refusal for the first
    // would block a rule the backend accepts. The backend answers for both.
    for (const value of ["(?P<song>Love)", "(?<song>Love)", "(a+", "*nope"])
      expect(
        conditionProblem(
          condition({
            match: {
              combine: "all",
              clauses: [{ field: "title", op: "regex", value }],
            },
          }),
        ),
      ).toBeNull();
  });

  it("refuses a condition that picks songs both ways", () => {
    expect(
      conditionProblem(
        condition({
          songs: { ids: ["local:a"] },
          match: { combine: "all", clauses: [] },
        }),
      ),
    ).toMatch(/never both/i);
  });
});

describe("emptyRuleNote", () => {
  const rules = (...values: (string | number)[]) =>
    condition({
      match: {
        combine: "all",
        clauses: values.map((value) =>
          typeof value === "number"
            ? { field: "year", op: "=", value }
            : { field: "title", op: "contains", value },
        ),
      },
    });

  it("names the first rule without a value, by the editor's numbers", () => {
    expect(emptyRuleNote([rules("Love", " ")])).toBe(
      "Rule 2 has no value yet.",
    );
    expect(emptyRuleNote([rules("Love"), rules("")])).toBe(
      "Condition 2, rule 1 has no value yet.",
    );
  });

  it("has nothing to say about filled rules, a year of 0, or no rules", () => {
    expect(emptyRuleNote([rules("Love", 0)])).toBeNull();
    expect(emptyRuleNote([condition()])).toBeNull();
  });
});

describe("how an achievement's conditions combine", () => {
  it("means any only from two conditions on", () => {
    expect(combinesAsAny("any", 2)).toBe(true);
    expect(combinesAsAny("any", 1)).toBe(false);
    expect(combinesAsAny("any", 0)).toBe(false);
    expect(combinesAsAny("all", 3)).toBe(false);
  });

  it("says all of these or any of these in the section's note", () => {
    expect(conditionsNote("all", 2, false)).toBe(
      "All of them have to hold before anybody earns it.",
    );
    expect(conditionsNote("any", 2, false)).toBe(
      "Any one of them is enough: whoever meets one of these earns it.",
    );
    // One condition reads the same whichever way it would be combined.
    expect(conditionsNote("any", 1, false)).toBe(
      "All of them have to hold before anybody earns it.",
    );
  });

  it("adds why a built-in's conditions cannot be changed", () => {
    expect(conditionsNote("all", 2, true)).toMatch(
      /^All of them have to hold before anybody earns it\. What one of Wingman's own achievements asks for cannot be changed\./,
    );
  });
});

describe("conditionSentence", () => {
  it("says which scope it is over", () => {
    expect(conditionSentence(condition())).toBe(
      "Over all time, some score of 9000 or more.",
    );
    expect(conditionSentence(condition({ scope: "session" }))).toBe(
      "In one party, some score of 9000 or more.",
    );
  });

  it("heads an alternative with Or, over either scope", () => {
    expect(conditionSentence(condition(), true)).toBe(
      "Or, over all time, some score of 9000 or more.",
    );
    expect(conditionSentence(condition({ scope: "session" }), true)).toBe(
      "Or, in one party, some score of 9000 or more.",
    );
  });

  it("treats a missing scope as the default the models give it", () => {
    // What a hand-edited export that left the field out parses back as.
    const scopeless = condition();
    delete scopeless.scope;
    expect(conditionSentence(scopeless)).toMatch(/^Over all time, /);
  });

  it("spells out `any score` for every comparator", () => {
    const say = (comparator: Condition["comparator"]) =>
      conditionSentence(condition({ comparator }));
    expect(say(">=")).toContain("some score of 9000 or more");
    expect(say(">")).toContain("some score above 9000");
    expect(say("=")).toContain("some score of exactly 9000");
    expect(say("<=")).toContain("some score of 9000 or less");
    expect(say("<")).toContain("some score below 9000");
  });

  it("counts in the singular when there is one of the thing", () => {
    expect(
      conditionSentence(
        condition({ metric: "number_of_sings", comparator: ">=", value: 1 }),
      ),
    ).toBe("Over all time, at least 1 sing.");
    expect(
      conditionSentence(
        condition({ metric: "number_of_sings", comparator: ">=", value: 3 }),
      ),
    ).toBe("Over all time, at least 3 sings.");
  });

  it("says what the other metrics measure", () => {
    expect(
      conditionSentence(
        condition({ metric: "sum_of_scores", value: 50000, scope: "session" }),
      ),
    ).toBe("In one party, scores adding up to at least 50000.");
    expect(
      conditionSentence(
        condition({ metric: "average_score", comparator: ">", value: 8000 }),
      ),
    ).toBe("Over all time, an average score of more than 8000.");
    expect(
      conditionSentence(
        condition({ metric: "different_artists", comparator: "<", value: 4 }),
      ),
    ).toBe("Over all time, less than 4 different artists.");
    expect(
      conditionSentence(
        condition({ metric: "number_of_wins", comparator: ">=", value: 5 }),
      ),
    ).toBe("Over all time, at least 5 wins.");
    // One of them, singular — the same rule every other counted noun follows.
    expect(
      conditionSentence(
        condition({ metric: "number_of_wins", scope: "session", value: 1 }),
      ),
    ).toBe("In one party, at least 1 win.");
  });

  it("says what the three counting metrics measure", () => {
    expect(
      conditionSentence(
        condition({ metric: "different_genres", comparator: ">=", value: 5 }),
      ),
    ).toBe("Over all time, at least 5 different genres.");
    expect(
      conditionSentence(
        condition({ metric: "different_decades", scope: "session", value: 1 }),
      ),
    ).toBe("In one party, at least 1 different decade.");
    // "of one and the same song": the number is how often the most-sung song
    // was sung, not how many songs reached it.
    expect(
      conditionSentence(
        condition({
          metric: "most_sings_of_one_song",
          comparator: ">=",
          value: 3,
        }),
      ),
    ).toBe("Over all time, at least 3 sings of one and the same song.");
  });

  it("gives the three counting metrics a bar like any other count", () => {
    // Nothing in `conditionTarget` knows one count from another: all three are
    // counts compared upward, which is all the progress rule ever asks.
    for (const metric of [
      "different_genres",
      "different_decades",
      "most_sings_of_one_song",
    ] as const) {
      expect(
        conditionTarget(condition({ metric, comparator: ">=", value: 3 })),
      ).toBe(3);
      expect(
        conditionTarget(condition({ metric, comparator: ">", value: 3 })),
      ).toBe(4);
      expect(
        conditionTarget(condition({ metric, comparator: "<=", value: 3 })),
      ).toBeNull();
    }
  });

  it("gives a win the same progress bar as any other count", () => {
    // Nothing in `conditionTarget` knows about wins: it is a count compared
    // upward, which is all the progress rule ever asks.
    expect(
      conditionTarget(
        condition({ metric: "number_of_wins", comparator: ">=", value: 5 }),
      ),
    ).toBe(5);
    expect(
      conditionTarget(
        condition({ metric: "number_of_wins", comparator: ">", value: 5 }),
      ),
    ).toBe(6);
  });

  it("folds a score filter into the noun a count counts", () => {
    expect(
      conditionSentence(
        condition({
          scope: "session",
          metric: "number_of_scores",
          comparator: ">=",
          value: 3,
          score_filter: { min: 9000, max: null },
        }),
      ),
    ).toBe("In one party, at least 3 scores of 9000 or more.");
  });

  it("hangs it off the end where the metric is not a count of scores", () => {
    expect(
      conditionSentence(
        condition({
          metric: "different_songs",
          value: 5,
          score_filter: { min: null, max: 4000 },
        }),
      ),
    ).toBe(
      "Over all time, at least 5 different songs, counting only scores of 4000 or less.",
    );
    // `any_score` spends its own comparator on the number, so the filter can
    // never fold in — it would read as two thresholds on one score.
    expect(
      conditionSentence(condition({ score_filter: { min: 5000, max: 9500 } })),
    ).toBe(
      "Over all time, some score of 9000 or more, counting only scores of between 5000 and 9500.",
    );
  });

  it("spells a transposed filter out as written", () => {
    // The sentence says what the definition says. `conditionProblem` is what
    // calls it a mistake, and the editor draws both.
    expect(
      conditionSentence(condition({ score_filter: { min: 9000, max: 5000 } })),
    ).toContain("counting only scores of between 9000 and 5000");
  });

  it("counts the chosen songs, and names an empty list for what it is", () => {
    expect(
      conditionSentence(condition({ songs: { ids: ["local:a"] } })),
    ).toContain(", on one chosen song.");
    expect(
      conditionSentence(condition({ songs: { ids: ["local:a", "local:b"] } })),
    ).toContain(", on one of 2 chosen songs.");
    expect(conditionSentence(condition({ songs: { ids: [] } }))).toContain(
      ", on no song (none is chosen yet).",
    );
  });

  it("joins the clauses of a selector the way they are combined", () => {
    expect(
      conditionSentence(
        condition({
          scope: "session",
          metric: "number_of_scores",
          value: 3,
          score_filter: { min: 9000, max: null },
          match: {
            combine: "all",
            clauses: [{ field: "genre", op: "equals", value: "Rock" }],
          },
        }),
      ),
    ).toBe(
      'In one party, at least 3 scores of 9000 or more, on songs where the genre is "Rock".',
    );
    expect(
      conditionSentence(
        condition({
          match: {
            combine: "any",
            clauses: [
              { field: "title", op: "contains", value: "love" },
              { field: "artist", op: "starts_with", value: "A" },
            ],
          },
        }),
      ),
    ).toContain(
      'on songs where the title contains "love" or the artist starts with "A"',
    );
  });

  it("spells a pattern clause out rather than repeating the select's shorthand", () => {
    expect(
      conditionSentence(
        condition({
          match: {
            combine: "all",
            clauses: [{ field: "title", op: "regex", value: "^Love" }],
          },
        }),
      ),
    ).toContain(
      'on songs where the title matches the regular expression "^Love"',
    );
  });

  it("says a boolean clause in words rather than as a value", () => {
    expect(
      conditionSentence(
        condition({
          match: {
            combine: "all",
            clauses: [
              { field: "is_duet", op: "equals", value: true },
              { field: "has_video", op: "equals", value: false },
            ],
          },
        }),
      ),
    ).toContain("on songs where it is a duet and it has no video");
  });

  it("reads a year clause as a year", () => {
    const say = (op: SelectorClause["op"]) =>
      conditionSentence(
        condition({
          match: {
            combine: "all",
            clauses: [{ field: "year", op, value: 1985 }],
          },
        }),
      );
    expect(say("=")).toContain("the year is 1985.");
    expect(say(">=")).toContain("the year is 1985 or later.");
    expect(say("<=")).toContain("the year is 1985 or earlier.");
  });

  it("says nothing about songs when nothing narrows them", () => {
    // No clauses is no restriction, whichever way they would have combined —
    // `evaluate._matches` says the same, so the sentence must not imply one.
    expect(
      conditionSentence(condition({ match: { combine: "any", clauses: [] } })),
    ).toBe("Over all time, some score of 9000 or more.");
  });
});
