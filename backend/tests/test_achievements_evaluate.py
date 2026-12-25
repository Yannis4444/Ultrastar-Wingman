"""The achievement engine, and the pass that writes down what it decided.

The semantics are checked over hand-built `ScoreRow`s: they are the whole contract of
`evaluate`, and building them by hand keeps a test about `different_artists` from also
being a test about SQL. Only the last section touches a database, and only to check that
the rows a pass writes say what the engine answered.

Conditions are built through `Condition.model_validate` rather than constructed, because
that is how they arrive — out of a JSON column, or off the wire.
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any, get_args

import pytest
from pydantic import ValidationError
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ultrastar_wingman.achievements import service
from ultrastar_wingman.achievements.evaluate import (
    Outcome,
    ScoreRow,
    _measure,
    evaluate,
)
from ultrastar_wingman.achievements.model import Achievement, PlayerAchievement
from ultrastar_wingman.achievements.schema import (
    MAX_PATTERN_LENGTH,
    MAX_SUBJECT_LENGTH,
    Condition,
    Metric,
    SelectorClause,
    SongSelector,
    parse_combine,
    parse_definition,
)
from ultrastar_wingman.auth.model import as_utc
from ultrastar_wingman.karaoke.model import Score, Sing
from ultrastar_wingman.songs.model import RemovedSong, Song
from ultrastar_wingman.songs.scanner import remember
from ultrastar_wingman.stats import service as stats

# A fixed instant: nothing here may depend on the wall clock.
START = datetime(2026, 9, 1, 20, 0, tzinfo=UTC)

PLAYER = "player-1"
OTHER_PLAYER = "player-2"
GONE_SONG_ID = "usdb:gone"


def row(
    score: int,
    *,
    sing_id: str = "sing-1",
    session_id: str | None = "party-a",
    song_id: str = "usdb:1",
    title: str | None = "Song",
    artist: str | None = "Artist",
    genre: str | None = None,
    language: str | None = None,
    edition: str | None = None,
    year: int | None = None,
    is_duet: bool | None = False,
    has_video: bool | None = False,
    placement: int | None = None,
    field_size: int | None = None,
) -> ScoreRow:
    return ScoreRow(
        score=score,
        sing_id=sing_id,
        session_id=session_id,
        song_id=song_id,
        title=title,
        artist=artist,
        genre=genre,
        language=language,
        edition=edition,
        year=year,
        is_duet=is_duet,
        has_video=has_video,
        placement=placement,
        field_size=field_size,
    )


def won(score: int, **fields: Any) -> ScoreRow:
    """A score that came first against somebody — the ordinary shape of a win."""
    return row(score, placement=1, field_size=2, **fields)


def orphan(score: int, *, sing_id: str = "sing-9", session_id: str | None = "party-a") -> ScoreRow:
    """A score whose song has left the library: every song field is None."""
    return ScoreRow(
        score=score,
        sing_id=sing_id,
        session_id=session_id,
        song_id=GONE_SONG_ID,
        title=None,
        artist=None,
        genre=None,
        language=None,
        edition=None,
        year=None,
        is_duet=None,
        has_video=None,
    )


def condition(**fields: Any) -> Condition:
    return Condition.model_validate(fields)


# ---------------------------------------------------------------- the condition models


def test_a_condition_chooses_songs_by_ids_or_by_a_selector_but_not_both() -> None:
    with pytest.raises(ValidationError):
        condition(
            metric="number_of_scores",
            comparator=">=",
            value=1,
            songs={"ids": ["usdb:1"]},
            match={"clauses": []},
        )


@pytest.mark.parametrize(
    "clause",
    [
        # A year cannot contain something, and text cannot be greater than something.
        {"field": "year", "op": "contains", "value": "197"},
        {"field": "title", "op": ">=", "value": "Bo"},
        # The value has to suit the field, or the clause could only ever not match.
        {"field": "year", "op": "=", "value": "1975"},
        {"field": "is_duet", "op": "equals", "value": 1},
        {"field": "genre", "op": "equals", "value": True},
        # Only `equals` says anything about a yes/no field.
        {"field": "has_video", "op": "contains", "value": True},
        # A pattern is a test on text and on nothing else.
        {"field": "year", "op": "regex", "value": "19[0-9]{2}"},
        {"field": "is_duet", "op": "regex", "value": True},
        # And a pattern is text: a number or a yes/no is refused before anything tries to
        # compile it, the way it is for the other three text operators.
        {"field": "title", "op": "regex", "value": 1975},
        {"field": "title", "op": "regex", "value": True},
    ],
)
def test_a_clause_its_field_cannot_answer_is_refused(clause: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        condition(metric="number_of_scores", comparator=">=", value=1, match={"clauses": [clause]})


@pytest.mark.parametrize(
    "pattern",
    [
        # `re.search("", …)` matches everything, so an empty pattern is not a rule.
        "",
        # Past the cap. Perfectly compilable, and still not something anybody typed.
        "a" * (MAX_PATTERN_LENGTH + 1),
        # Python's own refusals, which are what makes the operator worth checking at all.
        "(a+",
        "[a-",
        "*nope",
        # Valid in some other dialect, not in Python's — the backend is the authority.
        "(?<name>x)",
        # Refused by `re.compile` with an `OverflowError` and not an `re.error`: fifteen
        # characters that used to be a 500 at the API and an exception thrown out of
        # `parse_definition`, whose contract is that it never throws one.
        "(a){4294967296}",
    ],
)
def test_a_pattern_python_cannot_read_is_refused_at_the_door(pattern: str) -> None:
    """Every way in goes through these models, so this one refusal is the API's 422, the
    archive's named rejection and a `PATCH`'s alike."""
    with pytest.raises(ValidationError):
        condition(
            metric="number_of_scores",
            comparator=">=",
            value=1,
            match={"clauses": [{"field": "title", "op": "regex", "value": pattern}]},
        )


def test_a_pattern_at_the_cap_is_still_accepted() -> None:
    condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"clauses": [{"field": "title", "op": "regex", "value": "a" * MAX_PATTERN_LENGTH}]},
    )


# Every shape of catastrophic backtracking there is: a repetition wrapped around a
# repetition, a repetition around an alternation whose branches overlap, a chain of
# open-ended repetitions, and a chain of optional ones. Each of them, on a subject of a few
# dozen characters, asks `re` for more steps than there are seconds in a year — and `re`
# cannot be interrupted, so one reaching an evaluation pass would hold the event loop for
# good. None of them may get in.
CATASTROPHIC_PATTERNS = [
    "(a+)+b",
    "(a*)*b",
    "((a)*)*b",
    "(x+x+)+y",
    "(a|a)+b",
    "(?:a|aa)+$",
    "([a-z]+)*z",
    r"(\s*)+$",
    "a*" * 20 + "b",
    ".*" * 12 + "zz",
    "a?" * 30 + "b",
]


@pytest.mark.parametrize("pattern", CATASTROPHIC_PATTERNS)
def test_a_pattern_that_would_never_finish_is_refused_at_every_door(
    pattern: str, caplog: pytest.LogCaptureFixture
) -> None:
    """The two doors that validate — the API's `POST`/`PATCH` and an imported archive, both
    of them these models — and the third that cannot, a definition somebody wrote straight
    into the SQLite column: that one is read back by `parse_definition`, which puts the same
    models in front of it, so the row is unreadable and therefore never satisfied.

    Nothing here ever *runs* the pattern, which is the point: a test that did would be the
    hang it is testing for.
    """
    clause = {"field": "title", "op": "regex", "value": pattern}
    with pytest.raises(ValidationError):
        condition(metric="number_of_scores", comparator=">=", value=1, match={"clauses": [clause]})

    stored = [
        {
            "metric": "number_of_scores",
            "comparator": ">=",
            "value": 1,
            "match": {"clauses": [clause]},
        }
    ]
    with caplog.at_level(logging.WARNING):
        assert parse_definition("the-hand-edited-one", stored) is None
    assert "the-hand-edited-one" in caplog.text


@pytest.mark.parametrize(
    "pattern",
    [
        # Everything the documentation offers a host, and everything the tests below build
        # on: the budget is worthless if it refuses the rules the operator exists for.
        "^Love",
        "^Love$",
        "^(Live|Unplugged)",
        r"^(?-i:Live) at .*\d{4}$",
        r"^\D+$",
        r"\bLove\b",
        "^(?:The )?Love$",
        ".*Live.*",
        "^(queen|abba)$",
        # A look-around costs like anything else and is not refused: "every song except a
        # live recording" is a song rule there is no other way to write.
        "^(?!.*Live)",
        # Two open-ended repetitions and a five-way alternation between them — comfortably
        # the most an ordinary rule asks for.
        ".*(Live|Unplugged|Acoustic|Session|Demo).*",
        "^[A-Z][a-z]+ [A-Z][a-z]+$",
        "19[0-9]{2}",
    ],
)
def test_the_budget_leaves_every_pattern_a_song_rule_actually_wants(pattern: str) -> None:
    condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"clauses": [{"field": "title", "op": "regex", "value": pattern}]},
    )


def test_an_unreadable_definition_is_never_satisfied_rather_than_an_exception(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Whoever has to repair the row needs to be told which one it is.
    with caplog.at_level(logging.WARNING):
        assert parse_definition("the-broken-one", [{"metric": "nonsense"}]) is None
    assert "the-broken-one" in caplog.text

    # A definition that is not a list of conditions at all, and one with a hole in it.
    assert parse_definition("broken", {"metric": "any_score"}) is None
    assert parse_definition("broken", None) is None
    assert parse_definition("broken", [None]) is None
    assert parse_definition("fine", [{"metric": "any_score", "comparator": ">=", "value": 1}]) == [
        condition(metric="any_score", comparator=">=", value=1)
    ]


def test_an_achievement_that_asks_for_nothing_is_earned_by_nobody() -> None:
    assert evaluate([], [row(9000)]) == Outcome(False, None, None, None)


# ------------------------------------------------------------------------- the metrics


# Two scores in one sing (a duet), one song sung twice, three songs, two artists once the
# case is folded, one genre once the case and the literal "None" are dealt with, and two
# decades.
METRIC_ROWS = [
    row(1000, sing_id="s1", song_id="usdb:1", artist="Queen", genre="Rock", year=1985),
    row(2000, sing_id="s1", song_id="usdb:1", artist="Queen", genre="Rock", year=1985),
    row(3001, sing_id="s2", song_id="usdb:2", artist="queen", genre=" rock ", year=1989),
    row(4000, sing_id="s3", song_id="usdb:3", artist="ABBA", genre="None", year=1977),
    row(5000, sing_id="s4", song_id="usdb:1", artist="Queen", genre="Rock", year=1985),
]


@pytest.mark.parametrize(
    ("metric", "expected"),
    [
        ("sum_of_scores", 15001),
        # Rounded down: 15001 / 5 is 3000.2.
        ("average_score", 3000),
        ("number_of_scores", 5),
        ("number_of_sings", 4),
        ("different_songs", 3),
        ("different_artists", 2),
        # "Rock" and " rock " are one; the literal "None" is no genre at all.
        ("different_genres", 1),
        # 1985 and 1989 are the same decade; 1977 is another.
        ("different_decades", 2),
        # `usdb:1` was sung twice (`s1` and `s4`); its duet scores are still one sing.
        ("most_sings_of_one_song", 2),
    ],
)
def test_each_metric_measures_what_it_says(metric: str, expected: int) -> None:
    assert evaluate([condition(metric=metric, comparator="=", value=expected)], METRIC_ROWS).earned
    assert not evaluate(
        [condition(metric=metric, comparator="=", value=expected + 1)], METRIC_ROWS
    ).earned


def test_every_metric_the_vocabulary_names_is_actually_measured() -> None:
    """`_measure`'s `match` has no default arm, so a metric added to the `Literal` without
    one falls through as `None` — which never satisfies anything and never raises either. An
    achievement asking for it would simply be unearnable, quietly, for everybody.

    This is the net under that: every metric the schema names answers with a number over the
    same handful of rows, and a metric added to one file and not the other fails here.
    """
    for metric in get_args(Metric):
        measured = _measure(condition(metric=metric, comparator=">=", value=1), METRIC_ROWS)
        assert isinstance(measured, int), f"{metric} measured nothing"
        # And the whole way through, not only the private function: nobody has fewer than
        # zero of anything, so every metric is satisfied at zero over rows that exist.
        assert evaluate([condition(metric=metric, comparator=">=", value=0)], METRIC_ROWS).earned


def test_different_genres_ignores_the_word_usdb_writes_for_no_genre() -> None:
    """`#GENRE:None` is USDB's empty header (`songs.txt.no_value`) and a row scanned before
    that rule existed still holds the word. Neither is a genre anybody sang."""
    rows = [
        row(1000, sing_id="s1", song_id="usdb:1", genre="None"),
        row(1000, sing_id="s2", song_id="usdb:2", genre="none"),
        row(1000, sing_id="s3", song_id="usdb:3", genre="  "),
        row(1000, sing_id="s4", song_id="usdb:4", genre=None),
        row(1000, sing_id="s5", song_id="usdb:5", genre="Schlager"),
    ]
    assert evaluate([condition(metric="different_genres", comparator="=", value=1)], rows).earned


def test_a_genre_line_naming_two_kinds_of_music_is_one_genre() -> None:
    """Whatever the file says is the value, commas included: the Genre facet offers
    "Hip-Hop, Rap" as one entry of the drop-down, and this counts what that facet shows.
    Splitting it here would make the two surfaces disagree about the same library."""
    rows = [
        row(1000, sing_id="s1", song_id="usdb:1", genre="Hip-Hop, Rap"),
        row(1000, sing_id="s2", song_id="usdb:2", genre="Rap"),
    ]
    assert _measure(condition(metric="different_genres", comparator=">=", value=1), rows) == 2


def test_different_decades_ignores_a_song_with_no_year() -> None:
    """A song nobody wrote a year into belongs to no decade, and "the unknowns" is not one."""
    rows = [
        row(1000, sing_id="s1", song_id="usdb:1", year=None),
        row(1000, sing_id="s2", song_id="usdb:2", year=1999),
        row(1000, sing_id="s3", song_id="usdb:3", year=1990),
    ]
    assert evaluate([condition(metric="different_decades", comparator="=", value=1)], rows).earned


def test_a_decade_ends_at_the_nine() -> None:
    """Where the buckets are cut, since a year is a number and nothing about it says so:
    1990 to 1999 is one decade and 2000 starts the next. The two years libraries really hold
    at the edges of what `#YEAR` can say are in here too — a year of 0 is a decade like any
    other, and a five-digit typo lands in its own instead of breaking the count."""
    edges = [
        row(1000, sing_id="s1", song_id="usdb:1", year=1999),
        row(1000, sing_id="s2", song_id="usdb:2", year=2000),
        row(1000, sing_id="s3", song_id="usdb:3", year=2009),
        row(1000, sing_id="s4", song_id="usdb:4", year=2010),
    ]
    # 1990, 2000, 2000 again, 2010.
    assert _measure(condition(metric="different_decades", comparator=">=", value=1), edges) == 3
    odd = [
        row(1000, sing_id="s1", song_id="usdb:1", year=0),
        row(1000, sing_id="s2", song_id="usdb:2", year=20144),
    ]
    assert _measure(condition(metric="different_decades", comparator=">=", value=1), odd) == 2


def test_most_sings_of_one_song_is_the_song_that_was_sung_most() -> None:
    """The other songs in between do not matter — "sing the same song three times" is this
    metric at three, over any number of parties."""
    rows = [
        row(1000, sing_id="s1", song_id="usdb:1"),
        row(1000, sing_id="s2", song_id="usdb:2"),
        row(1000, sing_id="s3", song_id="usdb:1"),
        row(1000, sing_id="s4", song_id="usdb:2"),
        row(1000, sing_id="s5", song_id="usdb:2"),
    ]
    assert evaluate(
        [condition(metric="most_sings_of_one_song", comparator=">=", value=3)], rows
    ).earned
    assert not evaluate(
        [condition(metric="most_sings_of_one_song", comparator=">=", value=4)], rows
    ).earned
    # Nothing at all is not one sing of one song.
    assert _measure(condition(metric="most_sings_of_one_song", comparator=">=", value=1), []) == 0


def test_any_score_reads_the_best_one_upward_and_the_worst_one_downward() -> None:
    rows = [row(1000), row(9000)]
    assert evaluate([condition(metric="any_score", comparator=">=", value=9000)], rows).earned
    assert evaluate([condition(metric="any_score", comparator=">", value=8999)], rows).earned
    assert not evaluate([condition(metric="any_score", comparator=">=", value=9001)], rows).earned
    assert evaluate([condition(metric="any_score", comparator="<=", value=1000)], rows).earned
    assert evaluate([condition(metric="any_score", comparator="<", value=1001)], rows).earned
    assert not evaluate([condition(metric="any_score", comparator="<=", value=999)], rows).earned


def test_any_score_with_equals_asks_whether_some_score_is_that_number() -> None:
    """Neither end of the set: "a score of exactly 9000" is an existence test, so both the
    best and the worst satisfy it and a number between them satisfies nothing."""
    rows = [row(1000), row(9000)]
    assert evaluate([condition(metric="any_score", comparator="=", value=9000)], rows).earned
    assert evaluate([condition(metric="any_score", comparator="=", value=1000)], rows).earned
    assert not evaluate([condition(metric="any_score", comparator="=", value=5000)], rows).earned


def test_any_score_with_equals_only_looks_at_the_scores_the_filters_left() -> None:
    exactly_1000_among_the_high_ones = condition(
        metric="any_score", comparator="=", value=1000, score_filter={"min": 2000}
    )
    assert not evaluate([exactly_1000_among_the_high_ones], [row(1000), row(9000)]).earned


def test_average_score_over_nothing_is_not_satisfiable() -> None:
    """Not even by a condition every average would meet — an average of nothing is not a
    number, and the filter here leaves no scores at all."""
    nothing_survives = condition(
        metric="average_score", comparator="<=", value=1_000_000, score_filter={"min": 9000}
    )
    assert not evaluate([nothing_survives], [row(1000)]).earned


def test_different_artists_ignores_a_song_that_left_the_library() -> None:
    rows = [row(1000, artist="Queen"), orphan(2000)]
    assert evaluate([condition(metric="different_artists", comparator="=", value=1)], rows).earned


# --------------------------------------------------------------------------- the wins


def wins(rows: list[ScoreRow], count: int) -> bool:
    return evaluate([condition(metric="number_of_wins", comparator="=", value=count)], rows).earned


def test_number_of_wins_counts_the_sings_this_singer_came_first_in() -> None:
    rows = [
        won(9000, sing_id="s1"),
        row(4000, sing_id="s2", placement=2, field_size=3),
        won(8000, sing_id="s3"),
    ]
    assert wins(rows, 2)


def test_a_shared_first_place_is_a_win_for_everybody_who_holds_it() -> None:
    """Standard competition ranking gives both singers a placement of 1, and both of them
    came first: nobody came second to them."""
    assert wins([row(9000, sing_id="s1", placement=1, field_size=2)], 1)


def test_a_solo_sing_is_not_a_win() -> None:
    """One score in the field means there was nobody to beat, and `field_size` is the only
    thing that still says so once the evening is over."""
    assert wins([row(9000, sing_id="s1", placement=1, field_size=1)], 0)


def test_a_score_with_no_placement_recorded_is_not_a_win() -> None:
    """Everything sung before migration 0026 that the backfill could not reach. Unknown is
    not a win — the count is the honest floor rather than a guess."""
    assert wins([row(9000), row(8000, placement=None, field_size=4)], 0)


def test_number_of_wins_counts_only_the_scores_the_filters_left() -> None:
    """The metric runs after the filters like every other one: "won a song by ABBA" and "won
    with 9000 or more" are both built that way."""
    rows = [won(9000, sing_id="s1", artist="ABBA"), won(4000, sing_id="s2", artist="Queen")]
    high = condition(metric="number_of_wins", comparator=">=", value=1, score_filter={"min": 9000})
    assert evaluate([high], rows).earned
    assert not evaluate([high], [rows[1]]).earned
    abba = condition(
        metric="number_of_wins",
        comparator=">=",
        value=1,
        match={"clauses": [{"field": "artist", "op": "equals", "value": "ABBA"}]},
    )
    assert evaluate([abba], rows).earned
    assert not evaluate([abba], [rows[1]]).earned


def test_wins_can_be_asked_for_inside_one_party() -> None:
    """Two wins tonight, not two wins spread over two evenings."""
    two_tonight = condition(scope="session", metric="number_of_wins", comparator=">=", value=2)
    spread = [
        won(9000, sing_id="s1", session_id="party-a"),
        won(8000, sing_id="s2", session_id="party-b"),
    ]
    assert not evaluate([two_tonight], spread).earned
    together = [
        won(9000, sing_id="s1", session_id="party-a"),
        won(8000, sing_id="s2", session_id="party-a"),
    ]
    outcome = evaluate([two_tonight], together)
    assert outcome.earned
    assert outcome.session_id == "party-a"


def test_wins_progress_towards_their_target_like_any_other_count() -> None:
    """`number_of_wins` needs nothing of its own in `_target`: it is a count compared
    upward, so the progress rule already draws a bar for it."""
    outcome = evaluate(
        [condition(metric="number_of_wins", comparator=">=", value=5)],
        [won(9000, sing_id="s1"), won(8000, sing_id="s2")],
    )
    assert not outcome.earned
    assert (outcome.progress_current, outcome.progress_target) == (2, 5)


# ------------------------------------------------------------------------- the filters


def test_score_filter_drops_rows_before_the_metric_is_computed() -> None:
    rows = [row(1000), row(9000), row(9500)]
    above = {"min": 9000}
    assert evaluate(
        [condition(metric="number_of_scores", comparator=">=", value=2, score_filter=above)], rows
    ).earned
    assert not evaluate(
        [condition(metric="number_of_scores", comparator=">=", value=3, score_filter=above)], rows
    ).earned
    exactly_9000 = {"min": 9000, "max": 9000}
    assert evaluate(
        [condition(metric="number_of_scores", comparator="=", value=1, score_filter=exactly_9000)],
        rows,
    ).earned


def test_songs_limits_a_condition_to_the_ids_it_names() -> None:
    rows = [row(9000, song_id="usdb:1"), row(1000, song_id="usdb:2")]
    on_one = condition(metric="any_score", comparator=">=", value=9000, songs={"ids": ["usdb:1"]})
    on_the_other = condition(
        metric="any_score", comparator=">=", value=9000, songs={"ids": ["usdb:2"]}
    )
    assert evaluate([on_one], rows).earned
    assert not evaluate([on_the_other], rows).earned


SELECTOR_SONG = row(
    5000,
    title="Bohemian Rhapsody",
    artist="Queen",
    genre="Rock",
    language="English",
    edition="Best Of",
    year=1975,
    is_duet=True,
    has_video=False,
)


@pytest.mark.parametrize(
    ("clause", "matches"),
    [
        # Text: four operators, all case-insensitive.
        ({"field": "title", "op": "contains", "value": "RHAPSODY"}, True),
        ({"field": "title", "op": "contains", "value": "waltz"}, False),
        ({"field": "title", "op": "starts_with", "value": "bohemian"}, True),
        ({"field": "title", "op": "starts_with", "value": "rhapsody"}, False),
        ({"field": "artist", "op": "equals", "value": "queen"}, True),
        ({"field": "artist", "op": "equals", "value": "que"}, False),
        ({"field": "genre", "op": "contains", "value": "roc"}, True),
        ({"field": "language", "op": "equals", "value": "english"}, True),
        ({"field": "edition", "op": "starts_with", "value": "BEST"}, True),
        # A pattern searches, so it matches anywhere in the field the way `contains` does,
        # and `^` / `$` are how the whole of it is asked for.
        ({"field": "title", "op": "regex", "value": "rhaps"}, True),
        ({"field": "title", "op": "regex", "value": "^bohemian"}, True),
        ({"field": "title", "op": "regex", "value": "^rhapsody"}, False),
        ({"field": "title", "op": "regex", "value": "^Bohemian Rhapsody$"}, True),
        ({"field": "title", "op": "regex", "value": "^Bohemian$"}, False),
        ({"field": "artist", "op": "regex", "value": "^(queen|abba)$"}, True),
        ({"field": "artist", "op": "regex", "value": "^(kiss|abba)$"}, False),
        # An uppercase metacharacter means what it says. Were the pattern casefolded the
        # way the other three operators fold their value, `\D` would become `\d` and these
        # two would answer the other way round.
        ({"field": "title", "op": "regex", "value": r"^\D+$"}, True),
        ({"field": "title", "op": "regex", "value": r"^\d+$"}, False),
        # The year takes the three number operators.
        ({"field": "year", "op": "=", "value": 1975}, True),
        ({"field": "year", "op": ">=", "value": 1975}, True),
        ({"field": "year", "op": ">=", "value": 1976}, False),
        ({"field": "year", "op": "<=", "value": 1974}, False),
        # The two booleans take `equals` and nothing else.
        ({"field": "is_duet", "op": "equals", "value": True}, True),
        ({"field": "is_duet", "op": "equals", "value": False}, False),
        ({"field": "has_video", "op": "equals", "value": False}, True),
        ({"field": "has_video", "op": "equals", "value": True}, False),
    ],
)
def test_every_selector_field_and_operator(clause: dict[str, Any], matches: bool) -> None:
    one_matching_score = condition(
        metric="number_of_scores", comparator=">=", value=1, match={"clauses": [clause]}
    )
    assert evaluate([one_matching_score], [SELECTOR_SONG]).earned is matches


def test_combine_all_wants_every_clause_and_any_wants_one() -> None:
    right_and_wrong = [
        {"field": "genre", "op": "equals", "value": "Rock"},
        {"field": "artist", "op": "equals", "value": "ABBA"},
    ]
    both = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"combine": "all", "clauses": right_and_wrong},
    )
    either = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"combine": "any", "clauses": right_and_wrong},
    )
    assert not evaluate([both], [SELECTOR_SONG]).earned
    assert evaluate([either], [SELECTOR_SONG]).earned


def test_a_pattern_combines_with_its_neighbours_like_any_other_clause() -> None:
    """`regex` is one more operator, not a second kind of rule: `all` and `any` weigh it
    exactly as they weigh an `equals` beside it."""
    a_pattern_and_a_wrong_one = [
        {"field": "title", "op": "regex", "value": "^Bohemian"},
        {"field": "artist", "op": "equals", "value": "ABBA"},
    ]
    both = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"combine": "all", "clauses": a_pattern_and_a_wrong_one},
    )
    either = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"combine": "any", "clauses": a_pattern_and_a_wrong_one},
    )
    assert not evaluate([both], [SELECTOR_SONG]).earned
    assert evaluate([either], [SELECTOR_SONG]).earned


def _matching(clause: dict[str, Any], rows: list[ScoreRow]) -> bool:
    """Whether one clause matches at least one of these rows."""
    return evaluate(
        [
            condition(
                metric="number_of_scores", comparator=">=", value=1, match={"clauses": [clause]}
            )
        ],
        rows,
    ).earned


def test_a_pattern_ignores_case_unless_it_says_otherwise() -> None:
    """The other three text operators casefold both sides, so this one is case-insensitive
    too — and an author who does care says so with the scoped flag, which is the whole
    reason a bare `(?-i)` is not the form the editor names."""
    assert _matching({"field": "title", "op": "regex", "value": "BOHEMIAN"}, [SELECTOR_SONG])
    assert _matching({"field": "title", "op": "regex", "value": "(?-i:Bohemian)"}, [SELECTOR_SONG])
    assert not _matching(
        {"field": "title", "op": "regex", "value": "(?-i:bohemian)"}, [SELECTOR_SONG]
    )


def test_a_pattern_on_a_field_the_song_does_not_have_never_matches() -> None:
    """The rule every operator obeys: a song whose file says nothing about a field never
    matches a rule about it. `^$` is the one that would break it — an empty genre is not an
    empty string, it is no genre at all."""
    no_genre = [row(5000, genre=None)]
    assert not _matching({"field": "genre", "op": "regex", "value": "^$"}, no_genre)
    assert not _matching({"field": "genre", "op": "regex", "value": ".*"}, no_genre)


def test_a_pattern_is_run_against_the_front_of_a_field_and_no_further() -> None:
    """`MAX_SUBJECT_LENGTH`, which is what makes the pattern budget a real bound rather
    than an estimate. No title anybody has comes near it, and a pass over rows that do is
    still quick — the whole reason the cap is here."""
    long_title = "Love" + "!" * 400
    assert _matching(
        {"field": "title", "op": "regex", "value": "^Love"}, [row(9000, title=long_title)]
    )
    # Past the cap, so as far as a pattern is concerned it is not in the field at all.
    beyond = "!" * MAX_SUBJECT_LENGTH + "Love"
    assert not _matching(
        {"field": "title", "op": "regex", "value": "Love"}, [row(9000, title=beyond)]
    )
    # And an open-ended repetition over a field that long is still an ordinary match.
    assert _matching(
        {"field": "title", "op": "regex", "value": "^.*!$"}, [row(9000, title=long_title)]
    )


def test_a_pattern_that_cannot_compile_never_matches_and_never_raises(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """`SelectorClause` refuses one at every door, so this is the row somebody edited
    straight into the database — and one such row must no more break the pass for every
    other achievement than an unreadable definition does. Hence `model_construct`: there is
    no other way to get a pattern this bad past the models."""
    unreadable = Condition.model_construct(
        scope="global",
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match=SongSelector.model_construct(
            combine="all",
            clauses=[SelectorClause.model_construct(field="title", op="regex", value="(a+")],
        ),
    )
    with caplog.at_level(logging.WARNING):
        assert not evaluate([unreadable], [SELECTOR_SONG]).earned
    assert "unterminated" in caplog.text


def test_a_stored_definition_with_an_unreadable_pattern_is_never_satisfied(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The same row read the way an evaluation pass reads it: `None`, a warning naming the
    achievement, and no exception."""
    stored = [
        {
            "metric": "number_of_scores",
            "comparator": ">=",
            "value": 1,
            "match": {"clauses": [{"field": "title", "op": "regex", "value": "(a+"}]},
        }
    ]
    with caplog.at_level(logging.WARNING):
        assert parse_definition("the-hand-edited-one", stored) is None
    assert "the-hand-edited-one" in caplog.text


def test_a_clause_on_a_field_the_song_does_not_have_never_matches() -> None:
    """A song with no genre is not "genre equals anything" — under `any`, where a single
    matching clause would be enough, it still contributes nothing."""
    no_genre = row(5000, genre=None, artist="Queen")
    genre_or_artist = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={
            "combine": "any",
            "clauses": [{"field": "genre", "op": "contains", "value": "rock"}],
        },
    )
    assert not evaluate([genre_or_artist], [no_genre]).earned
    assert evaluate(
        [
            condition(
                metric="number_of_scores",
                comparator=">=",
                value=1,
                match={
                    "combine": "any",
                    "clauses": [
                        {"field": "genre", "op": "contains", "value": "rock"},
                        {"field": "artist", "op": "equals", "value": "queen"},
                    ],
                },
            )
        ],
        [no_genre],
    ).earned


def test_a_song_that_left_the_library_counts_only_for_an_unfiltered_condition() -> None:
    rows = [orphan(9000)]
    assert evaluate([condition(metric="any_score", comparator=">=", value=9000)], rows).earned
    by_id = condition(
        metric="any_score", comparator=">=", value=9000, songs={"ids": [GONE_SONG_ID]}
    )
    assert not evaluate([by_id], rows).earned
    # Even a selector that restricts nothing: there is no metadata row left to have matched.
    by_nothing_in_particular = condition(
        metric="any_score", comparator=">=", value=9000, match={"clauses": []}
    )
    assert not evaluate([by_nothing_in_particular], rows).earned


# ------------------------------------------------------------ global and session scope


def test_session_conditions_must_hold_inside_one_and_the_same_party() -> None:
    two_in_one_party = condition(
        scope="session", metric="number_of_scores", comparator=">=", value=2
    )
    spread_over_two = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-b"),
    ]
    assert not evaluate([two_in_one_party], spread_over_two).earned

    in_one = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-a"),
    ]
    outcome = evaluate([two_in_one_party], in_one)
    assert outcome.earned
    assert outcome.session_id == "party-a"


def test_two_session_conditions_want_one_party_that_satisfies_both() -> None:
    """Not "each condition is satisfied by some party": the party is the same for every
    session-scoped condition of an achievement, which is the whole point of the scope."""
    two_scores = condition(scope="session", metric="number_of_scores", comparator=">=", value=2)
    a_high_one = condition(scope="session", metric="any_score", comparator=">=", value=9000)
    each_in_its_own_party = [
        row(1000, sing_id="s1", session_id="party-a"),
        row(1000, sing_id="s2", session_id="party-a"),
        row(9000, sing_id="s3", session_id="party-b"),
    ]
    assert not evaluate([two_scores, a_high_one], each_in_its_own_party).earned

    both_in_one = each_in_its_own_party + [row(9000, sing_id="s4", session_id="party-a")]
    outcome = evaluate([two_scores, a_high_one], both_in_one)
    assert outcome.earned
    assert outcome.session_id == "party-a"


def test_the_earliest_party_that_satisfies_it_is_the_one_it_was_earned_in() -> None:
    one_score = condition(scope="session", metric="number_of_scores", comparator=">=", value=1)
    rows = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-b"),
    ]
    assert evaluate([one_score], rows).session_id == "party-a"


def test_a_mixed_achievement_wants_one_party_and_the_whole_record() -> None:
    conditions = [
        condition(scope="session", metric="number_of_scores", comparator=">=", value=2),
        condition(metric="number_of_scores", comparator=">=", value=4),
    ]
    one_party_but_too_few_overall = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-a"),
    ]
    assert not evaluate(conditions, one_party_but_too_few_overall).earned

    enough_overall_but_no_single_party = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-b"),
        row(9000, sing_id="s3", session_id="party-c"),
        row(9000, sing_id="s4", session_id="party-d"),
    ]
    assert not evaluate(conditions, enough_overall_but_no_single_party).earned

    both = enough_overall_but_no_single_party[:1] + [
        row(9000, sing_id="s5", session_id="party-a"),
        row(9000, sing_id="s6", session_id="party-b"),
        row(9000, sing_id="s7", session_id="party-c"),
    ]
    outcome = evaluate(conditions, both)
    assert outcome.earned
    assert outcome.session_id == "party-a"


def test_a_global_only_achievement_names_no_party() -> None:
    outcome = evaluate([condition(metric="number_of_scores", comparator=">=", value=1)], [row(1)])
    assert outcome.earned
    assert outcome.session_id is None


def test_a_score_outside_any_party_still_counts_globally() -> None:
    rows = [row(9000, sing_id="s1", session_id=None), row(9000, sing_id="s2", session_id=None)]
    session_scoped = condition(scope="session", metric="number_of_scores", comparator=">=", value=2)
    assert not evaluate([session_scoped], rows).earned
    assert evaluate([condition(metric="number_of_scores", comparator=">=", value=2)], rows).earned


# ------------------------------------------------------------------------- the progress


def test_progress_counts_toward_the_number_that_would_satisfy_the_condition() -> None:
    rows = [row(1000, sing_id="s1"), row(2000, sing_id="s2")]
    at_least = evaluate([condition(metric="number_of_scores", comparator=">=", value=10)], rows)
    assert (at_least.progress_current, at_least.progress_target) == (2, 10)
    # `>` has to be exceeded, so "more than ten" is a target of eleven.
    more_than = evaluate([condition(metric="number_of_scores", comparator=">", value=10)], rows)
    assert (more_than.progress_current, more_than.progress_target) == (2, 11)


def test_progress_is_stored_uncapped() -> None:
    rows = [row(1000, sing_id="s1"), row(2000, sing_id="s2"), row(3000, sing_id="s3")]
    outcome = evaluate([condition(metric="number_of_scores", comparator=">=", value=2)], rows)
    assert outcome.earned
    assert (outcome.progress_current, outcome.progress_target) == (3, 2)


@pytest.mark.parametrize(("comparator", "value"), [("=", 1000), ("<", 1001), ("<=", 1000)])
def test_a_condition_with_no_direction_to_grow_in_draws_no_bar(comparator: str, value: int) -> None:
    outcome = evaluate(
        [condition(metric="any_score", comparator=comparator, value=value)], [row(1000)]
    )
    assert outcome.earned
    assert (outcome.progress_current, outcome.progress_target) == (None, None)


def test_progress_is_the_least_complete_condition() -> None:
    rows = [row(9000)]
    conditions = [
        # Half way.
        condition(metric="number_of_scores", comparator=">=", value=2),
        # Barely started, and so the honest number.
        condition(metric="sum_of_scores", comparator=">=", value=100_000),
    ]
    outcome = evaluate(conditions, rows)
    assert (outcome.progress_current, outcome.progress_target) == (9000, 100_000)


def test_progress_beside_a_condition_that_has_none() -> None:
    """A non-progressible condition is skipped, not treated as zero — otherwise every
    achievement with a `<` in it would draw an empty bar forever."""
    conditions = [
        condition(metric="any_score", comparator="<", value=100),
        condition(metric="number_of_scores", comparator=">=", value=4),
    ]
    outcome = evaluate(conditions, [row(50, sing_id="s1"), row(60, sing_id="s2")])
    assert (outcome.progress_current, outcome.progress_target) == (2, 4)


def test_session_progress_is_the_newest_party_and_not_the_best_one() -> None:
    """Five scores in one evening is about the evening being sung, so the bar counts the
    party the singer is in — even when a party months ago got further. A bar stuck at four
    from last summer would say somebody is one score away when they are five."""
    rows = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-a"),
        row(9000, sing_id="s3", session_id="party-a"),
        row(9000, sing_id="s4", session_id="party-a"),
        row(9000, sing_id="s5", session_id="party-b"),
    ]
    outcome = evaluate(
        [condition(scope="session", metric="number_of_scores", comparator=">=", value=5)], rows
    )
    assert not outcome.earned
    # One in the newest party, not the four the older one reached and not five over both.
    assert (outcome.progress_current, outcome.progress_target) == (1, 5)
    # And which party that was, so the API can tell tonight's number from last month's.
    assert outcome.progress_session_id == "party-b"


def test_an_earned_badge_counts_the_party_that_earned_it() -> None:
    """Once a party has satisfied the session-scoped conditions, that is the party the bar
    is measured in — for good.

    The number beside an earned badge is a record of how it was reached, so an earned "three
    scores in one evening" reads 3 of 3 whatever is being sung tonight. Measuring the newest
    party instead would file "1 of 3" against a badge somebody already holds, and every
    later party would rewrite it again.
    """
    rows = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-a"),
        row(9000, sing_id="s3", session_id="party-a"),
        row(9000, sing_id="s4", session_id="party-b"),
    ]
    outcome = evaluate(
        [condition(scope="session", metric="number_of_scores", comparator=">=", value=3)], rows
    )
    assert outcome.earned
    assert (outcome.progress_current, outcome.progress_target) == (3, 3)
    assert (outcome.session_id, outcome.progress_session_id) == ("party-a", "party-a")


def test_a_mixed_achievement_whose_evening_is_done_counts_what_is_left() -> None:
    """The one-evening half holds in `party-a`, so what is left of this achievement is the
    global condition — and that is the honest bar. Measuring the session condition in the
    newest party would say "1 of 3" about an evening that already happened, and hide the
    ninety-six scores the achievement is really waiting for."""
    rows = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-a"),
        row(9000, sing_id="s3", session_id="party-a"),
        row(9000, sing_id="s4", session_id="party-b"),
    ]
    outcome = evaluate(
        [
            condition(scope="session", metric="number_of_scores", comparator=">=", value=3),
            condition(metric="number_of_scores", comparator=">=", value=100),
        ],
        rows,
    )
    assert not outcome.earned
    assert (outcome.progress_current, outcome.progress_target) == (4, 100)
    # A global condition's number belongs to no party, so nothing zeroes it in the morning.
    assert outcome.progress_session_id is None


def test_progress_from_a_global_condition_names_no_party() -> None:
    """Nothing to compare against a running party: it was counted over the whole record."""
    outcome = evaluate(
        [condition(metric="number_of_scores", comparator=">=", value=5)],
        [row(9000, sing_id="s1", session_id="party-a")],
    )
    assert (outcome.progress_current, outcome.progress_session_id) == (1, None)


def test_the_weakest_condition_is_the_one_whose_party_is_remembered() -> None:
    """Progress is one condition's, so the party it names is that condition's too. The
    session-scoped one is the weaker here, so the row counts tonight."""
    conditions = [
        condition(metric="number_of_scores", comparator=">=", value=2),
        condition(scope="session", metric="number_of_scores", comparator=">=", value=4),
    ]
    rows = [
        row(9000, sing_id="s1", session_id="party-a"),
        row(9000, sing_id="s2", session_id="party-b"),
    ]
    outcome = evaluate(conditions, rows)
    assert (outcome.progress_current, outcome.progress_target) == (1, 4)
    assert outcome.progress_session_id == "party-b"


def test_a_session_condition_over_scores_that_belong_to_no_party_starts_at_zero() -> None:
    """A sing recorded before parties existed helps no session-scoped condition, so there is
    no party to name and nothing counted in one."""
    outcome = evaluate(
        [condition(scope="session", metric="number_of_scores", comparator=">=", value=3)],
        [row(9000, sing_id="s1", session_id=None)],
    )
    assert (outcome.progress_current, outcome.progress_target) == (0, 3)
    assert outcome.progress_session_id is None


# ------------------------------------------------------------- any one of the conditions

# The shape the feature was asked for with: a score of exactly 1111, or of exactly 2222, or
# of exactly 3333 — "a repdigit" — which no list of conditions that all have to hold can say.
EITHER_NUMBER = [
    condition(metric="any_score", comparator="=", value=1111),
    condition(metric="any_score", comparator="=", value=2222),
    condition(metric="any_score", comparator="=", value=3333),
]


def test_any_holds_when_one_condition_does_and_all_still_wants_every_one() -> None:
    rows = [row(2222), row(5000, sing_id="s2")]

    assert evaluate(EITHER_NUMBER, rows, "any").earned is True
    assert evaluate(EITHER_NUMBER, rows, "all").earned is False
    # And `all` is still what nothing said means.
    assert evaluate(EITHER_NUMBER, rows) == evaluate(EITHER_NUMBER, rows, "all")


def test_any_is_not_held_while_no_condition_is() -> None:
    outcome = evaluate(EITHER_NUMBER, [row(2223), row(1110, sing_id="s2")], "any")

    assert outcome == Outcome(False, None, None, None, None)


def test_any_holds_beside_a_condition_nothing_can_ever_satisfy() -> None:
    """An alternative no score can meet — a song that is not there, a pattern that matches no
    title — is one route closed, not the achievement: the others still earn it."""
    no_such_song = condition(
        metric="number_of_scores", comparator=">=", value=1, songs={"ids": ["usdb:nowhere"]}
    )
    no_such_title = condition(
        metric="number_of_scores",
        comparator=">=",
        value=1,
        match={"clauses": [{"field": "title", "op": "regex", "value": "a^"}]},
    )
    rows = [row(2222)]

    outcome = evaluate([no_such_song, no_such_title, *EITHER_NUMBER], rows, "any")
    assert outcome.earned is True
    assert evaluate([no_such_song, no_such_title], rows, "any").earned is False


def test_an_achievement_that_asks_for_nothing_is_earned_by_nobody_either_way() -> None:
    assert evaluate([], [row(9000)], "any") == Outcome(False, None, None, None)


def test_any_session_condition_still_has_to_hold_inside_one_party() -> None:
    """One route is enough, but a route that asks for one evening still asks for one: three
    scores spread over two parties are not three scores in a party."""
    three_tonight = condition(scope="session", metric="number_of_scores", comparator=">=", value=3)
    never = condition(metric="any_score", comparator=">=", value=10_001)
    rows = [
        row(1000, sing_id="s1", session_id="party-a"),
        row(1000, sing_id="s2", session_id="party-a"),
        row(1000, sing_id="s3", session_id="party-b"),
    ]

    assert evaluate([three_tonight, never], rows, "any").earned is False


def test_any_session_conditions_each_take_a_party_of_their_own() -> None:
    """Under `all` two session-scoped conditions want one party that satisfies both. Under
    `any` there is nothing for two alternatives to agree on: each holds or not in a party of
    its own, and the badge names the earliest party one of them held in."""
    three_songs = condition(scope="session", metric="different_songs", comparator=">=", value=3)
    a_9000 = condition(scope="session", metric="any_score", comparator=">=", value=9000)
    rows = [
        row(5000, sing_id="s1", session_id="party-a", song_id="usdb:1"),
        row(5000, sing_id="s2", session_id="party-a", song_id="usdb:2"),
        row(5000, sing_id="s3", session_id="party-a", song_id="usdb:3"),
        row(9500, sing_id="s4", session_id="party-b", song_id="usdb:1"),
    ]

    assert evaluate([three_songs, a_9000], rows, "all").earned is False
    outcome = evaluate([a_9000, three_songs], rows, "any")
    assert outcome.earned is True
    # `a_9000` is listed first and held in party-b; `three_songs` held earlier, in party-a.
    assert outcome.session_id == "party-a"


def test_any_earned_through_a_global_condition_names_no_party() -> None:
    outcome = evaluate(
        [
            condition(scope="session", metric="number_of_scores", comparator=">=", value=5),
            condition(metric="any_score", comparator=">=", value=9000),
        ],
        [row(9100, session_id="party-a")],
        "any",
    )

    assert outcome.earned is True
    assert outcome.session_id is None


def test_any_progress_is_the_most_complete_condition() -> None:
    """The mirror of `all`'s weakest: one route is enough, so the bar shows the closest."""
    ten_scores = condition(metric="number_of_scores", comparator=">=", value=10)
    four_songs = condition(metric="different_songs", comparator=">=", value=4)
    rows = [
        row(1000, sing_id="s1", song_id="usdb:1"),
        row(1000, sing_id="s2", song_id="usdb:2"),
        row(1000, sing_id="s3", song_id="usdb:2"),
    ]

    weakest = evaluate([ten_scores, four_songs], rows, "all")
    closest = evaluate([ten_scores, four_songs], rows, "any")

    assert (weakest.progress_current, weakest.progress_target) == (3, 10)
    assert (closest.progress_current, closest.progress_target) == (2, 4)


def test_any_progress_tie_keeps_the_earlier_condition() -> None:
    first = condition(metric="number_of_scores", comparator=">=", value=4)
    second = condition(metric="different_songs", comparator=">=", value=2)
    rows = [row(1000, sing_id="s1"), row(1000, sing_id="s2")]

    outcome = evaluate([first, second], rows, "any")

    # 2 of 4 and 1 of 2 are both a half; the first one listed is the one remembered.
    assert (outcome.progress_current, outcome.progress_target) == (2, 4)


def test_any_session_progress_names_the_party_the_closest_condition_was_counted_in() -> None:
    """A session-scoped condition is counted in the player's newest party while it holds in
    none — `all`'s rule, condition by condition — and that party goes out with the number."""
    five_tonight = condition(scope="session", metric="number_of_scores", comparator=">=", value=5)
    ten_overall = condition(metric="number_of_scores", comparator=">=", value=10)
    rows = [
        row(1000, sing_id="s1", session_id="party-a"),
        row(1000, sing_id="s2", session_id="party-a"),
        row(1000, sing_id="s3", session_id="party-a"),
        row(1000, sing_id="s4", session_id="party-b"),
    ]

    outcome = evaluate([five_tonight, ten_overall], rows, "any")

    # 1 of 5 tonight against 4 of 10 overall: the global one is closer and names no party.
    assert (outcome.progress_current, outcome.progress_target) == (4, 10)
    assert outcome.progress_session_id is None

    two_tonight = condition(scope="session", metric="number_of_scores", comparator=">=", value=2)
    outcome = evaluate([ten_overall, two_tonight], rows, "any")
    # Held in party-a (three scores), so that is the party it is measured in, and it is full.
    assert outcome.earned is True
    assert (outcome.progress_current, outcome.progress_target) == (3, 2)
    assert outcome.progress_session_id == "party-a"

    ten_tonight = condition(scope="session", metric="number_of_scores", comparator=">=", value=10)
    nowhere = condition(metric="any_score", comparator=">=", value=10_001)
    outcome = evaluate([nowhere, ten_tonight], rows, "any")
    # Held nowhere: tonight's party, the newest, not the best one (party-a had three).
    assert (outcome.progress_current, outcome.progress_target) == (1, 10)
    assert outcome.progress_session_id == "party-b"


def test_an_earned_any_badge_shows_a_route_that_earned_it() -> None:
    """Once one condition holds the bar is about the routes that earned it — never a
    half-full bar of a route nobody took beside a badge that is already won — and when none
    of those has a target there is no bar at all."""
    exactly = condition(metric="any_score", comparator="=", value=2222)
    ten_scores = condition(metric="number_of_scores", comparator=">=", value=10)
    three_scores = condition(metric="number_of_scores", comparator=">=", value=3)
    rows = [row(2222), row(1000, sing_id="s2")]

    by_a_number = evaluate([ten_scores, exactly], rows, "any")
    assert by_a_number.earned is True
    assert (by_a_number.progress_current, by_a_number.progress_target) == (None, None)

    rows.append(row(1000, sing_id="s3"))
    by_a_count = evaluate([ten_scores, exactly, three_scores], rows, "any")
    assert (by_a_count.progress_current, by_a_count.progress_target) == (3, 3)


def test_a_stored_combine_that_is_neither_word_is_never_satisfied(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING):
        assert parse_combine("the-broken-one", "some") is None
    assert "the-broken-one" in caplog.text
    assert parse_combine("fine", "all") == "all"
    assert parse_combine("fine", "any") == "any"
    assert parse_combine("broken", None) is None


# ------------------------------------------------------------------------ the DB pass


async def add_song(session: AsyncSession, song_id: str, *, video: bool = False) -> None:
    session.add(
        Song(
            id=song_id,
            source="usdb",
            source_id=song_id.split(":")[1],
            title="Song",
            artist="Artist",
            fingerprint="artist|song",
            directory=f"/songs/{song_id}",
            txt_file=f"/songs/{song_id}/song.txt",
            video_file=f"/songs/{song_id}/video.mp4" if video else None,
        )
    )
    await session.commit()


async def add_score(
    session: AsyncSession,
    *,
    sing_id: str,
    song_id: str,
    session_id: str | None,
    player_id: str,
    score: int,
    at: datetime,
) -> Score:
    """One sing with one score on it — the shape `load_rows` reads."""
    session.add(Sing(id=sing_id, song_id=song_id, session_id=session_id, started_at=at))
    recorded = Score(
        sing_id=sing_id, player_id=player_id, player_name=player_id, score=score, recorded_at=at
    )
    session.add(recorded)
    await session.commit()
    return recorded


async def add_achievement(
    session: AsyncSession,
    achievement_id: str,
    definition: list[dict[str, Any]],
    *,
    enabled: bool = True,
    combine: str | None = None,
) -> None:
    """One hand-built achievement, on a catalogue holding nothing else.

    `combine` left out is the column's own default — what every row written before migration
    0038 holds.

    Migrations 0023, 0030 and 0031 seed the set Wingman ships, and a pass looks at every
    enabled one — so they are dropped first. What they mean is `test_achievements_triggers`'
    business; these tests are about the engine, and the assertions here name every row a
    pass wrote.
    """
    await session.execute(delete(Achievement).where(Achievement.built_in.is_(True)))
    achievement = Achievement(
        id=achievement_id,
        name=achievement_id,
        color="gold",
        enabled=enabled,
        definition=definition,
    )
    if combine is not None:
        achievement.combine = combine
    session.add(achievement)
    await session.commit()


async def player_rows(session: AsyncSession, player_id: str) -> list[PlayerAchievement]:
    rows = await session.scalars(
        select(PlayerAchievement)
        .where(PlayerAchievement.player_id == player_id)
        .order_by(PlayerAchievement.achievement_id)
    )
    return list(rows)


TWO_SCORES = [{"metric": "number_of_scores", "comparator": ">=", "value": 2}]


async def test_load_rows_carries_the_song_beside_the_score(session: AsyncSession) -> None:
    await add_song(session, "usdb:1", video=True)
    await add_score(
        session,
        sing_id="s1",
        song_id="usdb:1",
        session_id="party-a",
        player_id=PLAYER,
        score=9000,
        at=START,
    )
    # The second sing is on a song that never existed: a score outlives its song.
    await add_score(
        session,
        sing_id="s2",
        song_id=GONE_SONG_ID,
        session_id="party-a",
        player_id=PLAYER,
        score=1000,
        at=START + timedelta(minutes=5),
    )
    await add_score(
        session,
        sing_id="s3",
        song_id="usdb:1",
        session_id="party-a",
        player_id=OTHER_PLAYER,
        score=5000,
        at=START + timedelta(minutes=10),
    )

    # A sing recorded before sessions existed: it has no party, and it is still a score.
    await add_score(
        session,
        sing_id="s4",
        song_id="usdb:1",
        session_id=None,
        player_id=PLAYER,
        score=7000,
        at=START + timedelta(minutes=15),
    )

    rows = await service.load_rows(session, PLAYER)
    assert [one.score for one in rows] == [9000, 1000, 7000]
    assert rows[2].session_id is None
    assert rows[0].title == "Song"
    assert rows[0].has_video is True
    assert rows[0].session_id == "party-a"
    # Everything about the song that is gone is None, `has_video` included: it says nothing
    # about video rather than "no video".
    assert rows[1].song_known is False
    assert rows[1].has_video is None
    assert rows[1].song_id == GONE_SONG_ID


async def test_a_pass_writes_a_row_for_every_enabled_achievement(session: AsyncSession) -> None:
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_achievement(session, "ten-scores", [{**TWO_SCORES[0], "value": 10}])
    await add_achievement(session, "switched-off", TWO_SCORES, enabled=False)
    await add_song(session, "usdb:1")
    for index in range(2):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )

    assert await service.evaluate_player(session, PLAYER, now=START) == ["two-scores"]

    rows = await player_rows(session, PLAYER)
    assert [one.achievement_id for one in rows] == ["ten-scores", "two-scores"]
    unearned, earned = rows
    assert unearned.earned_at is None
    assert (unearned.progress_current, unearned.progress_target) == (2, 10)
    assert earned.earned_at is not None
    assert as_utc(earned.earned_at) == START
    # Global-only conditions belong to no party — neither the one that earned it nor one the
    # progress was counted in.
    assert earned.session_id is None
    assert (unearned.progress_session_id, earned.progress_session_id) == (None, None)


async def test_a_pass_writes_down_which_party_a_bar_was_counted_in(
    session: AsyncSession,
) -> None:
    """The column the API reads to answer "is that party still going". A session-scoped
    condition's bar names the newest party; a global one's names none."""
    await add_achievement(
        session, "five-tonight", [{**TWO_SCORES[0], "scope": "session", "value": 5}]
    )
    session.add(
        Achievement(
            id="five-ever",
            name="five-ever",
            color="gold",
            definition=[{**TWO_SCORES[0], "value": 5}],
        )
    )
    await session.commit()
    await add_song(session, "usdb:1")
    for index, party in enumerate(["party-a", "party-a", "party-b"]):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id=party,
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )

    assert await service.evaluate_player(session, PLAYER, now=START) == []

    # `player_rows` is ordered by id, so "five-ever" comes first.
    ever, tonight = await player_rows(session, PLAYER)
    # One score in `party-b`, the newest — not the two `party-a` reached.
    assert (tonight.progress_current, tonight.progress_target) == (1, 5)
    assert tonight.progress_session_id == "party-b"
    assert (ever.progress_current, ever.progress_session_id) == (3, None)


async def test_a_second_pass_leaves_a_badge_that_still_holds_alone(session: AsyncSession) -> None:
    """Held without interruption is not earned again: the stamp stays and the pass reports
    nothing new, or every finished song would re-announce every badge somebody has."""
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_song(session, "usdb:1")
    for index in range(2):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )
    await service.evaluate_player(session, PLAYER, now=START)

    later = START + timedelta(days=1)
    assert await service.evaluate_player(session, PLAYER, now=later) == []
    (earned,) = await player_rows(session, PLAYER)
    assert earned.earned_at is not None
    assert as_utc(earned.earned_at) == START


async def test_losing_the_score_takes_the_badge_back(session: AsyncSession) -> None:
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_song(session, "usdb:1")
    scores = [
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )
        for index in range(2)
    ]
    await service.evaluate_player(session, PLAYER, now=START)

    await session.delete(scores[1])
    await session.commit()
    assert await service.evaluate_player(session, PLAYER, now=START) == []
    (row_after,) = await player_rows(session, PLAYER)
    assert row_after.earned_at is None
    assert (row_after.progress_current, row_after.progress_target) == (1, 2)

    # The last score gone, the player holds no rows at all.
    await session.delete(scores[0])
    await session.commit()
    await service.evaluate_player(session, PLAYER, now=START)
    assert await player_rows(session, PLAYER) == []


async def test_earning_it_again_stamps_a_fresh_date_and_is_reported_anew(
    session: AsyncSession,
) -> None:
    """There is deliberately no memory of the first time: the moment an achievement was
    earned is not derivable from the scores, so a revoked date does not come back."""
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_song(session, "usdb:1")
    scores = [
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )
        for index in range(2)
    ]
    await service.evaluate_player(session, PLAYER, now=START)
    await session.delete(scores[1])
    await session.commit()
    await service.evaluate_player(session, PLAYER, now=START + timedelta(hours=1))

    later = START + timedelta(days=1)
    await add_score(
        session,
        sing_id="s2",
        song_id="usdb:1",
        session_id="party-a",
        player_id=PLAYER,
        score=9000,
        at=later,
    )
    assert await service.evaluate_player(session, PLAYER, now=later) == ["two-scores"]
    (earned,) = await player_rows(session, PLAYER)
    assert earned.earned_at is not None
    assert as_utc(earned.earned_at) == later


async def test_a_disabled_achievement_drops_the_rows_it_had(session: AsyncSession) -> None:
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_song(session, "usdb:1")
    for index in range(2):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )
    await service.evaluate_player(session, PLAYER, now=START)
    assert len(await player_rows(session, PLAYER)) == 1

    achievement = await session.get(Achievement, "two-scores")
    assert achievement is not None
    achievement.enabled = False
    await session.commit()

    await service.evaluate_player(session, PLAYER, now=START)
    assert await player_rows(session, PLAYER) == []


async def test_an_unreadable_definition_earns_nobody_and_breaks_no_other_row(
    session: AsyncSession,
) -> None:
    await add_achievement(session, "broken", [{"metric": "nonsense"}])
    await add_achievement(session, "two-scores", TWO_SCORES)
    await add_song(session, "usdb:1")
    for index in range(2):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id="party-a",
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )

    assert await service.evaluate_player(session, PLAYER, now=START) == ["two-scores"]
    broken, _ = await player_rows(session, PLAYER)
    assert broken.achievement_id == "broken"
    assert broken.earned_at is None
    assert (broken.progress_current, broken.progress_target) == (None, None)


EITHER_NUMBER_STORED = [
    {"metric": "any_score", "comparator": "=", "value": 1111},
    {"metric": "any_score", "comparator": "=", "value": 2222},
]


@pytest.mark.parametrize(
    ("combine", "earned"),
    [
        # The column's own default: what a row written before migration 0038 holds, and it
        # means what the list always meant.
        (None, []),
        ("all", []),
        ("any", ["either-number"]),
        # Written straight into the database, past every door that validates it.
        ("some", []),
    ],
)
async def test_a_pass_reads_how_the_stored_conditions_combine(
    session: AsyncSession, combine: str | None, earned: list[str]
) -> None:
    await add_achievement(session, "either-number", EITHER_NUMBER_STORED, combine=combine)
    await add_song(session, "usdb:1")
    await add_score(
        session,
        sing_id="s1",
        song_id="usdb:1",
        session_id="party-a",
        player_id=PLAYER,
        score=2222,
        at=START,
    )

    assert await service.evaluate_player(session, PLAYER, now=START) == earned
    (stored,) = await player_rows(session, PLAYER)
    assert (stored.earned_at is not None) == bool(earned)


async def test_evaluate_all_covers_every_player_that_has_a_score(session: AsyncSession) -> None:
    await add_achievement(session, "one-score", [{**TWO_SCORES[0], "value": 1}])
    await add_song(session, "usdb:1")
    await add_score(
        session,
        sing_id="s1",
        song_id="usdb:1",
        session_id="party-a",
        player_id=PLAYER,
        score=9000,
        at=START,
    )
    await add_score(
        session,
        sing_id="s2",
        song_id="usdb:1",
        session_id="party-a",
        player_id=OTHER_PLAYER,
        score=1000,
        at=START + timedelta(minutes=1),
    )
    # A score USDX recorded under a name matching no slot belongs to nobody and earns nothing.
    session.add(Sing(id="s3", song_id="usdb:1", session_id="party-a", started_at=START))
    session.add(
        Score(sing_id="s3", player_id=None, player_name="walk-in", score=8000, recorded_at=START)
    )
    await session.commit()

    earned = await service.evaluate_all(session, now=START)
    assert earned == {PLAYER: ["one-score"], OTHER_PLAYER: ["one-score"]}


async def test_a_session_scoped_badge_records_the_party_it_was_earned_in(
    session: AsyncSession,
) -> None:
    await add_achievement(
        session,
        "two-tonight",
        [{"scope": "session", "metric": "number_of_scores", "comparator": ">=", "value": 2}],
    )
    await add_song(session, "usdb:1")
    for index, party in enumerate(["party-a", "party-b", "party-b"]):
        await add_score(
            session,
            sing_id=f"s{index}",
            song_id="usdb:1",
            session_id=party,
            player_id=PLAYER,
            score=9000,
            at=START + timedelta(minutes=index),
        )

    await service.evaluate_player(session, PLAYER, now=START)
    (earned,) = await player_rows(session, PLAYER)
    assert earned.earned_at is not None
    assert earned.session_id == "party-b"


# --------------------------------------------------------------- songs that are only away


ABBA = "usdb:1"
QUEEN = "usdb:2"


def by_abba(**fields: Any) -> dict[str, Any]:
    return {
        "metric": "number_of_scores",
        "comparator": ">=",
        "value": 1,
        "match": {"clauses": [{"field": "artist", "op": "equals", "value": "ABBA"}]},
    } | fields


async def add_song_by(session: AsyncSession, song_id: str, artist: str, **fields: Any) -> None:
    await add_song(session, song_id, video=True)
    song = await session.get(Song, song_id)
    assert song is not None
    for name, value in ({"artist": artist} | fields).items():
        setattr(song, name, value)
    await session.commit()


async def go_away(session: AsyncSession, song_id: str) -> None:
    """As a scan that no longer finds the song leaves it."""
    song = await session.get(Song, song_id)
    assert song is not None
    await remember(session, [song])
    await session.delete(song)
    await session.commit()


async def scored(session: AsyncSession, number: int, song_id: str, score: int = 9000) -> Score:
    return await add_score(
        session,
        sing_id=f"s{number}",
        song_id=song_id,
        session_id="party-a",
        player_id=PLAYER,
        score=score,
        at=START + timedelta(minutes=number),
    )


async def test_a_song_that_is_away_is_read_as_if_it_were_listed(session: AsyncSession) -> None:
    await add_song_by(
        session,
        ABBA,
        "ABBA",
        genre="Pop",
        language="English",
        edition="Party",
        year=1975,
        is_duet=True,
    )
    await add_song(session, QUEEN)
    await scored(session, 1, ABBA)
    await scored(session, 2, QUEEN)
    whole = await service.load_rows(session, PLAYER)
    assert whole[0].artist == "ABBA" and whole[0].year == 1975

    await go_away(session, ABBA)
    await go_away(session, QUEEN)

    assert await service.load_rows(session, PLAYER) == whole


async def test_a_correction_costs_a_badge_whatever_else_is_away(session: AsyncSession) -> None:
    """The ABBA score was the mistake; a Queen song of the same singer is away for good."""
    await add_achievement(session, "abba", [by_abba()])
    await add_song_by(session, ABBA, "ABBA")
    await add_song_by(session, QUEEN, "Queen")
    wrong = await scored(session, 1, ABBA)
    await scored(session, 2, QUEEN)
    assert await service.evaluate_player(session, PLAYER) == ["abba"]
    await go_away(session, QUEEN)

    await stats.delete_score(session, wrong)

    (badge,) = await player_rows(session, PLAYER)
    assert badge.earned_at is None


async def test_a_condition_that_fails_beside_an_away_song_costs_the_badge(
    session: AsyncSession,
) -> None:
    await add_achievement(
        session, "both", [by_abba(), {"metric": "any_score", "comparator": ">=", "value": 9500}]
    )
    await add_song_by(session, ABBA, "ABBA")
    await scored(session, 1, ABBA, 5000)
    wrong = await scored(session, 2, ABBA, 9600)
    assert await service.evaluate_player(session, PLAYER) == ["both"]
    await go_away(session, ABBA)

    await stats.delete_score(session, wrong)

    (badge,) = await player_rows(session, PLAYER)
    assert badge.earned_at is None


async def test_a_raised_number_costs_the_badge_while_a_song_is_away(session: AsyncSession) -> None:
    await add_achievement(session, "abba", [by_abba()])
    await add_song_by(session, ABBA, "ABBA")
    await add_song_by(session, QUEEN, "Queen")
    await scored(session, 1, ABBA)
    await scored(session, 2, QUEEN)
    await service.evaluate_player(session, PLAYER)
    await go_away(session, QUEEN)
    achievement = await session.get(Achievement, "abba")
    assert achievement is not None
    achievement.definition = [by_abba(value=50)]
    await session.commit()

    await service.evaluate_player(session, PLAYER)

    (badge,) = await player_rows(session, PLAYER)
    assert (badge.earned_at, badge.progress_current, badge.progress_target) == (None, 1, 50)


async def test_an_average_is_not_earned_by_its_bad_score_going_away(session: AsyncSession) -> None:
    await add_achievement(session, "average", [by_abba(metric="average_score", value=8000)])
    await add_song_by(session, ABBA, "ABBA")
    await add_song_by(session, QUEEN, "ABBA")
    await scored(session, 1, ABBA, 9000)
    await scored(session, 2, QUEEN, 3000)
    assert await service.evaluate_player(session, PLAYER) == []

    for _ in range(2):
        await go_away(session, QUEEN)
        assert await service.evaluate_player(session, PLAYER) == []
        away = await session.get(RemovedSong, QUEEN)
        assert away is not None
        await session.delete(away)
        await add_song_by(session, QUEEN, "ABBA")
        assert await service.evaluate_player(session, PLAYER) == []
