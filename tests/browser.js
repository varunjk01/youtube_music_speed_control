// Runs the real extension in Chromium against a stand-in for YouTube Music,
// so tests need neither an account nor the network. Set CHROME_PATH if
// Chromium isn't found. Google Chrome won't do: it ignores --load-extension.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import puppeteer from 'puppeteer-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MUSIC_URL = 'https://music.youtube.com/watch?v=vid1';
const PAGE_HTML = readFileSync(resolve(ROOT, 'tests/music-page.html'), 'utf8');

const CHROME_PATHS = [
  process.env.CHROME_PATH, '/snap/bin/chromium', '/usr/bin/chromium',
  '/usr/bin/chromium-browser', '/Applications/Chromium.app/Contents/MacOS/Chromium'
];

// Chromium derives an unpacked extension's ID from its path
const EXTENSION_ID = [...createHash('sha256').update(ROOT).digest('hex').slice(0, 32)]
  .map(c => 'abcdefghijklmnop'[parseInt(c, 16)]).join('');

export async function launch(extraArgs = []) {
  const executablePath = CHROME_PATHS.find(path => path && existsSync(path));
  if (!executablePath) throw new Error('Chromium not found. Set CHROME_PATH to its executable.');
  const browser = await puppeteer.launch({
    executablePath,
    enableExtensions: true,
    args: [
      '--no-first-run',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      `--disable-extensions-except=${ROOT}`,
      `--load-extension=${ROOT}`,
      ...extraArgs
    ]
  });
  return new Session(browser);
}

class Session {
  constructor(browser) {
    this.browser = browser;
  }

  close() {
    return this.browser.close();
  }

  // The popup, opened as a tab. Also how tests reach the extension's storage.
  async openPopup() {
    const popup = await this.browser.newPage();
    popup.errors = [];
    popup.on('pageerror', e => popup.errors.push(e.message));
    await popup.goto(`chrome-extension://${EXTENSION_ID}/popup/popup.html`);
    return popup;
  }

  // The popup as it opens from the toolbar, for the active tab
  async openToolbarPopup(anyPopup) {
    const isNew = target => target.type() === 'page' && !known.has(target) && target.url().includes('popup.html');
    const known = new Set(this.browser.targets());
    await anyPopup.evaluate(() => chrome.action.openPopup());
    return (await this.browser.waitForTarget(isNew)).asPage();
  }

  async openMusic(url = MUSIC_URL) {
    const page = await this.browser.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      if (request.isNavigationRequest()) {
        request.respond({ contentType: 'text/html', body: PAGE_HTML });
      } else {
        request.abort();
      }
    });
    await page.goto(url);
    await page.waitForSelector('#yt-speed-control-btn');
    return page;
  }
}

// How long to wait for something to happen. Lower it when tests should fail.
const TIMEOUT_MS = Number(process.env.TEST_TIMEOUT_MS) || 5000;

// Storage helpers. page must be an extension page, such as the popup.
export const getStorage = (page, key) =>
  page.evaluate(async key => (await chrome.storage.local.get(key))[key], key);
export const setStorage = (page, values) =>
  page.evaluate(values => chrome.storage.local.set(values), values);
export const clearStorage = page => page.evaluate(() => chrome.storage.local.clear());

// Plays a song on the stand-in page: { title, artist or artists, videoId, list, playlist }
export const playSong = (page, song) => page.evaluate(song => window.playSong(song), song);
export const setAd = (page, showing) => page.evaluate(showing => window.setAd(showing), showing);
export const video = (page, property) =>
  page.evaluate(property => document.querySelector('video')[property], property);

// Retries until check() returns something truthy, and fails with the last value
export async function until(check, message = 'condition', timeout = TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    last = await check();
    if (last) return last;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${message}`);
}

export async function untilEqual(read, expected, message = 'value', timeout = TIMEOUT_MS) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    last = await read();
    if (isDeepStrictEqual(last, expected)) return;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error(`${message}: expected ${JSON.stringify(expected)}, still ${JSON.stringify(last)}`);
}

export const sleep = ms => new Promise(done => setTimeout(done, ms));
