// Artist and playlist speeds: setting them in the popup
import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, setStorage, playSong, video, until, untilEqual, sleep } from './browser.js';

const SONG = { title: 'Song A', artist: 'Artist One', videoId: 'a', list: 'PL1', playlist: 'Podcasts' };
const KEY = 'Song A - Artist One';

let session, popup, music, toolbar;
before(async () => { session = await launch(); popup = await session.openPopup(); });
after(() => session?.close());
beforeEach(() => clearStorage(popup));
afterEach(async () => {
  const errors = popup.errors.splice(0);
  await toolbar?.close().catch(() => {});
  toolbar = null;
  await music?.close();
  music = null;
  assert.deepEqual(errors, []);
});

const rate = () => video(music, 'playbackRate');
const saved = async () => {
  const data = await popup.evaluate(() => chrome.storage.local.get(['songSpeeds', 'artistSpeeds', 'playlistSpeeds']));
  return [data.songSpeeds || {}, data.artistSpeeds || {}, data.playlistSpeeds || {}];
};

async function play(song, storage) {
  await setStorage(popup, storage);
  music = await session.openMusic();
  await playSong(music, song);
  await sleep(700);
  await music.bringToFront();
  toolbar = await session.openToolbarPopup(popup);
  await until(() => toolbar.$eval('#track-title', (el, title) => el.textContent === title, song.title), 'connection');
}

const visible = id => toolbar.$eval(id, el => el.checkVisibility());
const press = id => toolbar.$eval(id, el => el.click());

test('the playing song\'s speed can be used for its artist, and undone', async () => {
  await play(SONG, { songSpeeds: { [KEY]: 1.5 } });
  await until(() => visible('#apply-artist'), 'artist button');
  assert.equal(await toolbar.$eval('#apply-label', el => el.textContent), 'Use 1.50× for');
  assert.equal(await toolbar.$eval('#apply-artist', el => el.textContent), 'Artist One');
  await press('#apply-artist');
  await untilEqual(saved, [{}, { 'Artist One': 1.5 }, {}]);
  await untilEqual(() => toolbar.$eval('#apply-artist', el => el.getAttribute('aria-pressed')), 'true');
  await press('#apply-artist');
  await untilEqual(saved, [{ [KEY]: 1.5 }, {}, {}]);
  await sleep(200);
  assert.equal(await rate(), 1.5, 'the playing song keeps its speed');
});

test('the playing song\'s speed can be used for its playlist', async () => {
  await play(SONG, { songSpeeds: { [KEY]: 1.5 } });
  await until(() => visible('#apply-playlist'), 'playlist button');
  assert.equal(await toolbar.$eval('#apply-playlist', el => el.textContent), 'Podcasts');
  await press('#apply-playlist');
  await untilEqual(saved, [{}, {}, { PL1: { speed: 1.5, name: 'Podcasts' } }]);
});

test('setting the artist keeps the song\'s speed when its playlist has another', async () => {
  await play(SONG, { songSpeeds: { [KEY]: 1.5 }, playlistSpeeds: { PL1: { speed: 2, name: 'Podcasts' } } });
  await until(() => visible('#apply-artist'), 'artist button');
  await press('#apply-artist');
  await untilEqual(saved, [{ [KEY]: 1.5 }, { 'Artist One': 1.5 }, { PL1: { speed: 2, name: 'Podcasts' } }]);
});

test('at 1x only speeds that exist are offered, for removal', async () => {
  await play(SONG, { songSpeeds: { [KEY]: 1 }, artistSpeeds: { 'Artist One': 1.5 } });
  await until(() => visible('#apply-artist'), 'artist button');
  assert.equal(await visible('#apply-playlist'), false);
  assert.equal(await toolbar.$eval('#apply-label', el => el.textContent), 'Go back to 1× for');
  await press('#apply-artist');
  await untilEqual(saved, [{}, {}, {}]);
  await until(async () => !await visible('#apply-artist'), 'button to go');
});

test('a song radio isn\'t offered as a playlist', async () => {
  await play({ ...SONG, list: 'RDAMVMa' }, { songSpeeds: { [KEY]: 1.5 } });
  await until(() => visible('#apply-artist'), 'artist button');
  assert.equal(await visible('#apply-playlist'), false);
});

test('not offered unless speeds are remembered per song', async () => {
  await play(SONG, { rememberSpeedPerSong: false, rememberSpeed: true, preferredSpeed: 1.5 });
  await untilEqual(() => toolbar.$eval('#speed-num', el => el.textContent), '1.50');
  assert.equal(await visible('#apply-artist'), false);
});

test('the Saved tab lists, edits and removes artist and playlist speeds', async () => {
  await setStorage(popup, {
    songSpeeds: { [KEY]: 0.5 }, artistSpeeds: { 'Artist One': 1.5 },
    playlistSpeeds: { PL1: { speed: 2, name: 'Podcasts' } }
  });
  await popup.bringToFront();
  await popup.click('[data-tab="tab-saved"]');
  const rows = () => popup.$$eval('.saved-row', rows => rows.map(r => r.querySelector('.saved-name').innerText));
  await untilEqual(rows, ['Podcasts\nPlaylist', 'Artist One\nArtist', 'Song A\nArtist One']);

  const edit = async (kind, value) => {
    await popup.click(`.saved-row[data-kind="${kind}"] input`);
    await popup.keyboard.type(value);
    await popup.keyboard.press('Enter');
  };
  await edit('playlist', '1.75');
  await edit('artist', '1.25');
  await edit('song', '1'); // kept, or the artist's speed would apply
  await untilEqual(saved, [{ [KEY]: 1 }, { 'Artist One': 1.25 }, { PL1: { speed: 1.75, name: 'Podcasts' } }]);
  await popup.click('.saved-row[data-kind="playlist"] .remove-btn');
  await popup.click('.saved-row[data-kind="song"] .remove-btn');
  await untilEqual(saved, [{}, { 'Artist One': 1.25 }, {}]);
  await popup.click('#saved-clear-btn');
  await popup.click('#saved-clear-btn');
  await untilEqual(saved, [{}, {}, {}]);
});
