# YT Music Speed Controller & Smart Controls (Manifest V3)

A premium Chrome extension designed to enhance the **YouTube Music** website (`music.youtube.com`) with granular playback controls, ad skipping, custom playlist filtering, and blocklists. It features a beautiful design with glassmorphism, micro-animations, and full Manifest V3 compatibility.

---

## Key Features

1. **Granular Playback Speed Control**:
   - **Integrated Inline UI**: Injects a speed indicator button (e.g. `1.00x`) next to the volume slider in the player control bar. Clicking it opens a preset speed dropdown.
   - **Slider & Presets**: Adjust speeds from `0.25x` to `4.00x` in fine `0.05x` increments using the slider, or tap quick preset buttons (`0.5x`, `0.75x`, `Normal`, `1.25x`, `1.5x`, `1.75x`, `2.0x`, `2.5x`, `3.0x`) in the extension popup.
   - **Smart Persistence**: Choose to remember your playback speed globally or link custom speeds to specific tracks so it remembers your preference for each song.

2. **Auto-Skip Ads**:
   - **Speed Zoom & Mute**: Instantly detects advertisements, mutes the audio, and speeds up playback to `16.0x` to fast-forward through ads in a split second.
   - **Native Button Clicker**: Automatically clicks skip-ad buttons as soon as they appear.
   - **Settings Restoration**: Instantly restores the track's normal speed and unmutes after the ad completes.

3. **Auto-Skip Filters (Blocklist)**:
   - **Keyword Filter**: Block specific tracks or artists by entering keywords in the popup blocklist manager.
   - **Automatic Skips**: When a song matches your blocklist keywords, the extension programmatically skips to the next track instantly.

4. **Playlist Search Bar**:
   - **Inline Filtering**: Injects a custom search bar at the top of playlists/albums.
   - **Instant Search**: Type to instantly filter tracks by title or artist, hiding non-matching entries and updating track count labels in real-time.

---

## Design & Aesthetics

- **Dark Premium Mode**: Styled with HSL tailored color schemes, glassmorphic dropdowns, and borders to blend perfectly into the native YouTube Music theme.
- **Smooth Animations**: High-quality micro-animations for tabs, active preset states, sliders, and audio-bouncing bars for the "Now Playing" track card.

---

## Installation Guide (Chrome / Edge / Brave / Opera)

1. Clone or download this repository:
   ```bash
   git clone git@github.com:god-of-rta/youtube_music_speed_control.git
   ```
2. Open your browser and navigate to the extensions page:
   - **Chrome**: `chrome://extensions/`
   - **Brave**: `brave://extensions/`
   - **Edge**: `edge://extensions/`
3. Toggle the **Developer mode** switch in the top-right corner to **ON**.
4. In the top-left corner, click **Load unpacked**.
5. Select the folder containing these files.
6. Open [music.youtube.com](https://music.youtube.com) and start enjoying the smart controls!
