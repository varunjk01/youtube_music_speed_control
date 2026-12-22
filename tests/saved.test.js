import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, setStorage, playSong, video, untilEqual, sleep } from './browser.js';

const KEY_A = 'Song A - Artist One';
const KEY_B = 'Song B - Artist Two';

let session, popup, music;
before(async () => { session = await launch(); });
after(() => session?.close());
beforeEach(async () => {
  music = null;
  popup = await session.openPopup();
  await clearStorage(popup);
});
afterEach(async () => {
  const errors = popup.errors;
  await music?.close();
  await popup.close();
  assert.deepEqual(errors, []);
});

const songSpeeds = () => getStorage(popup, 'songSpeeds');
const input = key => `.saved-row[data-key="${key}"] .saved-speed-input`;

async function showSaved(speeds) {
  await setStorage(popup, { songSpeeds: speeds });
  await popup.bringToFront();
  await popup.click('[data-tab="tab-saved"]');
}

async function type(key, value) {
  await popup.click(input(key));
  await popup.keyboard.type(value);
}

test('a saved speed can be changed without playing the song', async () => {
  await showSaved({ [KEY_A]: 1.5, [KEY_B]: 0.75 });
  await type(KEY_A, '1.8');
  await popup.keyboard.press('Enter');
  await untilEqual(songSpeeds, { [KEY_A]: 1.8, [KEY_B]: 0.75 });
  assert.equal(await popup.$eval(input(KEY_A), el => el.value), '1.80');
});

test('changing the speed of the song that is playing takes effect at once', async () => {
  await showSaved({ [KEY_A]: 1.5 });
  music = await session.openMusic();
  await playSong(music, { title: 'Song A', artist: 'Artist One', videoId: 'a' });
  await untilEqual(() => video(music, 'playbackRate'), 1.5);
  await popup.bringToFront();
  await type(KEY_A, '2');
  await popup.keyboard.press('Enter');
  await untilEqual(() => video(music, 'playbackRate'), 2);
});

test('speeds out of range are brought into it, and an empty box changes nothing', async () => {
  await showSaved({ [KEY_A]: 1.5, [KEY_B]: 0.75 });
  await type(KEY_A, '9');
  await popup.keyboard.press('Enter');
  await untilEqual(songSpeeds, { [KEY_A]: 4, [KEY_B]: 0.75 });
  await popup.click(input(KEY_B));
  await popup.keyboard.press('Backspace');
  await popup.keyboard.press('Enter');
  await untilEqual(() => popup.$eval(input(KEY_B), el => el.value), '0.75');
  assert.deepEqual(await songSpeeds(), { [KEY_A]: 4, [KEY_B]: 0.75 });
});

test('stepping through 1x keeps the song, and leaving it at 1x removes it', async () => {
  await showSaved({ [KEY_A]: 1.05 });
  await popup.focus(input(KEY_A));
  await popup.keyboard.press('ArrowDown');
  await popup.keyboard.press('ArrowDown');
  await untilEqual(songSpeeds, { [KEY_A]: 0.95 });
  await popup.keyboard.press('ArrowUp');
  await popup.keyboard.press('Enter');
  await untilEqual(songSpeeds, {});
});

test('Tab moves from one speed to the next after an edit', async () => {
  await showSaved({ [KEY_A]: 1.5, [KEY_B]: 0.75 });
  await type(KEY_A, '1.8');
  await popup.keyboard.press('Tab'); // the row's remove button
  await popup.keyboard.press('Tab');
  await untilEqual(songSpeeds, { [KEY_A]: 1.8, [KEY_B]: 0.75 });
  await sleep(100);
  assert.equal(await popup.evaluate(() => document.activeElement.closest('.saved-row')?.dataset.key), KEY_B);
});

test('a long list can be searched, a short one has no search box', async () => {
  const hidden = () => popup.$eval('#saved-search', el => el.hidden);
  await showSaved({ [KEY_A]: 1.5 });
  await untilEqual(hidden, true);

  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Track ${i} - Band`, 1.5]));
  await showSaved({ ...many, [KEY_A]: 1.5 });
  await untilEqual(hidden, false);
  const shown = () => popup.$$eval('.saved-row', rows => rows.filter(r => !r.hidden).map(r => r.dataset.key));
  await popup.type('#saved-search', 'ARTIST one');
  assert.deepEqual(await shown(), [KEY_A]);
  await popup.type('#saved-search', 'zzz');
  assert.deepEqual(await shown(), []);
  assert.equal(await popup.$eval('#saved-no-match', el => el.hidden), false);
});
