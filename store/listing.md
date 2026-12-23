# Chrome Web Store listing

Text to paste into the developer dashboard.

## Store listing

**Title and summary** come from `manifest.json`.

**Category:** Entertainment

**Language:** English

**Description:**

> Change the playback speed on YouTube Music, and have it remembered for every song.
>
> Adds a speed control to the player bar, from 0.25× to 4×.
>
> SPEED
> • Set a speed from the player bar, the popup or the keyboard (Alt+↑, Alt+↓, and Alt+0 for 1×)
> • Each song plays at the speed you last set for it
> • Give a whole artist, album or playlist its own speed
> • Keep the original pitch, or turn that off for higher or deeper sound
>
> SKIP WHAT YOU DON'T WANT
> • Add words such as an artist's name or "live", and matching songs are skipped
>
> PRIVATE
> • Everything stays in your browser. No account, no tracking, no network requests
> • Runs only on music.youtube.com
> • Export and import your speeds, skip words and settings
>
> Not made by, affiliated with or endorsed by YouTube or Google. YouTube Music is a trademark of Google LLC.

## Privacy practices

**Single purpose:**

> Controls how songs play on YouTube Music: their speed and pitch, and which ones are skipped.

**Permission justifications:**

- `storage`: Saves the user's playback speeds, skip words and settings in the browser.
- Host permission `music.youtube.com`: Needed to set the speed of YouTube Music's player, read which song is playing, and add the speed button to the player bar. No other site is accessed.

**Remote code:** No.

**Data usage:** Google wants data disclosed even if it never leaves the device ([FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), question 3). The extension reads the playing song from the page and stores the titles, artists and playlists that have a saved speed, so tick **Website content**, and **Web history** to be on the safe side. Then certify all three statements: data isn't sold, isn't used for unrelated purposes, and isn't used for creditworthiness.

**Privacy policy URL:** a public link to `store/privacy-policy.md`.
