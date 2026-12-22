import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, setStorage, playSong, video, untilEqual, sleep } from './browser.js';

let session, popup, music;
before(async () => { session = await launch(); popup = await session.openPopup(); });
after(() => session?.close());
beforeEach(async () => { await clearStorage(popup); });

// Plays each song in a page of its own and returns the titles that were skipped
async function skipped(skipList, songs) {
  // A song's speed is set after the skip words are checked, so once it's 1.5
  // the song has been skipped or won't be
  const songSpeeds = Object.fromEntries(songs.map(([title, artist]) => [`${title} - ${artist}`, 1.5]));
  await setStorage(popup, { skipList, songSpeeds });
  const clicks = await Promise.all(songs.map(async ([title, artist]) => {
    const page = await session.openMusic();
    await playSong(page, { title, artist, videoId: title });
    await untilEqual(() => video(page, 'playbackRate'), 1.5, `speed of ${title}`);
    const count = await page.evaluate(() => window.nextClicks);
    await page.close();
    return count;
  }));
  return songs.map(([title]) => title).filter((_, i) => clicks[i] > 0);
}

test('a skip word matches whole words only', async () => {
  assert.deepEqual(await skipped(['live'], [
    ['Alive', 'Pearl Jam'], ['Hello', 'Oliver Tree'], ['Livewire', 'Someone'],
    ['Song (Live)', 'Someone'], ['LIVE at Wembley', 'Someone'], ['Song', 'Live']
  ]), ['Song (Live)', 'LIVE at Wembley', 'Song']);
});

test('several words match as a phrase, and symbols are taken literally', async () => {
  assert.deepEqual(await skipped(['taylor swift', 'a.b', '(remix)', 'P!nk'], [
    ['One', 'Taylor Swift'], ['Two', 'Taylor Swiftly'], ['axb', 'Someone'],
    ['a.b', 'Someone'], ['Three(Remix)2', 'Someone'], ['Four', 'P!nk']
  ]), ['One', 'a.b', 'Three(Remix)2', 'Four']);
});

test('accented letters count as part of a word', async () => {
  assert.deepEqual(await skipped(['caf', 'beyoncé'], [
    ['Café', 'Someone'], ['Halo', 'Beyoncé']
  ]), ['Halo']);
});

test('languages written without spaces still match inside longer text', async () => {
  assert.deepEqual(await skipped(['米津', 'live'], [
    ['Lemon', '米津玄師'], ['歌live版', 'Someone']
  ]), ['Lemon', '歌live版']);
});

test('a word added in the popup skips the song that is playing', async () => {
  music = await session.openMusic();
  await playSong(music, { title: 'Song', artist: 'Someone', videoId: 'x' });
  await sleep(600);
  const other = await session.openPopup();
  await music.bringToFront();
  await other.reload(); // finds the music tab, which is now the active one
  await sleep(300);
  await other.evaluate(() => {
    document.getElementById('skip-input').value = 'someone';
    document.getElementById('skip-form').requestSubmit();
  });
  await untilEqual(() => music.evaluate(() => window.nextClicks), 1);
});
