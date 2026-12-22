import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, clearStorage, setStorage, until, untilEqual } from './browser.js';

const DAY_MS = 24 * 60 * 60 * 1000;

let session, popup, ids = 0;
before(async () => { session = await launch(); });
after(() => session?.close());
beforeEach(async () => { popup = await session.openPopup(); await clearStorage(popup); });
afterEach(async () => {
  const errors = popup.errors;
  await popup.close();
  assert.deepEqual(errors, []);
});

function play(title, artist, { min = 4, speed = 1, end = 'ended', daysAgo = 1 } = {}) {
  const startedAt = new Date(Date.now() - daysAgo * DAY_MS).toISOString();
  return {
    id: String(ids++), v: 1, videoId: title, title, artist, startedAt, endedAt: startedAt,
    durationSec: 240, listenedSec: min * 60, wallSec: min * 60 / speed, speed, endReason: end
  };
}

async function showHistory(plays) {
  await setStorage(popup, { 'history:2026-01': plays });
  await popup.click('[data-tab="tab-history"]');
  await until(() => popup.$eval('#history-count', el => /play/.test(el.textContent)), 'history');
}

const text = id => popup.$eval(id, el => (el.checkVisibility() ? el.innerText.replace(/\s*\n\s*/g, ' | ') : null));

test('shows time listened and time saved by playing faster', async () => {
  // An hour of music at 1.5x takes 40 minutes. The 2 hours at 1x save nothing.
  await showHistory([play('Fast', 'A', { min: 60, speed: 1.5 }), play('Normal', 'B', { min: 120 })]);
  assert.equal(await text('#stats-listened'), '2 h 40 min');
  assert.equal(await text('#stats-saved'), 'about 20 min');
});

test('leaves out time saved when nothing was', async () => {
  await showHistory([play('Slow', 'A', { min: 30, speed: 0.75 })]);
  assert.equal(await text('#stats-listened'), '40 min');
  assert.equal(await text('#stats-saved'), null);
});

test('ranks songs by plays and artists by time, five of each', async () => {
  const plays = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].flatMap((title, i) =>
    Array.from({ length: 7 - i }, () => play(title, `Artist ${i}`, { min: 1 })));
  await showHistory([...plays, play('Epic', 'Long Artist', { min: 90 })]);
  assert.equal(await text('#stats-songs'),
    'S1 | Artist 0 | 7 plays | S2 | Artist 1 | 6 plays | S3 | Artist 2 | 5 plays | S4 | Artist 3 | 4 plays | S5 | Artist 4 | 3 plays');
  assert.match(await text('#stats-artists'), /^Long Artist \| 1 h 30 min \| Artist 0 \| 7 min \|/);
});

test('songs with the same title by different artists are counted apart', async () => {
  await showHistory([play('Hello', 'Adele'), play('Hello', 'Adele'), play('Hello', 'Lionel Richie')]);
  assert.equal(await text('#stats-songs'), 'Hello | Adele | 2 plays | Hello | Lionel Richie | 1 play');
});

test('most skipped counts songs left before halfway, at least twice', async () => {
  await showHistory([
    ...Array.from({ length: 3 }, () => play('Meh', 'A', { min: 0.5, end: 'changed' })),
    play('Once', 'B', { min: 0.5, end: 'changed' }),
    play('Nearly', 'C', { min: 3.5, end: 'changed' }), play('Nearly', 'C', { min: 3.5, end: 'changed' }),
    play('Closed', 'D', { min: 0.5, end: 'closed' }), play('Closed', 'D', { min: 0.5, end: 'closed' })
  ]);
  assert.equal(await text('#stats-skipped'), 'Meh | A | 3 skips');
});

test('covers the last 30 days, or everything', async () => {
  await showHistory([play('New', 'A'), play('New', 'A'), play('Old', 'B', { daysAgo: 60 })]);
  assert.equal(await text('#stats-songs'), 'New | A | 2 plays');
  await popup.click('input[name="stats-period"][value="all"] + span');
  await untilEqual(() => text('#stats-songs'), 'New | A | 2 plays | Old | B | 1 play');
});

test('says so when the last 30 days are empty, and shows nothing without history', async () => {
  await showHistory([play('Old', 'B', { daysAgo: 60 })]);
  assert.equal(await text('#stats-empty'), 'Nothing played in the last 30 days.');
  assert.equal(await text('#stats-songs'), null);
  await clearStorage(popup);
  await untilEqual(() => text('#stats'), null);
});
