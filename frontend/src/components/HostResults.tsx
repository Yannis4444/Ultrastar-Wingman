import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { PlayerRead, ScoreWithContext } from "../api";
import {
  getCurrentSingOptions,
  listSongScoresOptions,
  listSongScoresQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useWingmanEvent } from "../hooks/useWingmanEvents";
import LastSong from "./LastSong";
import "./HostResults.css";

interface HostResultsProps {
  /**
   * The running party's scores, newest first, from the page's
   * `useSessionStanding()`. None once the party is over: last week's last song
   * is not a result to greet a new party with.
   */
  scores: ScoreWithContext[];
  /** For the avatars, from the page's `useSessionStanding()`. */
  players: Map<string, PlayerRead>;
  /** What the host stage shows instead while there is nothing to score. */
  fallback?: ReactNode;
  /**
   * True while something else owns the stage — the achievements a finished song
   * just earned, which play before the results and hand the stage back when
   * they are done. The block waits rather than draws, and the `fallback` is
   * what stands in its place; everything it listens for carries on, so the run
   * it is holding back is the right one by the time it is let go.
   */
  suppressed?: boolean;
}

/**
 * The host stage between songs: the song that just finished, what it has scored
 * over its whole life, and a bar per singer of this run.
 *
 * Read off the running party's scores, so a reload right after a song still
 * shows it, and out of the way once the next song starts. The party's standing
 * is not here — it lives in the rail, where it stays up while a song is playing.
 */
export default function HostResults({
  scores: played,
  players,
  fallback = null,
  suppressed = false,
}: HostResultsProps) {
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState(false);

  // Shares CurrentlyPlaying's cache entry: a page reloaded mid-song must not
  // show the previous song's scores next to the running one.
  const current = useQuery(getCurrentSingOptions());

  // The list is newest first and one sing's scores share a `sing_id`, so the
  // first row's sing is the one that just finished.
  const singId = played[0]?.sing_id;
  const scores = played
    .filter((score) => score.sing_id === singId)
    .sort((a, b) => b.score - a.score);
  // Null both when there is no sing and when its song has left the library.
  const song = scores[0]?.song ?? null;

  const history = useQuery({
    ...listSongScoresOptions({ path: { song_id: song?.id ?? "" } }),
    enabled: song !== null,
  });

  // The party's scores refresh themselves (`useSessionStanding`); the song's
  // history is this block's.
  const refreshHistory = () => {
    if (song === null) return;
    void queryClient.invalidateQueries({
      queryKey: listSongScoresQueryKey({ path: { song_id: song.id } }),
    });
  };
  useWingmanEvent("scores.recorded", () => {
    setDismissed(false);
    refreshHistory();
  });
  // A moderator's correction reaches the bars through the party's scores, and
  // the record they are measured against has to move with them.
  useWingmanEvent("scores.changed", refreshHistory);
  useWingmanEvent("karaoke.started", () => setDismissed(true));

  // A live sing owns the stage — never results (or the fallback) next to it.
  if (current.isPending || current.data?.sing) return null;

  // `dismissed`: a song was started, so the newest score on record belongs to
  // the run before it. It stays out until USDX scores again.
  // `suppressed`: the scores are the right ones, but the stage is not this
  // block's for the moment — the badges the song earned are on it.
  const showLastSong = !dismissed && !suppressed && scores.length > 0;

  // The wrapper is unconditional: the song history lands a moment after the
  // scores, and a tree that changed shape for it would remount the bars —
  // restarting their 2s reveal in front of the room.
  return (
    <div className="host-results">
      {showLastSong ? (
        <LastSong
          song={song}
          scores={scores}
          history={history.data?.scores ?? []}
          players={players}
        />
      ) : (
        fallback
      )}
    </div>
  );
}
