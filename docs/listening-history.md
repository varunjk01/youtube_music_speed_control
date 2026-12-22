# Listening history

When recording is turned on, the extension records each song played on YouTube
Music and exports the records from the popup as JSON Lines or CSV. Recording is
off by default. Ads aren't recorded. The data stays in the browser until it's
downloaded, and nothing is changed in the YouTube Music account.

## The record

One record per play. A play starts when a song starts and ends when the next
song starts, the tab closes, or the song is skipped by the blocklist. A song
that was loaded but never played isn't recorded. Seconds are rounded to one
decimal.

| Field | Meaning |
|---|---|
| `v` | Schema version (`1`) |
| `videoId` | YouTube video ID |
| `title`, `artist`, `album` | As shown in the player bar (`artist` is the main artist; full byline kept in `byline`) |
| `durationSec` | Length of the song |
| `startedAt`, `endedAt` | ISO timestamps (local offset included, so time of day is recoverable). `endedAt` is when the song last played, so a pause just before the end of a play isn't included |
| `listenedSec` | Seconds of the song actually played, excluding seeked-over parts |
| `wallSec` | Real time from `startedAt` to `endedAt` (differs from `listenedSec` at other speeds and when paused) |
| `endPositionSec` | Where in the song playback was when the play ended |
| `endReason` | `ended` (stopped within 5 seconds of the end), `changed` (another song started before that), `blocklist` (skipped by the blocklist within 10 seconds), `closed` (tab closed or reloaded) |
| `pauses` | Pauses of a second or more that were followed by more playback. Shorter ones are ignored, because YouTube Music pauses itself briefly when seeking |
| `seeks` | Jumps within the song, including back to its start |
| `speed` | Playback speed at the end of the play |
| `liked` | `like`, `dislike` or `none`, last read from the player bar while the song played. Empty if it couldn't be read |
| `source` | The `list=` ID from the URL when there is one (playlist, album, radio mix), or from the player if the URL has none, else empty |

Repeats need no field: they show up as back-to-back records with the same
`videoId`.

## How it works

- **Recording** lives in the content script, hooked into the existing song
  change detection (`commitSongChange`) and ad detection (`isAdActive`).
  Listening time is counted from the video's `timeupdate` events while not in
  an ad, ignoring jumps caused by seeks.
- **Video ID**: read from the page's player (`getVideoData()`) through a small
  script that runs in the page itself (`"world": "MAIN"` in the manifest),
  since the content script can't call the page's functions. Falls back to the
  `v=` in the URL.
- **Not losing plays**: the play in progress is saved every ~15 seconds. If
  the tab closes mid-song, the next time YouTube Music loads that saved play is
  finished off as `closed` and added to history. Each play has an internal ID
  (left out of exports), so one that's saved twice replaces itself.
- **Storage**: one key per month (`history:2026-12`), appended to, so a write
  never rewrites the whole history. Adds the `unlimitedStorage` permission.
- **Repeats**: when playback jumps back to the start, the recorder waits 5
  seconds for a new title. If there's none and the song had reached its end, it's
  a new play of the same song; otherwise it's a seek.
- **Popup**: the **History** tab shows the number of plays, the date range and
  the song in progress (not part of downloads until it's finished). It has
  **Download JSON Lines**, **Download CSV**, a **Record listening** switch (off
  by default) and **Delete history** (click twice to confirm). Downloads are
  generated in the popup, so no `downloads` permission is needed.
- **Stats**: worked out in the popup (`popup/stats.js`) each time the tab is
  shown, from the same records. Time listened is `listenedSec` divided by
  `speed`, and a skip is a play that ended as `changed` before half of
  `durationSec` was heard.

## Known limits

- Stats use the speed at the end of each play, so they're off for songs whose
  speed was changed partway through.
- `album` and `liked` are left empty if they can't be read from the player bar.
- A song replaced within about a second of starting may be missed, most likely
  in a background tab.
- Seeking from the last 5 seconds of a song back to its start counts as a repeat.
