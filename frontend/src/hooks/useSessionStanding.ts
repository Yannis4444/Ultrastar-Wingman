import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { PlayerRead, ScoreWithContext } from "../api";
import {
  listPlayersOptions,
  listPlayersQueryKey,
  listSessionScoresOptions,
  listSessionScoresQueryKey,
  listSessionsOptions,
  listSessionsQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import {
  sessionLeaderboard,
  type LeaderboardEntry,
  type LeaderboardOrder,
} from "../stats";
import { useWingmanEvent } from "./useWingmanEvents";

/**
 * How often the party list is asked again without an event to ask for. A party
 * ends by nobody singing, which no event says, and the TV stays on overnight:
 * without this, last night's standing would greet the next party's guests.
 */
const PARTY_CHECK_MS = 5 * 60 * 1000;

/** One empty list, so a memo over the scores holds while there are none. */
const NO_SCORES: ScoreWithContext[] = [];

export interface SessionStanding {
  /** Every score of the running party, newest first; none without a party. */
  scores: ScoreWithContext[];
  /** The running party's singers, strongest first in the asked-for order. */
  entries: LeaderboardEntry[];
  /** Performances of the session that USDX scored — not the same as singers. */
  sings: number;
  /** Registered players by id, for the avatars the rows and bars draw. */
  players: Map<string, PlayerRead>;
}

/**
 * Where the running party stands: what was scored, who has sung, how well, and
 * the players the avatars come from. Everything is empty once the party is over
 * (`current`, the backend's own rule), however recent the last one was.
 *
 * It exists so the host screen fetches this once. The leaderboard lives in the
 * rail and the score bars on the stage, and both need the same three lists —
 * two components each asking for them would double the invalidation work every
 * time USDX scores a song.
 */
export function useSessionStanding(order: LeaderboardOrder): SessionStanding {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const canView = auth.loaded && auth.can("stats.view");

  const sessions = useQuery({
    ...listSessionsOptions(),
    enabled: canView,
    refetchInterval: PARTY_CHECK_MS,
  });
  // The party the backend would attach the next song to, in the backend's own
  // words, or none: the newest party on record may be last week's. The one
  // being sung is always in the list, hidden from the Scores page or not.
  const session =
    sessions.data?.sessions.find((party) => party.current) ?? null;

  const sessionScores = useQuery({
    ...listSessionScoresOptions({ path: { session_id: session?.id ?? "" } }),
    enabled: canView && session !== null,
  });

  // Only for the avatars: a singer without a player record — a guest, or a
  // deleted player — still gets the initial `PlayerAvatar` draws for them.
  const playerList = useQuery({
    ...listPlayersOptions(),
    enabled: auth.loaded && auth.can("players.view"),
  });

  const refresh = () => {
    // A finished song changes both which party is running and what it holds; a
    // stale standing next to fresh score bars is worse than none.
    void queryClient.invalidateQueries({ queryKey: listSessionsQueryKey() });
    if (session !== null) {
      void queryClient.invalidateQueries({
        queryKey: listSessionScoresQueryKey({
          path: { session_id: session.id },
        }),
      });
    }
  };

  useWingmanEvent("scores.recorded", refresh);
  // A moderator put a score on another singer, or took one off the record: the
  // ranking on the TV is exactly what that correction was made for.
  useWingmanEvent("scores.changed", refresh);

  // The host screen stays open all evening and nothing remounts it, so the
  // roster fetched when the TV was turned on would otherwise be the one it
  // draws from at midnight: somebody who joined, or set a picture, after that
  // stayed an initial in the standing and the results while the selection and
  // the badges — which carry their own player — showed the picture.
  // `server.ready` because a socket that came back (a restarted Wingman) has
  // missed whatever went past while it was away.
  const refreshPlayers = () =>
    void queryClient.invalidateQueries({ queryKey: listPlayersQueryKey() });
  useWingmanEvent("players.changed", refreshPlayers);
  useWingmanEvent("server.ready", refreshPlayers);

  const scores = sessionScores.data?.scores ?? NO_SCORES;
  const roster = playerList.data?.players;
  return useMemo(() => {
    return {
      scores,
      entries: sessionLeaderboard(scores, order),
      sings: new Set(scores.map((score) => score.sing_id)).size,
      players: new Map((roster ?? []).map((player) => [player.id, player])),
    };
  }, [scores, roster, order]);
}
