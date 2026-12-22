import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, setStorage, playSong, video, untilEqual, sleep } from './browser.js';

const SONG = { title: 'Song A', artist: 'Artist One', videoId: 'a' };

let session, popup, music;
before(async () => { session = await launch(); });
after(() => session?.close());
beforeEach(async () => { popup = await session.openPopup(); await clearStorage(popup); });
afterEach(async () => {
  const errors = popup.errors;
  await music?.close();
  await popup.close();
  assert.deepEqual(errors, []);
});

const keepsPitch = () => video(music, 'preservesPitch');

test('pitch is kept by default', async () => {
  music = await session.openMusic();
  await playSong(music, SONG);
  await sleep(700);
  assert.equal(await keepsPitch(), true);
  assert.equal(await popup.$eval('#keep-pitch', el => el.checked), true);
});

test('switching it off in the popup changes the playing song at once, and back on restores it', async () => {
  music = await session.openMusic();
  await playSong(music, SONG);
  await popup.bringToFront();
  await popup.click('#keep-pitch');
  await untilEqual(keepsPitch, false);
  assert.equal(await getStorage(popup, 'keepPitch'), false);
  await popup.click('#keep-pitch');
  await untilEqual(keepsPitch, true);
});

test('the setting applies to a newly opened page, and to a replaced video element', async () => {
  await setStorage(popup, { keepPitch: false });
  music = await session.openMusic();
  await untilEqual(keepsPitch, false);
  await music.evaluate(() => document.querySelector('video').replaceWith(document.createElement('video')));
  await untilEqual(keepsPitch, false);
  await popup.reload();
  await untilEqual(() => popup.$eval('#keep-pitch', el => el.checked), false);
});
