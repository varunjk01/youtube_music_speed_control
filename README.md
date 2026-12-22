# Speed Controller for YouTube Music

A Chrome extension for [YouTube Music](https://music.youtube.com) that lets you change the playback speed and remembers it for each song. It also skips songs you don't want to hear, and can record a listening history for you to export. Built with Manifest V3.

This extension isn't made by, affiliated with or endorsed by YouTube or Google. YouTube Music is a trademark of Google LLC.

---

## Features

### Playback speed
- **Player bar button**: a `1.00×` button next to the volume slider opens a speed menu without leaving the page.
- **Slider and presets**: set any speed from `0.25×` to `4.00×` in steps of `0.05×`, or pick a preset (`0.5×` to `3×`).
- **Keyboard**: `Alt+↑` and `Alt+↓` change the speed by `0.05×`, and `Alt+0` goes back to `1×`. They work while the YouTube Music tab is focused and you're not typing in a text box.
- **Pitch**: songs keep their original pitch at any speed. Turn off **Keep original pitch** in the popup to make faster songs higher and slower ones deeper.
- **Popup**: the same controls, plus the song that's playing and a one-click reset to `1×`.

### Remembering speed
Choose one of three modes under **Remember speed** in the popup:
- **Per song** *(default)*: each song plays at the speed you last set for it. Songs without a saved speed use their playlist's or artist's speed (see below), or play at `1×`.
- **All songs**: every song plays at the same speed. Switching to this mode keeps the speed that's playing.
- **Off**: the speed carries over from song to song but isn't saved.

The **Saved** tab lists every saved speed. Click one to change it, without having to play the song. You can remove one or clear them all, and search the list once it has 10 entries. Setting a song back to `1×` removes it from the list, unless its artist or playlist has a speed that would apply instead.

### Artist and playlist speeds
- Set a speed, then press the artist's or playlist's name next to **Use 1.50× for** in the popup. Press it again to undo that.
- A song's own speed always comes first, then its playlist's, then its artist's.
- Albums count as playlists. Radios don't, since they're different every time.
- They apply when **Remember speed** is set to **Per song**.

Songs are matched by title and main artist (`Title - Artist`). Extra byline text such as `• Album • Year` is ignored, so a saved speed is found again on every visit.

### Skipping songs and artists
- Add words in the **Skipping** tab of the popup, such as an artist's name or "live".
- Only whole words count: "live" skips "Song (Live)" but not "Alive" or "Oliver".
- A song whose title or artist contains one of them is skipped when it starts, including the song that's playing when you add the word.

### Listening history
- Off by default. Turn on **Record listening** in the **History** tab of the popup to start.
- Records each song you play: how much of it you heard, how it ended, pauses, seeks, speed and whether you liked it. Ads aren't recorded.
- The **History** tab downloads it all as JSON Lines or CSV, or deletes it.
- The song that's playing is shown as in progress. It's added, and included in downloads, when the next one starts. If you close the tab partway through a song, it's added the next time you open YouTube Music.
- **Stats** under it show the time you listened, about how much playing faster saved you, and your most played songs, artists and most skipped songs, for the last 30 days or all time. A skip is a song you left before halfway. Time saved is an estimate, because a play only records the speed it ended at.
- What each field means is described in the [docs/listening-history.md](docs/listening-history.md#the-record).

### Backup
- **Export** in the **Saved** tab puts your saved speeds, skip words and settings in one file. The listening history isn't part of it.
- **Import** adds a backup to what you have. If a song is in both, the backup's speed is used. It opens in a tab, because the popup can close when you choose a file.

---

## Project Structure

```
youtube_music_speed_control/
├── manifest.json               # Manifest V3 extension config
├── LICENSE                     # MIT license
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── shared/
│   └── speeds.js               # Which saved speed a song plays at
├── content/
│   ├── history.js              # Listening history recorder
│   ├── page.js                 # Reads the video ID from YouTube Music's player
│   ├── content.js              # Core logic: speed control, song skipping
│   └── content.css             # Injected styles for inline UI elements
├── docs/                       # How the listening history works
├── store/                      # Chrome Web Store listing, privacy policy, screenshots
├── tests/                      # Browser tests, see Development
└── popup/
    ├── popup.html              # Extension popup markup
    ├── backup.js               # Backup file format
    ├── stats.js                # Stats from the listening history
    ├── popup.js                # Popup logic: settings, polling, speed dispatch, history export
    └── popup.css               # Popup styles
```

---

## Installation (Chrome / Edge / Brave / Opera)

1. **Clone the repository:**
   ```bash
   git clone git@github.com:varunjk01/youtube_music_speed_control.git
   ```

2. **Open the extensions page in your browser:**
   | Browser | URL |
   |---------|-----|
   | Chrome  | `chrome://extensions/` |
   | Brave   | `brave://extensions/` |
   | Edge    | `edge://extensions/` |
   | Opera   | `opera://extensions/` |

3. **Enable Developer Mode** — toggle the switch in the top-right corner.

4. **Click "Load unpacked"** — select the cloned folder.

5. Open [music.youtube.com](https://music.youtube.com) and enjoy the controls!

---

## How It Works

The extension has these parts:

| Layer | File | Responsibility |
|-------|------|----------------|
| **Content Script** | `content/content.js` | Watches the player bar and player state for changes (plus a light check every 2s in case YouTube Music replaces them), injects UI into the player bar, applies `video.playbackRate`, reads/writes `chrome.storage.local` |
| **History recorder** | `content/history.js` | Told by `content.js` about song changes and playback; works out each play and stores it in `chrome.storage.local`, one key per month |
| **Page script** | `content/page.js` | Runs in YouTube Music's own page to read the video ID from its player, which a content script can't reach |
| **Popup** | `popup/popup.js` | Sends `chrome.tabs.sendMessage` to the content script to get status and dispatch speed changes; manages settings UI; builds the history downloads |

**Per-song memory flow:**
1. Song changes → content script builds a normalized `songKey` (`Title - Artist`)
2. Reads `chrome.storage.local` for a saved speed under that key, then for its playlist, then for its artist
3. Applies the first one found (or `1.00x` if there's none)
4. When you change speed → saved immediately back to storage under the song's key (or removed, if it's `1.00x` and the song plays at that anyway)

---

## Development

The extension has no build step and no runtime dependencies. The tests load it in Chromium against a stand-in for YouTube Music, so they need no account:

```bash
npm install
npm test
```

They look for Chromium in the usual places. Set `CHROME_PATH` if yours is somewhere else. Google Chrome won't work, because it no longer loads extensions from the command line.

To build the ZIP for the Chrome Web Store from the last commit, run `npm run package`. The store listing text, privacy policy and screenshots are in `store/`.

---

## Changelog

### v1.4.0 — Artist speeds, shortcuts and stats
- **Changed**: The extension is now called Speed Controller for YouTube Music.
- **Removed**: The playlist search bar.
- **Removed**: Skipping ads. Ads play normally, and still aren't treated as songs.
- **Changed**: Needs Chrome 112 or newer.
- **Added**: Stats from the listening history, in the **History** tab.
- **Added**: Speeds for a whole artist, playlist or album, used by songs without a speed of their own.
- **Added**: Change a saved speed right in the **Saved** tab, and search the list.
- **Added**: Export and import of saved speeds, skip words and settings, in the **Saved** tab.
- **Fixed**: With YouTube Music open in several tabs, changing a setting only reached the active one.
- **Changed**: Skip words match whole words only. Adding "live" used to skip "Alive" and "Oliver" too. If you relied on part of a word, add the full word instead.
- **Added**: A **Keep original pitch** switch. It's on by default, which is how songs already played.
- **Added**: Keyboard shortcuts for the speed: `Alt+↑`, `Alt+↓` and `Alt+0`.
- **Added**: Listening history, with a **History** tab to download it as JSON Lines or CSV. Off by default.
- **Changed**: Songs set to `1×` are no longer saved, since that's the speed they play at anyway. Ones saved earlier are removed.

### v1.3.1 — Cleaner interface
- **Changed**: Redesigned the popup. It uses the system font, so no font is bundled any more.
- **Changed**: The two "remember speed" switches are now one choice of **Per song**, **All songs** or **Off**. They could never both be on anyway.
- **Changed**: The speed button, speed menu and playlist search on YouTube Music now use YouTube Music's own colors instead of pink highlights.
- **Changed**: The Enhancements tab is now called Skipping.
- **Added**: A **Reset to 1×** button in the popup.
- **Fixed**: The numbers under the popup's slider didn't line up with the speeds they marked.
- **Fixed**: With **All songs** on, the popup didn't update when the speed was changed from the player bar.
- **Fixed**: Switching to **All songs** brought back whatever speed was stored the last time it was on, or `1×` if it had never been used, instead of keeping the current speed.
- **Fixed**: Changing the speed just as a song changed could save it under a mix of the new title and the old artist.
- **Fixed**: Adding a skip word for the song that was playing didn't skip it.
- **Fixed**: Opening another playlist kept the previous playlist's search.
- **Fixed**: Opening the popup on a YouTube Music tab that was open before the extension was installed or updated showed nothing useful. It now asks you to reload the tab, and the speed controls are disabled when there's no tab to control.
- **Fixed**: The popup's version number was typed in by hand. It's now read from the manifest.

### v1.3.0 — Saved Speeds Tab
- **Added**: A **Saved** tab in the popup that lists every saved song speed. Remove one song or clear them all.
- **Fixed**: YouTube Music can play an ad between repeats of a looped song and shows the ad's title in the player bar. The ad was treated as a new song, which reset the speed and could press Next if the ad matched a blocklist keyword. Ads are now ignored.
- **Fixed**: Changing the speed during an ad saved it under the ad's title.
- **Changed**: The extension no longer reacts to every change on the page or re-filters playlists every second. It watches only the elements it needs.
- **Changed**: Removed console logging.
- **Added**: `LICENSE` file (MIT).

### v1.2.1 — Reliability Fixes
- **Fixed**: Toggling any popup setting (even "Auto-Skip Ads") reset the current song to `1.00x` in per-song mode. The settings handler looked the speed up with the raw byline instead of the normalized song key.
- **Fixed**: Auto-skip unmuted the player after every ad, even if you had muted it yourself. Your mute state from before the ad is now restored.
- **Fixed**: Turning off auto-skip while an ad was playing left the audio muted. Audio and speed are now restored immediately.
- **Fixed**: If a blocklisted track couldn't be skipped (e.g. last track in the queue), its speed was never loaded. Speed now loads either way.
- **Fixed**: On track changes, YouTube Music can update the title before the artist, so a speed was briefly looked up (or saved) under a mixed-up key. Song changes are now confirmed once the player bar settles.
- **Fixed**: Each re-injection of the speed button added another page-wide click listener. A single listener is now used.
- **Fixed**: The popup loaded its font from Google Fonts. The font is now bundled, so the extension makes no external network requests.
- **Fixed**: `manifest.json` version now matches the release (was still `1.0.0`).

### v1.2.0 — Memory Bug Fixes
- **Fixed**: Per-song speed memory was unreliable due to an unstable song key. YouTube Music's byline text can include extra metadata like `• Album • Year` that changes between page visits. The key is now normalized by stripping this suffix, ensuring the saved speed is always found on lookup.
- **Fixed**: A race condition caused the content script to briefly apply `1.00x` (the default) before asynchronous `chrome.storage` reads completed. Speed is now applied exclusively after storage returns.
- **Fixed**: The popup speed display could flash `1.00x` during the async storage window. The popup now waits for a `speedReady` signal from the content script before updating the UI.
- **Fixed**: When both "per-song" and "global lock" modes were OFF, speed incorrectly reset to `1.00x` on every song change. It now preserves the last-used speed.

### v1.0.0 — Initial Release
- Playback speed control (inline + popup)
- Per-song and global speed memory
- Auto ad-skip (mute + 16x + skip button clicker)
- Keyword-based auto-skip blocklist
- Injected playlist search bar

---

## Permissions

| Permission | Reason |
|------------|--------|
| `storage` | Persist playback speed preferences, blocklist and listening history |
| `unlimitedStorage` | Let the listening history grow past the 10 MB limit |
| `host_permissions: music.youtube.com` | Inject content script into YouTube Music pages only |

No background service worker. No external network requests. All data stays local.

---

## License

[MIT](LICENSE).
