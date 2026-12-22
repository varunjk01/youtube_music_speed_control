document.addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);

  const tabs = document.querySelectorAll('.tab');
  const panes = document.querySelectorAll('.pane');

  // Now playing
  const trackTitle = $('track-title');
  const trackArtist = $('track-artist');
  const albumArt = $('album-art');
  const albumArtEmpty = $('album-art-empty');
  const openLink = $('open-link');

  // Speed
  const speedControls = $('speed-controls');
  const speedReadout = $('speed-val');
  const speedNum = $('speed-num');
  const resetBtn = $('reset-btn');
  const speedSlider = $('speed-slider');
  const presetBtns = document.querySelectorAll('.preset');
  const keepPitchCheckbox = $('keep-pitch');
  const memoryRadios = document.querySelectorAll('input[name="memory"]');
  const memoryHint = $('memory-hint');

  const apply = $('apply');
  const applyLabel = $('apply-label');
  const applyArtist = $('apply-artist');
  const applyPlaylist = $('apply-playlist');

  // Skipping
  const autoSkipAdsCheckbox = $('auto-skip-ads');
  const skipForm = $('skip-form');
  const skipInput = $('skip-input');
  const skipError = $('skip-error');
  const skipChips = $('skip-tags-container');
  const skipEmpty = $('skip-empty');

  // Saved
  const savedTitle = $('saved-title');
  const savedList = $('saved-list');
  const savedEmpty = $('saved-empty');
  const savedClearBtn = $('saved-clear-btn');
  const savedSearch = $('saved-search');
  const savedNoMatch = $('saved-no-match');
  const SEARCH_FROM = 10; // saved speeds

  // Backup
  const backupStatus = $('backup-status');
  const backupFile = $('backup-file');

  // History
  const recordHistoryCheckbox = $('record-history');
  const historyCount = $('history-count');
  const historyRange = $('history-range');
  const historyCurrent = $('history-current');
  const historyDownloads = $('history-downloads');
  const historyDeleteBtn = $('history-delete-btn');

  // Stats
  const stats = $('stats');
  const statsPeriods = document.querySelectorAll('input[name="stats-period"]');

  const MIN_SPEED = parseFloat(speedSlider.min);
  const MAX_SPEED = parseFloat(speedSlider.max);

  const MEMORY_HINTS = {
    song: 'Each song plays at the speed you last set for it. Without one, it uses its playlist’s or artist’s speed, or 1×.',
    global: 'Every song plays at the same speed.',
    off: 'The speed carries over to the next song but isn’t saved.'
  };

  const hasStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  let activeTabId = null;
  let currentSpeed = 1;
  let draggingSlider = false;
  let gotLiveSpeed = false;
  let skipList = [];
  // The song whose speed is showing: { key, artists, playlistId, playlistName }
  let playingSong = null;

  $('version').textContent = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest
    ? `v${chrome.runtime.getManifest().version}`
    : '';

  placeScaleLabels();
  updateSpeedUI(1);
  initTabs();
  initSpeedControls();
  initSkipping();
  loadSettings();
  initSavedSpeeds();
  initBackup();
  initHistory();
  connect();

  // --------------------------------------------------------------------------
  // Tabs
  // --------------------------------------------------------------------------
  function initTabs() {
    tabs.forEach(tab => {
      tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    });
  }

  function selectTab(paneId) {
    tabs.forEach(t => {
      t.classList.toggle('active', t.dataset.tab === paneId);
      t.setAttribute('aria-selected', String(t.dataset.tab === paneId));
    });
    panes.forEach(p => p.classList.toggle('active', p.id === paneId));
  }

  // --------------------------------------------------------------------------
  // Talking to the YouTube Music tab
  // --------------------------------------------------------------------------
  function sendToTab(message, callback) {
    if (!activeTabId) return;
    chrome.tabs.sendMessage(activeTabId, message, (response) => {
      // Read lastError so a missing content script doesn't log an uncaught error
      const failed = Boolean(chrome.runtime.lastError) || !response;
      if (callback) callback(failed ? null : response);
    });
  }

  // Tells every open YouTube Music tab to read its settings and the playing
  // song's speed again. Call it once a change has been stored.
  function reloadTabs() {
    chrome.tabs.query({ url: '*://music.youtube.com/*' }, (result) => {
      result.forEach(tab => {
        // Read lastError so a missing content script doesn't log an uncaught error
        chrome.tabs.sendMessage(tab.id, { action: 'RELOAD_SETTINGS' }, () => void chrome.runtime.lastError);
      });
    });
  }

  function connect() {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      showNotConnected();
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (result) => {
      const tab = result[0];
      if (tab && tab.url && new URL(tab.url).hostname === 'music.youtube.com') {
        activeTabId = tab.id;
        pullStatus();
        setInterval(pullStatus, 1000);
      } else {
        showNotConnected();
      }
    });
  }

  function showNotConnected() {
    setTrack('Not on YouTube Music', 'Open it to change the speed.', '');
    openLink.hidden = false;
    setControlsEnabled(false);
  }

  function pullStatus() {
    sendToTab({ action: 'GET_STATUS' }, (response) => {
      if (!response) {
        // Usually a tab that was open before the extension was installed or updated
        setTrack('Reload YouTube Music', 'Reload this tab to connect.', '');
        setControlsEnabled(false);
        return;
      }

      setControlsEnabled(true);

      // Wait for the content script to finish reading the stored speed so the
      // popup doesn't flash 1.00× first. Don't fight the slider while it's held.
      if (response.speedReady && !draggingSlider) {
        gotLiveSpeed = true;
        updateSpeedUI(response.speed);
      }
      playingSong = response.song;
      refreshApply();

      const info = response.trackInfo;
      if (info && info.title !== 'No song playing') {
        setTrack(info.title, info.artist, info.artUrl);
      } else {
        setTrack('Nothing playing', 'Play a song to set its speed.', '');
      }
    });
  }

  function setControlsEnabled(enabled) {
    speedControls.classList.toggle('disabled', !enabled);
    speedControls.inert = !enabled;
  }

  function setTrack(title, artist, artUrl) {
    trackTitle.textContent = title;
    trackTitle.title = title;
    trackArtist.textContent = artist;
    trackArtist.title = artist;
    if (artUrl) {
      if (albumArt.src !== artUrl) albumArt.src = artUrl;
      albumArt.hidden = false;
      albumArtEmpty.hidden = true;
    } else {
      albumArt.hidden = true;
      albumArtEmpty.hidden = false;
    }
  }

  // --------------------------------------------------------------------------
  // Speed
  // --------------------------------------------------------------------------
  function initSpeedControls() {
    speedSlider.addEventListener('input', () => setSpeed(speedSlider.value));
    speedSlider.addEventListener('pointerdown', () => { draggingSlider = true; });
    speedSlider.addEventListener('pointerup', () => { draggingSlider = false; });
    speedSlider.addEventListener('blur', () => { draggingSlider = false; });

    presetBtns.forEach(btn => {
      btn.addEventListener('click', () => setSpeed(btn.dataset.speed));
    });

    resetBtn.addEventListener('click', () => setSpeed(1));

    applyArtist.addEventListener('click', () => toggleApply('artist'));
    applyPlaylist.addEventListener('click', () => toggleApply('playlist'));

    memoryRadios.forEach(radio => radio.addEventListener('change', saveSettings));

    keepPitchCheckbox.addEventListener('change', () => {
      if (hasStorage) chrome.storage.local.set({ keepPitch: keepPitchCheckbox.checked }, reloadTabs);
    });
  }

  function setSpeed(speed) {
    updateSpeedUI(speed);
    sendToTab({ action: 'SET_SPEED', speed: currentSpeed });
  }

  // "Use 1.50× for [artist] [playlist]". At 1×, for removing their speeds.
  function refreshApply() {
    chrome.storage.local.get(SavedSpeeds.KEYS, renderApply);
  }

  function renderApply(data) {
    apply.hidden = !playingSong || memoryMode() !== 'song';
    if (apply.hidden) return;

    const { artists, playlistId, playlistName } = playingSong;
    const show = (button, label, savedSpeed) => {
      button.hidden = !label || (currentSpeed === 1 && savedSpeed === undefined);
      button.textContent = button.title = label;
      button.setAttribute('aria-pressed', String(savedSpeed === currentSpeed));
    };
    show(applyArtist, artists[0], SavedSpeeds.get(data.artistSpeeds, artists[0]));
    show(applyPlaylist, playlistId && (playlistName || 'This playlist'),
      SavedSpeeds.get(data.playlistSpeeds, playlistId)?.speed);

    applyLabel.textContent = currentSpeed === 1 ? 'Go back to 1× for' : `Use ${currentSpeed.toFixed(2)}× for`;
    apply.hidden = applyArtist.hidden && applyPlaylist.hidden;
  }

  // Gives the artist or playlist the speed that's showing, or takes it away if
  // it has that speed already. Either way, the playing song keeps its speed.
  function toggleApply(kind) {
    if (!playingSong) return;
    const song = playingSong;
    const speed = currentSpeed;
    const map = `${kind}Speeds`;
    const key = kind === 'artist' ? song.artists[0] : song.playlistId;

    chrome.storage.local.get(SavedSpeeds.KEYS, (data) => {
      const speeds = { ...data[map] };
      const saved = SavedSpeeds.get(speeds, key);
      if (speed === 1 || (saved?.speed ?? saved) === speed) delete speeds[key];
      else speeds[key] = kind === 'artist' ? speed : { speed, name: song.playlistName };
      data[map] = speeds;

      // The song only needs a speed of its own if it would now play at another
      const songSpeeds = { ...data.songSpeeds };
      if (SavedSpeeds.withoutOwn(data, song) === speed) delete songSpeeds[song.key];
      else songSpeeds[song.key] = speed;
      chrome.storage.local.set({ [map]: speeds, songSpeeds }, reloadTabs);
    });
  }

  function updateSpeedUI(speed) {
    currentSpeed = Math.round(parseFloat(speed) * 100) / 100;
    const text = currentSpeed.toFixed(2);
    const changed = Math.abs(currentSpeed - 1) > 0.001;

    speedNum.textContent = text;
    speedReadout.classList.toggle('changed', changed);
    resetBtn.hidden = !changed;

    speedSlider.value = text;
    speedSlider.style.setProperty('--fill', `${sliderFraction(currentSpeed) * 100}%`);

    presetBtns.forEach(btn => {
      btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.speed) - currentSpeed) < 0.001);
    });
  }

  function sliderFraction(speed) {
    return (Math.min(Math.max(speed, MIN_SPEED), MAX_SPEED) - MIN_SPEED) / (MAX_SPEED - MIN_SPEED);
  }

  // The thumb's centre travels from half a thumb in from each end, so the
  // scale labels are placed on that same range
  function placeScaleLabels() {
    document.querySelectorAll('.scale span').forEach(label => {
      const f = sliderFraction(parseFloat(label.dataset.at));
      label.style.left = `calc(${f} * (100% - var(--thumb)) + var(--thumb) / 2)`;
    });
  }

  // --------------------------------------------------------------------------
  // Settings
  // --------------------------------------------------------------------------
  function loadSettings() {
    if (!hasStorage) {
      showMemoryHint();
      return;
    }

    chrome.storage.local.get([
      'preferredSpeed',
      'rememberSpeed',
      'rememberSpeedPerSong',
      'keepPitch',
      'autoSkipAds',
      'skipList'
    ], (data) => {
      const perSong = data.rememberSpeedPerSong !== false;
      const globally = !perSong && data.rememberSpeed === true;
      const mode = perSong ? 'song' : globally ? 'global' : 'off';
      memoryRadios.forEach(r => { r.checked = r.value === mode; });
      showMemoryHint();

      // Until the tab reports its speed, show the locked one if there is one
      if (!gotLiveSpeed && globally && data.preferredSpeed !== undefined) {
        updateSpeedUI(data.preferredSpeed);
      }

      keepPitchCheckbox.checked = data.keepPitch !== false;
      autoSkipAdsCheckbox.checked = data.autoSkipAds !== false;

      skipList = data.skipList || [];
      renderSkipList();
    });
  }

  function memoryMode() {
    const checked = document.querySelector('input[name="memory"]:checked');
    return checked ? checked.value : 'song';
  }

  function showMemoryHint() {
    memoryHint.textContent = MEMORY_HINTS[memoryMode()];
  }

  function saveSettings() {
    showMemoryHint();
    refreshApply();

    const mode = memoryMode();
    const settings = {
      rememberSpeedPerSong: mode === 'song',
      rememberSpeed: mode === 'global',
      autoSkipAds: autoSkipAdsCheckbox.checked
    };

    // Switching to "All songs" keeps the speed that's playing now, rather
    // than one stored the last time this mode was on
    if (mode === 'global') settings.preferredSpeed = currentSpeed;

    if (!hasStorage) return;
    chrome.storage.local.set(settings, reloadTabs);
  }

  // --------------------------------------------------------------------------
  // Skipping
  // --------------------------------------------------------------------------
  function initSkipping() {
    autoSkipAdsCheckbox.addEventListener('change', saveSettings);

    skipForm.addEventListener('submit', (e) => {
      e.preventDefault();
      addSkipWord();
    });

    skipInput.addEventListener('input', () => { skipError.hidden = true; });
  }

  function addSkipWord() {
    const word = skipInput.value.trim();
    if (!word) return;

    if (skipList.some(item => item.toLowerCase() === word.toLowerCase())) {
      skipError.textContent = `“${word}” is already on the list.`;
      skipError.hidden = false;
      return;
    }

    skipList.push(word);
    skipInput.value = '';
    saveSkipList();
  }

  function removeSkipWord(word) {
    skipList = skipList.filter(item => item !== word);
    saveSkipList();
  }

  function saveSkipList() {
    renderSkipList();
    if (!hasStorage) return;
    chrome.storage.local.set({ skipList }, reloadTabs);
  }

  function renderSkipList() {
    skipEmpty.hidden = skipList.length > 0;
    skipChips.replaceChildren(...skipList.map(word => {
      const chip = document.createElement('li');
      chip.className = 'chip';

      const text = document.createElement('span');
      text.className = 'chip-text';
      text.textContent = word;
      text.title = word;

      const remove = document.createElement('button');
      remove.className = 'remove-btn';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Stop skipping “${word}”`);
      remove.addEventListener('click', () => removeSkipWord(word));

      chip.append(text, remove);
      return chip;
    }));
  }

  // --------------------------------------------------------------------------
  // Saved speeds
  // --------------------------------------------------------------------------
  function initSavedSpeeds() {
    confirmOnSecondClick(savedClearBtn, 'Click again to clear', () => {
      chrome.storage.local.set(Object.fromEntries(SavedSpeeds.KEYS.map(key => [key, {}])), reloadTabs);
    });

    savedSearch.addEventListener('input', filterSaved);

    if (!hasStorage) {
      renderSavedSpeeds({});
      return;
    }

    const refresh = () => chrome.storage.local.get(SavedSpeeds.KEYS, (data) => {
      renderSavedSpeeds(data);
      renderApply(data);
    });
    refresh();

    // Covers removals made here as well as speeds saved while the popup is open
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && SavedSpeeds.KEYS.some(key => changes[key])) refresh();
    });
  }

  // Keys are stored as "Title - Artist". Titles can contain " - " themselves,
  // so split on the last one.
  function splitSongKey(key) {
    const at = key.lastIndexOf(' - ');
    return at === -1 ? { title: key, artist: '' } : { title: key.slice(0, at), artist: key.slice(at + 3) };
  }

  // Everything in the list: playlists, then artists, then songs
  function savedItems(data) {
    const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });
    const items = (map, describe) => Object.entries(map || {}).map(([key, value]) => ({ key, ...describe(key, value) })).sort(byTitle);
    return [
      ...items(data.playlistSpeeds, (id, { speed, name }) => ({ kind: 'playlist', title: name || id, detail: 'Playlist', speed })),
      ...items(data.artistSpeeds, (name, speed) => ({ kind: 'artist', title: name, detail: 'Artist', speed })),
      ...items(data.songSpeeds, (key, speed) => {
        const { title, artist } = splitSongKey(key);
        return { kind: 'song', title, detail: artist, speed };
      })
    ];
  }

  function renderSavedSpeeds(data) {
    const items = savedItems(data);

    // With the same rows, only the numbers can have changed. Keeping the rows
    // keeps the focus while someone tabs through them.
    const rows = [...savedList.children];
    if (rows.length === items.length
      && rows.every((row, i) => row.dataset.kind === items[i].kind && row.dataset.key === items[i].key)) {
      rows.forEach((row, i) => {
        const input = row.querySelector('input');
        if (input !== document.activeElement) input.value = items[i].speed.toFixed(2);
      });
      return;
    }

    savedTitle.textContent = 'Saved speeds';
    if (items.length) {
      const count = document.createElement('span');
      count.className = 'saved-count';
      count.textContent = ` (${items.length})`;
      savedTitle.append(count);
    }
    savedClearBtn.hidden = items.length === 0;
    savedEmpty.hidden = items.length > 0;
    savedSearch.hidden = items.length < SEARCH_FROM;
    if (savedSearch.hidden) savedSearch.value = '';

    savedList.replaceChildren(...items.map(savedRow));
    filterSaved();
  }

  function savedRow(item) {
    const row = document.createElement('li');
    row.className = 'saved-row';
    row.dataset.kind = item.kind;
    row.dataset.key = item.key;

    const name = document.createElement('div');
    name.className = 'saved-name';
    name.title = item.kind === 'song' ? item.key : item.title;
    const titleEl = document.createElement('div');
    titleEl.textContent = item.title;
    name.append(titleEl);
    if (item.detail) {
      const detailEl = document.createElement('div');
      detailEl.className = 'saved-detail';
      detailEl.textContent = item.detail;
      name.append(detailEl);
    }

    const speed = document.createElement('span');
    speed.className = 'saved-speed';
    speed.append(speedInput(item), '×');

    const remove = document.createElement('button');
    remove.className = 'remove-btn';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Forget the speed for ${item.title}`);
    remove.addEventListener('click', () => storeSavedSpeed(item, null));

    row.append(name, speed, remove);
    return row;
  }

  function speedInput(item) {
    let stored = item.speed;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'saved-speed-input';
    input.min = MIN_SPEED;
    input.max = MAX_SPEED;
    input.step = speedSlider.step;
    input.value = stored.toFixed(2);
    input.setAttribute('aria-label', `Speed for ${item.title}`);

    const store = () => {
      const typed = parseFloat(input.value);
      if (Number.isNaN(typed)) return;
      const speed = Math.round(Math.min(Math.max(typed, MIN_SPEED), MAX_SPEED) * 100) / 100;
      // 1× can remove the row, so not while the arrow keys may be passing it
      if (speed === stored || (speed === 1 && document.activeElement === input)) return;
      stored = speed;
      storeSavedSpeed(item, speed);
    };
    input.addEventListener('click', () => input.select());
    input.addEventListener('change', store);
    input.addEventListener('focus', () => { stored = parseFloat(input.value); });
    input.addEventListener('blur', () => {
      store();
      input.value = stored.toFixed(2);
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    return input;
  }

  function filterSaved() {
    const query = savedSearch.value.toLowerCase().trim();
    const rows = [...savedList.children];
    rows.forEach(row => { row.hidden = !row.querySelector('.saved-name').textContent.toLowerCase().includes(query); });
    savedNoMatch.hidden = rows.length === 0 || rows.some(row => !row.hidden);
  }

  // speed is null to remove it. For artists and playlists, 1× does too.
  function storeSavedSpeed({ kind, key }, speed) {
    // Re-read first so a speed saved since the last render isn't lost
    chrome.storage.local.get(SavedSpeeds.KEYS, (data) => {
      const map = `${kind}Speeds`;
      const speeds = { ...data[map] };
      // A song may need its 1× if there's an artist or playlist speed to override
      const overrides = kind === 'song'
        && [data.artistSpeeds, data.playlistSpeeds].some(other => Object.keys(other || {}).length > 0);
      if (speed === null || (speed === 1 && !overrides)) delete speeds[key];
      else speeds[key] = kind === 'playlist' ? { ...speeds[key], speed } : speed;
      chrome.storage.local.set({ [map]: speeds }, reloadTabs);
    });
  }

  // For buttons that delete things for good: the first click asks, the second
  // does it, and moving on puts the button back
  function confirmOnSecondClick(button, question, action) {
    const label = button.textContent;
    const disarm = () => {
      button.classList.remove('confirming');
      button.textContent = label;
    };
    button.addEventListener('blur', disarm);
    button.addEventListener('click', () => {
      if (!button.classList.contains('confirming')) {
        button.classList.add('confirming');
        button.textContent = question;
        return;
      }
      disarm();
      action();
    });
  }

  // --------------------------------------------------------------------------
  // Backup (file format in backup.js)
  // --------------------------------------------------------------------------
  function initBackup() {
    if (!hasStorage) return;

    $('backup-export-btn').addEventListener('click', async () => {
      const text = Backup.toText(await chrome.storage.local.get(Backup.KEYS));
      download(text, `yt-music-speed-backup-${today()}.json`, 'application/json');
    });

    $('backup-import-btn').addEventListener('click', startImport);
    backupFile.addEventListener('change', async () => {
      const file = backupFile.files[0];
      if (!file) return;
      showBackupStatus('');
      const text = await file.text();
      backupFile.value = ''; // so that the same file can be chosen again
      try {
        showBackupStatus(await importBackup(text));
      } catch (e) {
        showBackupStatus(e.message);
      }
    });

    if (location.hash === '#import') {
      selectTab('tab-saved');
      showBackupStatus('Press Import to choose your backup file.');
      $('backup-import-btn').focus();
    }
  }

  // The popup can close when a file dialog opens, and the file would be lost.
  // So from the popup, this page is opened in a tab to import there.
  function startImport() {
    chrome.tabs.getCurrent((tab) => {
      if (tab) {
        backupFile.click();
      } else {
        chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html#import') });
      }
    });
  }

  async function importBackup(text) {
    const backup = Backup.parse(text);
    const current = await chrome.storage.local.get(Backup.KEYS);
    await chrome.storage.local.set(Backup.merge(current, backup));
    loadSettings();
    reloadTabs();

    const speeds = SavedSpeeds.KEYS.reduce((n, key) => n + Object.keys(backup[key] || {}).length, 0);
    const words = (backup.skipList || []).length;
    return `Imported ${plural(speeds, 'speed')} and ${plural(words, 'skip word')}.`;
  }

  function showBackupStatus(text) {
    backupStatus.textContent = text;
    backupStatus.hidden = !text;
  }

  function plural(n, noun) {
    return `${n.toLocaleString()} ${noun}${n === 1 ? '' : 's'}`;
  }

  // --------------------------------------------------------------------------
  // Listening history (recorded by content/history.js)
  // --------------------------------------------------------------------------
  const HISTORY_FIELDS = [
    'v', 'videoId', 'title', 'artist', 'album', 'byline', 'durationSec',
    'startedAt', 'endedAt', 'listenedSec', 'wallSec', 'endPositionSec',
    'endReason', 'pauses', 'seeks', 'speed', 'liked', 'source'
  ];

  function initHistory() {
    if (!hasStorage) {
      renderHistory([]);
      return;
    }

    chrome.storage.local.get(['recordHistory'], (data) => {
      recordHistoryCheckbox.checked = data.recordHistory === true;
    });
    recordHistoryCheckbox.addEventListener('change', () => {
      chrome.storage.local.set({ recordHistory: recordHistoryCheckbox.checked });
      refresh();
    });

    $('history-jsonl-btn').addEventListener('click', async () => {
      download(toJsonLines(await readHistory()), `listening-history-${today()}.jsonl`, 'application/x-ndjson');
    });
    $('history-csv-btn').addEventListener('click', async () => {
      download(toCsv(await readHistory()), `listening-history-${today()}.csv`, 'text/csv');
    });
    confirmOnSecondClick(historyDeleteBtn, 'Click again to delete', deleteHistory);
    statsPeriods.forEach(radio => radio.addEventListener('change', async () => renderStats(await readHistory())));

    // A long history takes a moment to read, so only when it's looked at
    const refresh = async () => renderHistory(await readHistory(), await readCurrentPlay());
    document.querySelector('[data-tab="tab-history"]').addEventListener('click', refresh);
    chrome.storage.onChanged.addListener((changes, area) => {
      const changed = Object.keys(changes).some(key => /^history(Current)?:/.test(key));
      if (area === 'local' && changed && $('tab-history').classList.contains('active')) refresh();
    });
  }

  // Finished plays, oldest first
  async function readHistory() {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all)
      .filter(key => key.startsWith('history:'))
      .flatMap(key => all[key])
      .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  }

  // The play in progress, saved every 15 seconds or so. Not part of exports,
  // since how it ends isn't known yet.
  async function readCurrentPlay() {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all)
      .filter(key => key.startsWith('historyCurrent:'))
      .map(key => all[key])
      .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))[0];
  }

  async function deleteHistory() {
    const all = await chrome.storage.local.get(null);
    await chrome.storage.local.remove(Object.keys(all).filter(key => /^history(Current)?:/.test(key)));
  }

  function renderHistory(plays, current) {
    historyCurrent.hidden = !current;
    if (current) {
      historyCurrent.textContent = `In progress: “${current.title}”. It’s added when the next song starts.`;
    }

    const any = plays.length > 0;
    historyCount.textContent = !any ? 'Listening history'
      : plays.length === 1 ? '1 play' : `${plays.length.toLocaleString()} plays`;
    historyDownloads.hidden = !any;
    renderStats(plays);
    historyDeleteBtn.hidden = !any;

    if (!any) {
      historyRange.textContent = current ? 'No finished plays yet.'
        : recordHistoryCheckbox.checked ? 'Nothing recorded yet. Play a song on YouTube Music to start.'
        : 'Nothing recorded yet. Turn on “Record listening” to start.';
      return;
    }
    const day = (play) => new Date(play.startedAt).toLocaleDateString(undefined, { dateStyle: 'medium' });
    const first = day(plays[0]);
    const last = day(plays[plays.length - 1]);
    historyRange.textContent = first === last ? first : `${first} – ${last}`;
  }

  // Worked out in stats.js
  function renderStats(allPlays) {
    stats.hidden = allPlays.length === 0;
    if (stats.hidden) return;

    const days = parseInt(document.querySelector('input[name="stats-period"]:checked').value, 10);
    const since = Number.isNaN(days) ? 0 : Date.now() - days * 24 * 60 * 60 * 1000;
    const plays = allPlays.filter(play => Date.parse(play.startedAt) >= since);
    $('stats-empty').hidden = plays.length > 0;
    $('stats-body').hidden = plays.length === 0;
    if (plays.length === 0) return;

    const { listenedSec, savedSec, songs, artists, skipped } = Stats.summarize(plays);
    $('stats-listened').textContent = duration(listenedSec);
    $('stats-saved').textContent = `about ${duration(savedSec)}`;
    $('stats-saved-row').hidden = savedSec < 60;
    renderTop($('stats-songs'), songs, n => plural(n, 'play'));
    renderTop($('stats-artists'), artists.map(({ artist, value }) => ({ title: artist, value })), duration);
    renderTop($('stats-skipped'), skipped, n => plural(n, 'skip'));
  }

  function renderTop(list, entries, format) {
    list.parentElement.hidden = entries.length === 0;
    list.replaceChildren(...entries.map(({ title, artist, value }) => {
      const row = document.createElement('li');
      const name = document.createElement('div');
      name.className = 'saved-name';
      name.title = artist ? `${title} - ${artist}` : title;
      const titleEl = document.createElement('div');
      titleEl.textContent = title;
      name.append(titleEl);
      if (artist) {
        const artistEl = document.createElement('div');
        artistEl.className = 'saved-detail';
        artistEl.textContent = artist;
        name.append(artistEl);
      }
      const valueEl = document.createElement('span');
      valueEl.className = 'stats-value';
      valueEl.textContent = format(value);
      row.append(name, valueEl);
      return row;
    }));
  }

  function duration(seconds) {
    const minutes = Math.round(seconds / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours.toLocaleString()} h ${minutes % 60} min` : `${minutes} min`;
  }

  function toJsonLines(plays) {
    return plays.map(play => JSON.stringify(play, HISTORY_FIELDS) + '\n').join('');
  }

  function toCsv(plays) {
    const cell = (value) => {
      const text = String(value ?? '');
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const rows = plays.map(play => HISTORY_FIELDS.map(field => cell(play[field])));
    return [HISTORY_FIELDS, ...rows].map(row => row.join(',') + '\r\n').join('');
  }

  // Local date as 2026-12-31, for file names
  function today() {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map(n => String(n).padStart(2, '0')).join('-');
  }

  function download(text, fileName, type) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
});
