// Makes the store screenshots (1280x800) from the real popup with made-up
// songs. Run: node store/screenshots.js
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, playSong, setStorage, sleep } from '../tests/browser.js';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const DAY_MS = 24 * 60 * 60 * 1000;

const SONGS = [
  ['Paper Lanterns', 'Nova Hale', 14, 1.25], ['Slow Orbit', 'The Quiet Hours', 11, 1], ['Copper Sky', 'Nova Hale', 9, 1.25],
  ['Night Ferry', 'Juno Vale', 7, 0.9], ['Static Garden', 'Marlow & Finch', 5, 1.5]
];
const plays = SONGS.flatMap(([title, artist, count, speed], s) => Array.from({ length: count }, (_, i) => {
  const at = new Date(Date.now() - (i + 1) * DAY_MS).toISOString();
  return { id: `${s}-${i}`, v: 1, title, artist, startedAt: at, endedAt: at, durationSec: 220, listenedSec: 215, speed, endReason: 'ended' };
}));

const SHOTS = [
  { file: '1-speed', tab: 'tab-speed', title: 'Any speed, remembered for every song', text: 'Set it once and the song plays that way next time. Use it for the whole artist or playlist, too.' },
  { file: '2-saved', tab: 'tab-saved', title: 'All your speeds in one place', text: 'Edit a speed without playing the song, and back everything up to a file.' },
  { file: '3-skipping', tab: 'tab-skipping', title: 'Skip what you don’t want to hear', text: 'Add an artist or a word like “live”, and matching songs are skipped.' },
  { file: '4-history', tab: 'tab-history', title: 'See what you play most', text: 'An optional listening history, off by default. It never leaves your browser.' }
];

const session = await launch(['--screen-info={3200x2400}', '--force-device-scale-factor=2']);
const helper = await session.openPopup();
await setStorage(helper, {
  songSpeeds: { 'Paper Lanterns - Nova Hale': 1.25, 'Night Ferry - Juno Vale': 0.9, 'Static Garden - Marlow & Finch': 1.5 },
  artistSpeeds: { 'The Quiet Hours': 1.1 },
  playlistSpeeds: { PL1: { speed: 1.75, name: 'Morning run' } },
  skipList: ['live', 'karaoke', 'sped up', '8D audio'],
  recordHistory: true,
  'history:2026-12': plays
});
const music = await session.openMusic();
await playSong(music, { title: 'Paper Lanterns', artist: 'Nova Hale', list: 'PL2', playlist: 'Evening mix' });
await sleep(800);
await music.bringToFront();

const popup = await session.openToolbarPopup(helper);
await sleep(1200);
const images = [];
for (const { tab } of SHOTS) {
  await popup.click(`[data-tab="${tab}"]`);
  await popup.evaluate(() => document.activeElement.blur());
  await sleep(200);
  images.push(await popup.screenshot({ encoding: 'base64' }));
}

const canvas = await session.browser.newPage();
await canvas.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
for (const [i, { file, title, text }] of SHOTS.entries()) {
  await canvas.setContent(`<style>
    body { margin: 0; width: 1280px; height: 800px; display: flex; align-items: center; gap: 90px;
      box-sizing: border-box; padding: 0 110px; background: #100f0e; color: #ece8e1; font-family: system-ui, sans-serif; }
    h1 { font-size: 54px; line-height: 1.1; letter-spacing: -0.02em; margin: 0 0 22px; text-wrap: balance; }
    p { font-size: 24px; line-height: 1.45; color: #9b968c; margin: 0; }
    img { width: 384px; border-radius: 12px; box-shadow: 0 0 0 1px #3a3833, 0 24px 70px #000; flex-shrink: 0; }
  </style><div><h1>${title}</h1><p>${text}</p></div><img src="data:image/png;base64,${images[i]}">`);
  await canvas.screenshot({ path: resolve(OUT, `${file}.png`) });
}
await session.close();
