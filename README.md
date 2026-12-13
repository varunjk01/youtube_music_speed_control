# YT Music Speed Controller & Smart Controls

> A premium Chrome extension for [YouTube Music](https://music.youtube.com) — granular playback speed control with per-song memory, automatic ad-skipping, playlist search, and a song blocklist. Built with Manifest V3.

---

## Features

### 🎚️ Granular Playback Speed Control
- **Inline Speed Button** — injects a `1.00x` button next to the volume slider in the player bar. Click to open a speed dropdown without ever leaving the page.
- **Slider + Presets** — adjust speed from `0.25x` to `4.00x` in `0.05x` increments via the slider, or tap quick preset buttons (`0.5x`, `0.75x`, `Normal`, `1.25x`, `1.5x`, `1.75x`, `2.0x`, `2.5x`, `3.0x`).
- **Popup Dashboard** — a polished extension popup with the same controls, a live "Now Playing" card with album art, animated bars, and a full settings panel.

### 🧠 Smart Speed Memory
- **Per-Song Mode** *(default)* — remembers a custom playback speed for each individual track. The next time you play that song, it automatically restores your preferred speed.
- **Global Lock Mode** — locks one speed across all songs. Useful for podcasts or audiobooks where you always want `1.5x` regardless of track.
- **Saved Speeds Tab** — see every song with a saved speed in the popup, remove one, or clear them all.
- **Stable Key Matching** — song identity is derived from a normalized key (`Title - Primary Artist`) that strips extra YouTube Music byline metadata (e.g. `• Album`, `• Year`) to ensure saved speeds are reliably matched on every visit.

### ⚡ Auto-Skip Ads
- Instantly detects YouTube Music ads, **mutes audio** and **ramps playback to 16x** to blast through them in milliseconds.
- Automatically clicks native **Skip Ad** buttons as soon as they appear.
- Fully restores your track's speed and volume the moment the ad ends.

### 🚫 Auto-Skip Filters (Blocklist)
- Add keyword filters (artist or song name) in the **Enhancements** tab of the popup.
- Any song matching a keyword is **automatically skipped** to the next track the moment it starts playing.
- Manage tags visually — add with Enter or the Add button, remove with a single click.

### 🔍 Playlist Search Bar
- Injects a live **search bar** at the top of any playlist or album page.
- Type to instantly filter tracks by title or artist — non-matching rows are hidden and the track count updates in real-time.

---

## Design

- **Dark Premium Theme** — HSL-tuned color palette with glassmorphic dropdowns that blend seamlessly into the native YouTube Music UI.
- **Micro-animations** — smooth transitions on tabs, preset buttons, sliders, and animated audio-bouncing bars on the Now Playing card.
- **Non-intrusive** — all injected UI elements match YTM's design language and are cleaned up if the player reloads.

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
├── content/
│   ├── content.js              # Core logic: speed control, ad-skip, playlist search
│   └── content.css             # Injected styles for inline UI elements
└── popup/
    ├── popup.html              # Extension popup markup
    ├── popup.js                # Popup logic: settings, polling, speed dispatch
    ├── popup.css               # Popup styles
    └── fonts/                  # Bundled Outfit font (SIL OFL 1.1)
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

The extension runs two layers:

| Layer | File | Responsibility |
|-------|------|----------------|
| **Content Script** | `content/content.js` | Watches the player bar, player state and playlist rows for changes (plus a light check every 2s in case YouTube Music replaces them), injects UI into the player bar, applies `video.playbackRate`, reads/writes `chrome.storage.local` |
| **Popup** | `popup/popup.js` | Sends `chrome.tabs.sendMessage` to the content script to get status and dispatch speed changes; manages settings UI |

**Per-song memory flow:**
1. Song changes → content script builds a normalized `songKey` (`Title - Artist`)
2. Reads `chrome.storage.local` for a saved speed under that key
3. Applies the saved speed (or `1.00x` if none saved)
4. When you change speed → saved immediately back to storage under the same key

---

## Changelog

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

## Roadmap

| Feature | Description |
|---------|-------------|
| Edit Saved Speeds | Change a saved speed from the Saved tab without playing the song |
| Speed Profiles | Named presets (e.g. "Podcasts = 1.75x") that can be applied to entire playlists or genres |
| Pitch Correction | Maintain original pitch when speed changes using Web Audio API |
| Keyboard Shortcuts | Global hotkeys (`Alt+↑/↓`) to adjust speed without opening the popup |
| Export / Import | Backup and restore all saved song speeds as a JSON file |
| Stats Dashboard | Total playback time saved by running tracks at higher speeds |

---

## Permissions

| Permission | Reason |
|------------|--------|
| `storage` | Persist playback speed preferences and blocklist |
| `host_permissions: music.youtube.com` | Inject content script into YouTube Music pages only |

No background service worker. No external network requests. All data stays local.

---

## License

[MIT](LICENSE). The bundled Outfit font is under the [SIL Open Font License 1.1](popup/fonts/OFL.txt).
