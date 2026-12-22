import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, getStorage, setStorage, playSong, video, until, untilEqual, sleep } from './browser.js';

const SONG = { title: 'Song A', artist: 'Artist One', videoId: 'a' };
const KEY = 'Song A - Artist One';

let session, popup, music;
before(async () => { session = await launch(); });
after(() => session?.close());
beforeEach(async () => {
  music = null;
  popup = await session.openPopup();
  await clearStorage(popup);
});
afterEach(async () => {
  const errors = [...popup.errors, ...(music?.errors ?? [])];
  await music?.close();
  await popup.close();
  assert.deepEqual(errors, []);
});

// Clicks Export and returns the text of the file it would download
async function exportText() {
  await popup.evaluate(() => {
    window.exported = null;
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => { window.exported = blob.text(); return create.call(URL, blob); };
    HTMLAnchorElement.prototype.click = function () { window.exportName = this.download; };
  });
  await popup.click('#backup-export-btn');
  await until(() => popup.evaluate(() => window.exported !== null), 'export');
  return popup.evaluate(() => window.exported);
}

async function importText(text) {
  await popup.evaluate(text => {
    const input = document.getElementById('backup-file');
    const files = new DataTransfer();
    files.items.add(new File([text], 'backup.json'));
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  }, text);
  await until(() => popup.$eval('#backup-status', el => !el.hidden && el.textContent), 'import result');
  return popup.$eval('#backup-status', el => el.textContent);
}

const showSaved = () => popup.click('[data-tab="tab-saved"]');

test('an export brings everything back after the extension is reinstalled', async () => {
  const everything = {
    songSpeeds: { [KEY]: 1.5, 'Song B - Artist Two': 1 }, artistSpeeds: { 'Artist Two': 1.25 },
    playlistSpeeds: { PL1: { speed: 2, name: 'Podcasts' } }, skipList: ['live', 'Artist X'],
    rememberSpeedPerSong: false, rememberSpeed: true, preferredSpeed: 1.25, autoSkipAds: false, keepPitch: false
  };
  await setStorage(popup, { ...everything, 'history:2026-12': [], recordHistory: true });
  await showSaved();
  const text = await exportText();
  assert.match(await popup.evaluate(() => window.exportName), /^yt-music-speed-backup-\d{4}-\d\d-\d\d\.json$/);

  await clearStorage(popup);
  assert.equal(await importText(text), 'Imported 4 speeds and 2 skip words.');
  assert.deepEqual(await popup.evaluate(() => chrome.storage.local.get(null)), everything);
});

test('importing adds to what is there, and the file wins for the same song', async () => {
  await setStorage(popup, { songSpeeds: { [KEY]: 1.5, Mine: 2 }, skipList: ['Live'] });
  await importText(JSON.stringify({
    type: 'yt-music-speed-backup', v: 1, songSpeeds: { [KEY]: 1.1 }, skipList: ['live', 'new']
  }));
  assert.deepEqual(await getStorage(popup, 'songSpeeds'), { [KEY]: 1.1, Mine: 2 });
  assert.deepEqual(await getStorage(popup, 'skipList'), ['Live', 'new']);
});

test('values that make no sense are left out', async () => {
  await importText(JSON.stringify({
    type: 'yt-music-speed-backup', v: 1,
    songSpeeds: { good: 2, fast: 99, zero: 0, text: 'abc', nothing: null },
    artistSpeeds: { good: 2, normal: 1, fast: 99 },
    playlistSpeeds: { PL1: { speed: 2, name: 5 }, PL2: 2, PL3: { speed: 99, name: 'x' }, PL4: null },
    skipList: ['ok', '', 5, null, ' ok '], keepPitch: 'yes', preferredSpeed: -1
  }));
  assert.deepEqual(await popup.evaluate(() => chrome.storage.local.get(null)),
    { songSpeeds: { good: 2 }, artistSpeeds: { good: 2 }, playlistSpeeds: { PL1: { speed: 2, name: '' } }, skipList: ['ok'] });
});

test('other files are refused and change nothing', async () => {
  await setStorage(popup, { skipList: ['live'] });
  for (const text of ['not json', 'null', '[]', '{"songSpeeds":{"a":2}}']) {
    assert.equal(await importText(text), 'That isn’t a backup from this extension.');
  }
  assert.equal(await importText('{"type":"yt-music-speed-backup","v":2}'),
    'This backup is from a newer version. Update the extension first.');
  assert.deepEqual(await popup.evaluate(() => chrome.storage.local.get(null)), { skipList: ['live'] });
});

test('an import reaches the song that is playing', async () => {
  music = await session.openMusic();
  await playSong(music, SONG);
  await sleep(700);
  await importText(JSON.stringify({ type: 'yt-music-speed-backup', v: 1, songSpeeds: { [KEY]: 1.5 } }));
  await untilEqual(() => video(music, 'playbackRate'), 1.5);
  await importText(JSON.stringify({ type: 'yt-music-speed-backup', v: 1, skipList: ['artist one'] }));
  await untilEqual(() => music.evaluate(() => window.nextClicks), 1);
});

test('Import in the toolbar popup opens a tab, where a file dialog cannot close it', async () => {
  music = await session.openMusic();
  await music.bringToFront();
  const toolbar = await session.openToolbarPopup(popup);
  await toolbar.click('[data-tab="tab-saved"]');
  const opened = session.browser.waitForTarget(target => target.url().endsWith('#import'));
  await toolbar.click('#backup-import-btn');
  const page = await (await opened).page();
  await until(() => page.$eval('#tab-saved', el => el.classList.contains('active')), 'Saved tab');
  const chooser = page.waitForFileChooser();
  await page.click('#backup-import-btn');
  await chooser;
  await page.close();
});

test('removing a saved speed puts the playing song back to 1x', async () => {
  await setStorage(popup, { songSpeeds: { [KEY]: 1.5 } });
  music = await session.openMusic();
  await playSong(music, SONG);
  await untilEqual(() => video(music, 'playbackRate'), 1.5);
  await popup.bringToFront();
  await showSaved();
  await popup.click('#saved-list .remove-btn');
  await untilEqual(() => video(music, 'playbackRate'), 1);
});
