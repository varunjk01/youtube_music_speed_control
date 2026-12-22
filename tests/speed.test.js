import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, setStorage, playSong, setAd, video, untilEqual, sleep } from './browser.js';

const SONG_A = { title: 'Song A', artist: 'Artist One', videoId: 'a' };
const SONG_B = { title: 'Song B', artist: 'Artist Two', videoId: 'b' };

let session, popup, music;
before(async () => { session = await launch(); popup = await session.openPopup(); });
after(() => session?.close());
beforeEach(async () => { await clearStorage(popup); });
afterEach(async () => {
  const errors = music?.errors ?? [];
  await music?.close();
  assert.deepEqual(errors, []);
});

const rate = () => video(music, 'playbackRate');
const pickPreset = (speed) => music.evaluate(
  speed => document.querySelector(`.yt-speed-preset-opt[data-speed="${speed}"]`).click(), speed);

test('a song plays at its saved speed, and one without plays at 1x', async () => {
  await setStorage(popup, { songSpeeds: { 'Song A - Artist One': 1.5 } });
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await untilEqual(rate, 1.5, 'speed of A');
  await playSong(music, SONG_B);
  await untilEqual(rate, 1, 'speed of B');
});

test('changing the speed saves it for the song, and 1x removes it', async () => {
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await sleep(700);
  await pickPreset(1.25);
  await untilEqual(() => getStorage(popup, 'songSpeeds'), { 'Song A - Artist One': 1.25 });
  await pickPreset(1);
  await untilEqual(() => getStorage(popup, 'songSpeeds'), {});
});

test('ads play normally, and the song gets its speed back afterwards', async () => {
  await setStorage(popup, { songSpeeds: { 'Song A - Artist One': 1.5 } });
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await untilEqual(rate, 1.5);
  // YouTube Music plays ads at 1x in the same video element
  await setAd(music, true);
  await music.evaluate(() => { document.querySelector('video').playbackRate = 1; });
  await sleep(2500); // longer than the regular page check
  assert.equal(await rate(), 1);
  assert.equal(await video(music, 'muted'), false);
  await setAd(music, false);
  await untilEqual(rate, 1.5, 'speed after ad');
});
