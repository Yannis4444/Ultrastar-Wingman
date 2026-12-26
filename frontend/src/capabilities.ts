/**
 * The words of every capability, in one place: `may` is the short phrase that
 * fits after "may" and "may not" (a refusal, a checkbox's name), `description`
 * the sentence the group editor draws under the verb, in the words the user
 * handbook uses. Side by side, so the two cannot drift apart. A capability with
 * no entry here (one the backend grew after this file) still works everywhere,
 * only without its words; `capabilities.test.ts` holds this list to the one
 * the documentation prints.
 */
export const CAPABILITY_WORDS: Record<
  string,
  { may: string; description: string } | undefined
> = {
  "achievements.manage": {
    may: "manage achievements",
    description:
      "Create achievements, edit what they ask for, and switch them off and on. That includes the ones Wingman ships. Everybody sees the badges.",
  },
  "songs.view": {
    may: "see the songs",
    description: "See the song list and open a song.",
  },
  "songs.rescan": {
    may: "rescan the song folders",
    description: "Read the song folders again to pick up new files.",
  },
  "songs.edit": {
    may: "edit song details",
    description:
      "Fix a song's title, artist, language, genre, year or edition. It is written into the song's own file, so Ultrastar Deluxe shows it too.",
  },
  "songs.delete": {
    may: "delete songs",
    description:
      "Delete a song for good, its folder on the disk included. Nothing can undo it.",
  },
  "karaoke.sing": {
    may: "start songs",
    description: "Start a song on the Ultrastar Deluxe machine.",
  },
  "karaoke.stop": {
    may: "stop the running song",
    description: "Stop the song that is running now.",
  },
  "music.view": {
    may: "see what the background music plays",
    description: "See what the background music is playing.",
  },
  "music.control": {
    may: "control the background music",
    description: "Pause and skip the background music, and set its volume.",
  },
  "music.manage": {
    may: "set up the background music",
    description: "Switch the background music on and choose what it plays.",
  },
  "players.view": {
    may: "see the players",
    description: "See the players, and pick who is singing.",
  },
  "players.avatar": {
    may: "change other people's pictures",
    description: "Change anybody's picture. Your own never needs a right.",
  },
  "players.manage": {
    may: "manage players",
    description: "Add players, hide them for the evening, and delete them.",
  },
  "wishlist.view": {
    may: "see the wishlist",
    description: "See what everybody wished for.",
  },
  "wishlist.add": {
    may: "wish for songs",
    description: "Put a song on the wishlist, and take it off again.",
  },
  "wishlist.manage": {
    may: "take songs off the wishlist for everybody",
    description: "Take a song off the wishlist for everybody.",
  },
  "playlists.view": {
    may: "see shared playlists",
    description: "See shared playlists and the songs in them.",
  },
  "playlists.manage": {
    may: "create or edit playlists",
    description: "Create and edit own playlists.",
  },
  "playlists.moderate": {
    may: "change other people's playlists",
    description:
      "Change and delete somebody else's playlists: the global ones, and the ones shared with you. Needs manage too.",
  },
  "tags.manage": {
    may: "manage tags",
    description:
      "Create tags, say who each one is for, and delete them. Putting a tag on a song is granted per tag.",
  },
  "comments.write": {
    may: "write comments",
    description:
      "Say something under a song. Needs an account, because a comment carries your name.",
  },
  "comments.moderate": {
    may: "delete other people's comments",
    description:
      "Delete anybody's comment. Taking your own back never needs a right.",
  },
  "devices.manage": {
    may: "manage player selectors",
    description:
      "Set up a player selector, map its readers and buttons, and say which card belongs to whom. Singing with one needs nothing extra.",
  },
  "downloads.view": {
    may: "see the downloads",
    description: "See the download queue.",
  },
  "downloads.manage": {
    may: "manage downloads",
    description: "Start downloads, retry them, and clear them.",
  },
  "usdb.search": {
    may: "search USDB",
    description: "Search usdb.animux.de for new songs.",
  },
  "stats.view": {
    may: "see the scores",
    description: "See the scoreboard of the party that is running.",
  },
  "stats.history": {
    may: "see past parties",
    description: "See the parties before tonight, and anybody's whole record.",
  },
  "stats.manage": {
    may: "rename parties",
    description: "Rename a party in the statistics.",
  },
  "stats.moderate": {
    may: "correct scores",
    description:
      "Put a recorded score on another singer, or delete it. The score itself and the song stay as Ultrastar Deluxe reported them.",
  },
  "stats.hide": {
    may: "hide parties",
    description:
      "Take a party off the list on the Scores tab, or put it back. It keeps every score it has.",
  },
  "settings.view": {
    may: "see the settings",
    description: "See Wingman's settings.",
  },
  "settings.manage": {
    may: "change settings",
    description: "Change every setting, the USDB login included.",
  },
  "users.view": {
    may: "see the accounts",
    description: "See who has an account and which groups they are in.",
  },
  "users.manage": {
    may: "manage accounts",
    description:
      "Put accounts in groups and take them out, and delete accounts. Admin stays an administrator's.",
  },
  "permissions.manage": {
    may: "manage groups",
    description:
      "Make groups, rename them, say what each one may do, and delete them.",
  },
  "backup.manage": {
    may: "make or restore backups",
    description:
      "Download everything Wingman knows, passwords included, and replace all of it with a backup, accounts and groups included.",
  },
};
