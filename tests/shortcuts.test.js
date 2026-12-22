import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, playSong, video, untilEqual, sleep } from './browser.js';

const SONG = { title: 'Song A', artist: 'Artist One', videoId: 'a' };

let session, popup, music;
before(async () => { session = await launch(); popup = await session.openPopup(); });
after(() => session?.close());
beforeEach(async () => {
  await clearStorage(popup);
  music = await session.openMusic();
  await playSong(music, SONG);
  await sleep(700);
});
afterEach(() => music?.close());

const rate = () => video(music, 'playbackRate');
async function press(key, modifier = 'Alt') {
  await music.keyboard.down(modifier);
  await music.keyboard.press(key);
  await music.keyboard.up(modifier);
}

test('Alt+Up speeds up by one step and saves it for the song', async () => {
  await press('ArrowUp');
  await press('ArrowUp');
  await press('ArrowUp');
  await untilEqual(rate, 1.15);
  await untilEqual(() => getStorage(popup, 'songSpeeds'), { 'Song A - Artist One': 1.15 });
});

test('Alt+Down slows down, and stops at the slowest speed', async () => {
  await press('ArrowDown');
  await untilEqual(rate, 0.95);
  for (let i = 0; i < 20; i++) await press('ArrowDown');
  await untilEqual(rate, 0.25);
});

test('Alt+0 goes back to 1x', async () => {
  await press('ArrowUp');
  await untilEqual(rate, 1.05);
  await press('Digit0');
  await untilEqual(rate, 1);
});

test('YouTube Music does not see a shortcut the extension handled', async () => {
  await music.evaluate(() => {
    window.arrows = 0;
    document.addEventListener('keydown', e => { if (e.key === 'ArrowUp') window.arrows++; });
  });
  await press('ArrowUp');
  await untilEqual(rate, 1.05);
  assert.equal(await music.evaluate(() => window.arrows), 0);
});

test('shortcuts are ignored while typing and with other modifiers', async () => {
  await music.focus('#page-search');
  await press('ArrowUp');
  await music.evaluate(() => document.activeElement.blur());
  await press('ArrowUp', 'Shift');
  await music.keyboard.down('Control');
  await press('ArrowUp');
  await music.keyboard.up('Control');
  await music.keyboard.press('ArrowUp');
  await sleep(200);
  assert.equal(await rate(), 1);
});
