// Listening history: records one entry per play of a song.
//
// content.js reports what happens (songStarted, tick, paused, blocked) and
// never calls in here for ads, apart from adTick. Finished plays are stored
// under one key per month ("history:2026-12"). The play in progress is saved
// under its own key, so it survives the tab closing.
var ListeningHistory = (() => {
  const MONTH_PREFIX = 'history:';
  const CURRENT_PREFIX = 'historyCurrent:';
  const SAVE_EVERY_MS = 15000;
  // A play that stops this close to the end counts as played to the end
  const END_MARGIN_SEC = 5;
  // After a jump back to the start, how long to wait for a new title before
  // deciding that the same song is playing again
  const RESTART_SETTLE_MS = 5000;
  // Anything beyond normal playback by more than this is a seek
  const SEEK_TOLERANCE_SEC = 1.5;
  // A blocklisted song that plays on longer than this wasn't really skipped
  const BLOCK_GRACE_SEC = 10;

  // YouTube Music pauses the player itself for a moment when seeking
  const MIN_PAUSE_MS = 1000;

  const hasStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  let enabled = false;    // off until it's turned on in the popup
  let track = null;       // song that's playing, kept even while recording is off
  let play = null;        // play in progress
  let before = null;      // the play before a jump back to the start, until it settles
  let lastPos = null;     // last playback position and when it was read
  let lastTime = 0;
  let lastSave = 0;

  function init() {
    if (!hasStorage) return;

    chrome.storage.local.get(['recordHistory'], (data) => setEnabled(data.recordHistory === true));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.recordHistory) {
        setEnabled(changes.recordHistory.newValue === true);
      }
    });
    window.addEventListener('pagehide', saveCurrent);
    recoverUnfinished();
  }

  function setEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    if (on) {
      if (track) play = newPlay();
    } else {
      // Off means don't record, including the song that's playing
      [play, before].forEach(p => { if (p) removeCurrent(p); });
      play = before = null;
    }
  }

  // ------------------------------------------------------------------------
  // Events from content.js
  // ------------------------------------------------------------------------
  function songStarted(info, artist) {
    let carried = null;
    if (before && Date.now() - play.jumpedAt <= RESTART_SETTLE_MS) {
      // Playback jumped to the start just before the title changed, so what
      // was played since then belongs to the new song
      carried = play;
      finish(before, 'changed');
      before = null;
    } else {
      mergeRestart();
      if (play) finish(play, 'changed');
    }

    track = { title: info.title, artist, byline: info.artist, album: readAlbum() };
    if (!enabled) return;

    play = newPlay();
    if (carried) {
      play.startedAt = carried.startedAt;
      play.endedAt = carried.endedAt;
      play.listenedSec = carried.listenedSec;
      play.endPositionSec = carried.endPositionSec;
    }
  }

  // Called on the video's timeupdate events, about four times a second.
  // settling is true while the player bar may already show the next song.
  function tick(video, speed, settling) {
    const now = Date.now();
    const pos = video.currentTime;
    const elapsed = video.paused ? 0 : (now - lastTime) / 1000;
    const moved = lastPos === null ? 0 : pos - lastPos;
    lastPos = pos;
    lastTime = now;
    if (!play) return;

    if (moved < -0.5 || moved > elapsed * video.playbackRate + SEEK_TOLERANCE_SEC) {
      const toStart = moved < 0 && pos < END_MARGIN_SEC;
      if (toStart && play.listenedSec < 3) {
        // The player catching up with a title that changed first
      } else if (toStart && !before) {
        // The next song, the same song again, or a seek: see settleRestart
        before = play;
        play = newPlay();
        play.jumpedAt = now;
      } else {
        play.seeks++;
      }
    } else if (moved > 0) {
      if (!play.startedAt) play.startedAt = now - elapsed * 1000;
      play.listenedSec += moved;
      if (play.pausedAt && !video.paused) {
        if (now - play.pausedAt >= MIN_PAUSE_MS) play.pauses++;
        play.pausedAt = 0;
      }
    }

    play.endPositionSec = pos;
    if (play.startedAt) play.endedAt = now;
    if (Number.isFinite(video.duration)) play.durationSec = video.duration;
    play.speed = speed;

    if (!settling) {
      if (now - play.detailsAt >= 1000) readDetails(play, now);
      if (before && now - play.jumpedAt > RESTART_SETTLE_MS) settleRestart();
    }
    if (now - lastSave >= SAVE_EVERY_MS) saveCurrent();
  }

  // Keeps the clock running through an ad, so that it isn't taken for playback
  function adTick() {
    lastTime = Date.now();
  }

  function paused() {
    if (!play) return;
    play.pausedAt = Date.now(); // counted once playback resumes
    saveCurrent();
  }

  // The blocklist matched this song and Next was pressed
  function blocked() {
    if (play) play.blockedAt = play.listenedSec;
  }

  // ------------------------------------------------------------------------
  // The play in progress
  // ------------------------------------------------------------------------
  function newPlay() {
    const video = askPage();
    return {
      ...track,
      id: crypto.randomUUID(),
      videoId: video.videoId,
      source: video.source,
      startedAt: 0,
      endedAt: 0,
      durationSec: 0,
      listenedSec: 0,
      endPositionSec: 0,
      pauses: 0,
      seeks: 0,
      speed: 1,
      liked: '',
      pausedAt: 0,
      blockedAt: null,
      idConfirmed: false,
      jumpedAt: 0,
      detailsAt: 0
    };
  }

  // The same title is still showing some time after a jump back to the start
  function settleRestart() {
    if (reachedEnd(before)) {
      finish(before, 'changed');
      before = null;
    } else {
      mergeRestart();
    }
  }

  // It was only a seek: carry on with the play from before it
  function mergeRestart() {
    if (!before) return;
    const since = play;
    play = before;
    before = null;
    play.listenedSec += since.listenedSec;
    play.endPositionSec = since.endPositionSec;
    play.endedAt = since.endedAt || play.endedAt;
    play.pauses += since.pauses;
    play.seeks += since.seeks + 1;
    play.pausedAt = since.pausedAt;
    if (since.blockedAt !== null) play.blockedAt = play.listenedSec;
    play.speed = since.speed;
    play.liked = since.liked || play.liked;
  }

  function reachedEnd(p) {
    return p.durationSec > 0 && p.durationSec - p.endPositionSec <= END_MARGIN_SEC;
  }

  // Things that can change, or settle, while the song plays
  function readDetails(p, now) {
    p.detailsAt = now;
    p.liked = readLiked();
    if (!p.idConfirmed && p.listenedSec >= 3) {
      // Read again in case the player was still on the previous song
      const video = askPage();
      p.videoId = video.videoId || p.videoId;
      p.source = video.source || p.source;
      p.album = readAlbum() || p.album;
      p.idConfirmed = true;
    }
  }

  // ------------------------------------------------------------------------
  // Reading the page
  // ------------------------------------------------------------------------
  function askPage() {
    let answer = {};
    const onAnswer = (e) => {
      try { answer = JSON.parse(e.detail) || {}; } catch (err) { /* use the URL */ }
    };
    document.addEventListener('yt-speed-video-response', onAnswer);
    document.dispatchEvent(new CustomEvent('yt-speed-video-request'));
    document.removeEventListener('yt-speed-video-response', onAnswer);

    // On other pages the URL is about what's being browsed, not played
    const params = new URLSearchParams(location.pathname === '/watch' ? location.search : '');
    return {
      videoId: String(answer.videoId || params.get('v') || ''),
      source: String(params.get('list') || answer.list || '')
    };
  }

  // Best effort: these stay empty if YouTube Music changes its markup
  function readAlbum() {
    const link = document.querySelector('ytmusic-player-bar .byline a[href*="browse/MPRE"]');
    return link ? link.textContent.trim() : '';
  }

  function readLiked() {
    const buttons = document.querySelector('ytmusic-player-bar ytmusic-like-button-renderer');
    const status = buttons && buttons.getAttribute('like-status');
    return { LIKE: 'like', DISLIKE: 'dislike', INDIFFERENT: 'none' }[status] || '';
  }

  // ------------------------------------------------------------------------
  // Storage
  // ------------------------------------------------------------------------
  function toRecord(p, endReason) {
    const started = p.startedAt || Date.now();
    const ended = Math.max(p.endedAt, started);
    return {
      id: p.id, // left out of exports
      v: 1,
      videoId: p.videoId,
      title: p.title,
      artist: p.artist,
      album: p.album,
      byline: p.byline,
      durationSec: round(p.durationSec),
      startedAt: localIso(started),
      endedAt: localIso(ended),
      listenedSec: round(p.listenedSec),
      wallSec: round((ended - started) / 1000),
      endPositionSec: round(p.endPositionSec),
      endReason,
      pauses: p.pauses,
      seeks: p.seeks,
      speed: p.speed,
      liked: p.liked,
      source: p.source
    };
  }

  function finish(p, reason) {
    const isBlocked = p.blockedAt !== null && p.listenedSec - p.blockedAt < BLOCK_GRACE_SEC;
    // A song that was only loaded, never played, isn't a play
    if (p.listenedSec === 0 && !isBlocked) {
      removeCurrent(p);
      return;
    }
    const endReason = isBlocked ? 'blocklist' : reachedEnd(p) ? 'ended' : reason;
    addToHistory([toRecord(p, endReason)]).catch(ignoreStorageError);
    lastSave = 0; // save the next play as soon as it starts
  }

  function saveCurrent() {
    const p = before || play;
    if (!hasStorage || !p || p.listenedSec === 0) return;
    lastSave = Date.now();
    try {
      chrome.storage.local.set({ [CURRENT_PREFIX + p.id]: toRecord(p, 'closed') }).catch(ignoreStorageError);
    } catch (e) {
      ignoreStorageError(e);
    }
  }

  function removeCurrent(p) {
    if (!hasStorage) return;
    try {
      chrome.storage.local.remove(CURRENT_PREFIX + p.id).catch(ignoreStorageError);
    } catch (e) {
      ignoreStorageError(e);
    }
  }

  // Plays left behind by a closed tab. One may belong to another tab that's
  // still playing: its own finished record then replaces this one, by id.
  async function recoverUnfinished() {
    try {
      const all = await chrome.storage.local.get(null);
      const left = Object.keys(all).filter(key => key.startsWith(CURRENT_PREFIX)).map(key => all[key]);
      if (left.length) await addToHistory(left);
    } catch (e) {
      ignoreStorageError(e);
    }
  }

  async function addToHistory(records) {
    if (!hasStorage) return;
    // One tab at a time, so that two can't overwrite each other's additions
    await navigator.locks.request('yt-speed-history', async () => {
      for (const record of records) {
        const key = MONTH_PREFIX + record.startedAt.slice(0, 7);
        const plays = (await chrome.storage.local.get([key]))[key] || [];
        const at = plays.findIndex(p => p.id === record.id);
        if (at === -1) plays.push(record);
        else plays[at] = record;
        await chrome.storage.local.set({ [key]: plays });
        await chrome.storage.local.remove(CURRENT_PREFIX + record.id);
      }
    });
  }

  // After the extension is updated, this copy of the script can't reach
  // storage until the page is reloaded. Playback must carry on regardless.
  function ignoreStorageError() {}

  function round(n) {
    return Math.round(n * 10) / 10;
  }

  // ISO 8601 with the local offset, so the time of day isn't lost
  function localIso(ms) {
    const offset = -new Date(ms).getTimezoneOffset();
    const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
    return new Date(ms + offset * 60000).toISOString().slice(0, 19)
      + (offset < 0 ? '-' : '+') + pad(offset / 60) + ':' + pad(offset % 60);
  }

  init();
  return { songStarted, tick, adTick, paused, blocked, askPage };
})();
