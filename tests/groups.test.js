// Artist and playlist speeds: which speed a song plays at
import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, setStorage, playSong, video, untilEqual, sleep } from './browser.js';

const IN_PLAYLIST = { list: 'PL1', playlist: 'Podcasts' };
const SONG_A = { title: 'Song A', artist: 'Artist One', videoId: 'a' };
const SONG_B = { title: 'Song B', artist: 'Artist Two', videoId: 'b' };

let session, popup, music;
before(async () => { session = await launch(); popup = await session.openPopup(); });
after(() => session?.close());
beforeEach(() => clearStorage(popup));
afterEach(async () => {
  const errors = music.errors;
  await music.close();
  assert.deepEqual(errors, []);
});

const rate = () => video(music, 'playbackRate');
const pickPreset = speed => music.evaluate(
  speed => document.querySelector(`.yt-speed-preset-opt[data-speed="${speed}"]`).click(), speed);

test('a song uses its own speed, then its playlist\'s, then its artist\'s, then 1x', async () => {
  await setStorage(popup, {
    songSpeeds: { 'Song A - Artist One': 0.5 },
    artistSpeeds: { 'Artist One': 1.5 },
    playlistSpeeds: { PL1: { speed: 2, name: 'Podcasts' } }
  });
  music = await session.openMusic();
  await playSong(music, { ...SONG_A, ...IN_PLAYLIST });
  await untilEqual(rate, 0.5, 'own');
  await playSong(music, { title: 'Other', artist: 'Artist One', ...IN_PLAYLIST });
  await untilEqual(rate, 2, 'playlist');
  await playSong(music, { title: 'Third', artist: 'Artist One' });
  await untilEqual(rate, 1.5, 'artist');
  await playSong(music, SONG_B);
  await untilEqual(rate, 1, 'none');
});

test('an artist\'s speed applies to songs they made with others', async () => {
  await setStorage(popup, { artistSpeeds: { 'Artist One': 1.5 } });
  music = await session.openMusic();
  await playSong(music, { title: 'Duet', artists: ['Artist Two', 'Artist One'] });
  await untilEqual(rate, 1.5);
});

test('an artist whose name is also a built-in property has no speed', async () => {
  music = await session.openMusic();
  await setStorage(popup, { artistSpeeds: { x: 2 }, songSpeeds: { 'Song B - Artist Two': 1.5 } });
  await playSong(music, SONG_B);
  await untilEqual(rate, 1.5);
  await playSong(music, { title: 'Song', artist: 'constructor' });
  await untilEqual(rate, 1);
});

test('a song set to 1x stays at 1x when its artist has another speed', async () => {
  await setStorage(popup, { artistSpeeds: { 'Artist One': 1.5 } });
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await untilEqual(rate, 1.5);
  await pickPreset(1);
  await untilEqual(() => getStorage(popup, 'songSpeeds'), { 'Song A - Artist One': 1 });
  await music.reload(); // must survive the cleanup of old 1x entries
  await music.waitForSelector('#yt-speed-control-btn');
  await playSong(music, SONG_B);
  await sleep(600);
  await playSong(music, SONG_A);
  await sleep(700);
  assert.equal(await rate(), 1);
});

test('starting the same song from another playlist picks up that playlist\'s speed', async () => {
  await setStorage(popup, { playlistSpeeds: { PL1: { speed: 2, name: 'Podcasts' } } });
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await sleep(700);
  assert.equal(await rate(), 1);
  await playSong(music, { ...SONG_A, ...IN_PLAYLIST });
  await untilEqual(rate, 2);
});

test('artist and playlist speeds only count in per-song mode', async () => {
  await setStorage(popup, {
    rememberSpeedPerSong: false, rememberSpeed: true, preferredSpeed: 1.25,
    artistSpeeds: { 'Artist One': 1.5 }
  });
  music = await session.openMusic();
  await playSong(music, SONG_A);
  await untilEqual(rate, 1.25);
});
