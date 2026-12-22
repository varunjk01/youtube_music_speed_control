// YT Music Speed Control & Smart Controls - Content Script

(function () {
  // Speed preferences
  let targetSpeed = 1.00;
  let rememberSpeedPerSong = true;
  let rememberSpeedGlobally = false;
  
  // Audio enhancements settings
  let keepPitch = true;
  let autoSkipAds = true;
  let skipList = [];

  const MIN_SPEED = 0.25;
  const MAX_SPEED = 4;
  const SPEED_STEP = 0.05;

  // Active track tracking states
  let playingSongKey = '';
  let currentVideoElement = null;

  let playlistFilterTimer = null;

  // Runs only while an ad is being skipped, null otherwise
  let adTimer = null;
  // Whether the video was already muted when the ad started, restored afterwards
  let mutedBeforeAd = false;

  // Flag: true once loadTrackSpeed() has completed for the current track
  let speedReady = false;
  // Saved speeds this script removed itself, see saveSpeed()
  let ownRemovals = 0;

  // YouTube Music can update the title before the byline when a track changes,
  // so a key read at that instant mixes the new title with the old artist.
  // A detected change is committed only after the player bar has settled.
  const SONG_CHANGE_SETTLE_MS = 400;
  let songChangePending = false;

  // How often to check whether YouTube Music has replaced an element we use.
  // Everything time-sensitive is event-driven, see setupWatchers().
  const PAGE_CHECK_MS = 2000;
  const AD_CHECK_MS = 500;

  // 1. Load preferences from local storage and start watching the page
  function loadSettingsAndSetup() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([
        'preferredSpeed', 
        'rememberSpeed', 
        'rememberSpeedPerSong',
        'keepPitch',
        'autoSkipAds',
        'skipList'
      ], (data) => {
        rememberSpeedPerSong = data.rememberSpeedPerSong !== false;
        rememberSpeedGlobally = data.rememberSpeed === true;
        keepPitch = data.keepPitch !== false;
        autoSkipAds = data.autoSkipAds !== false;
        skipList = data.skipList || [];

        removeSavedDefaults();
        setupWatchers();
      });
    } else {
      setupWatchers();
    }
  }

  function isDefaultSpeed(speed) {
    return Math.abs(parseFloat(speed) - 1) < 0.001;
  }

  // Songs play at 1x anyway, but older versions saved that too
  function removeSavedDefaults() {
    chrome.storage.local.get(['songSpeeds'], (data) => {
      const songSpeeds = data.songSpeeds || {};
      const defaults = Object.keys(songSpeeds).filter(key => isDefaultSpeed(songSpeeds[key]));
      if (defaults.length === 0) return;
      defaults.forEach(key => delete songSpeeds[key]);
      chrome.storage.local.set({ songSpeeds });
    });
  }

  // 2. Watch only the parts of the page we react to. Observing the whole body
  // would run on every DOM change YouTube Music makes, including the player's
  // own time display.
  const watchTrackInfo = createWatcher(checkSongChange, {
    childList: true, subtree: true, characterData: true
  });
  const watchPlayerState = createWatcher(onPlayerStateChange, {
    attributes: true, attributeFilter: ['class']
  });
  const watchPlaylistRows = createWatcher(schedulePlaylistFilter, {
    childList: true, subtree: true
  });

  function setupWatchers() {
    document.addEventListener('click', closeDropdownOnOutsideClick);
    // On the way down, so YouTube Music doesn't act on the same key press
    document.addEventListener('keydown', onShortcut, true);
    checkPage();
    setInterval(checkPage, PAGE_CHECK_MS);
  }

  // Returns a function that points one observer at the given element. Calling it
  // again with the same element does nothing, so it's cheap to call repeatedly.
  function createWatcher(callback, options) {
    const observer = new MutationObserver(() => callback());
    let watched = null;
    return (element) => {
      if (element === watched) return;
      observer.disconnect();
      watched = element;
      if (element) {
        observer.observe(element, options);
        callback();
      }
    };
  }

  // Slow check that (re)attaches to elements YouTube Music adds or replaces,
  // and doubles as a fallback for a missed event
  function checkPage() {
    const video = document.querySelector('video');
    if (video !== currentVideoElement) {
      if (currentVideoElement) {
        currentVideoElement.removeEventListener('ratechange', onRateChange);
        currentVideoElement.removeEventListener('timeupdate', onTimeUpdate);
        currentVideoElement.removeEventListener('pause', onPause);
      }
      if (video) {
        video.addEventListener('ratechange', onRateChange);
        video.addEventListener('timeupdate', onTimeUpdate);
        video.addEventListener('pause', onPause);
      }
      // NOTE: Do NOT call applySpeed() here directly — loadTrackSpeed (async)
      // will apply the correct speed once storage is read. Calling it here
      // would briefly force 1.00x before the stored speed is retrieved.
      currentVideoElement = video;
      applyPitch();
    }

    watchPlayerState(document.querySelector('.html5-video-player'));
    watchTrackInfo(document.querySelector('ytmusic-player-bar .content-info-wrapper'));
    checkSongChange();

    // Keep speed locked (overriding YouTube Music adjustments)
    if (video && !isAdActive() && speedReady && Math.abs(video.playbackRate - targetSpeed) > 0.01) {
      applySpeed();
    }

    injectSpeedController();
    injectPlaylistSearchBar();

    const firstRow = document.querySelector('ytmusic-playlist-shelf-renderer ytmusic-responsive-list-item-renderer');
    watchPlaylistRows(firstRow ? firstRow.parentElement : null);
  }

  function onPlayerStateChange() {
    handleAds();
    checkSongChange();
  }

  function checkSongChange() {
    // During an ad the player bar shows the ad's title, which isn't a song
    if (songChangePending || isAdActive()) return;

    const track = getTrackInfo();
    if (track.title !== 'No song playing' && getSongKey(track) !== playingSongKey) {
      songChangePending = true;
      speedReady = false; // Mark speed as not yet loaded for new track
      setTimeout(commitSongChange, SONG_CHANGE_SETTLE_MS);
    }
  }

  // Re-read the player bar once it has settled and commit the song change
  function commitSongChange() {
    songChangePending = false;
    const track = getTrackInfo();
    const songKey = getSongKey(track);

    if (isAdActive() || track.title === 'No song playing' || songKey === playingSongKey) {
      // Not a song change after all: the previously loaded speed still applies
      speedReady = playingSongKey !== '';
      return;
    }

    playingSongKey = songKey;
    ListeningHistory.songStarted(track, primaryArtist(track));

    // Trigger Auto-Skip blocklist check
    checkAutoSkipBlocklist(track);

    // Always load the speed, even after a skip attempt: if skipping failed
    // (e.g. last track in the queue) this track still needs its speed, and
    // if it succeeded the next track's load simply replaces it.
    loadTrackSpeed(songKey);
  }

  // Listening history, see history.js
  function onTimeUpdate(e) {
    if (isAdActive()) {
      ListeningHistory.adTick();
    } else {
      ListeningHistory.tick(e.target, targetSpeed, songChangePending);
    }
  }

  function onPause() {
    if (!isAdActive()) ListeningHistory.paused();
  }

  // Native playback rate change interceptor
  function onRateChange(e) {
    const video = e.target;
    if (video && !isAdActive() && Math.abs(video.playbackRate - targetSpeed) > 0.01) {
      applySpeed();
    }
  }

  function applySpeed() {
    const video = document.querySelector('video');
    if (video && !isAdActive()) {
      video.playbackRate = targetSpeed;
    }
  }

  // Browsers keep the pitch by default. Without that, faster is also higher.
  function applyPitch() {
    if (currentVideoElement) currentVideoElement.preservesPitch = keepPitch;
  }

  // Load target playback speed for current song
  function loadTrackSpeed(songKey) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      speedReady = true;
      return;
    }

    chrome.storage.local.get(['rememberSpeedPerSong', 'songSpeeds', 'preferredSpeed', 'rememberSpeed'], (data) => {
      rememberSpeedPerSong = data.rememberSpeedPerSong !== false;
      rememberSpeedGlobally = data.rememberSpeed === true;

      if (rememberSpeedPerSong) {
        // Per-song mode: load saved speed for this specific song
        const songSpeeds = data.songSpeeds || {};
        if (songSpeeds[songKey] !== undefined) {
          targetSpeed = parseFloat(songSpeeds[songKey]);
        } else {
          // No saved speed for this song — reset to 1.00
          targetSpeed = 1.00;
        }
      } else if (rememberSpeedGlobally && data.preferredSpeed !== undefined) {
        // Global lock mode: use the globally locked speed
        targetSpeed = parseFloat(data.preferredSpeed);
      }
      // If both modes are OFF, keep the current targetSpeed as-is (don't reset to 1.00)

      speedReady = true;
      applySpeed();
      updateInjectedUI();
    });
  }

  // ==========================================================================
  // 3. Ad-Skipper Engine
  // ==========================================================================
  function isAdActive() {
    const player = document.querySelector('.html5-video-player');
    return player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  }

  // Called on every player state change, even when auto-skip is off, so that
  // disabling it mid-ad still restores audio and speed
  function handleAds() {
    const video = document.querySelector('video');
    if (!video) return;

    if (autoSkipAds && isAdActive()) {
      if (adTimer === null) {
        // Remember the user's own mute state, and keep checking until the ad
        // ends because the Skip button only appears partway through
        mutedBeforeAd = video.muted;
        adTimer = setInterval(handleAds, AD_CHECK_MS);
      }

      // Mute and speed through the ad
      video.muted = true;
      if (video.playbackRate !== 16.0) {
        video.playbackRate = 16.0;
      }

      const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern');
      if (skipBtn) skipBtn.click();
    } else if (adTimer !== null) {
      // Restore normal playback state after the ad ends (or auto-skip is
      // switched off mid-ad), keeping the mute state the user had before it
      clearInterval(adTimer);
      adTimer = null;
      video.muted = mutedBeforeAd;
      video.playbackRate = targetSpeed;
    }
  }

  // ==========================================================================
  // 4. Auto-Skip Blocklist Filters
  // ==========================================================================
  function checkAutoSkipBlocklist(track) {
    if (skipList.length === 0) return false;

    const shouldSkip = skipList.some(keyword =>
      containsWord(track.title, keyword) || containsWord(track.artist, keyword));

    if (shouldSkip) {
      ListeningHistory.blocked();
      skipTrack();
      return true;
    }

    return false;
  }

  // Letters and digits of languages that put spaces between words. In the
  // others, a word can't be told apart from the text around it.
  const WORD_CHAR = '[[\\p{L}\\p{M}\\p{N}]--[\\p{scx=Han}\\p{scx=Hira}\\p{scx=Kana}\\p{scx=Thai}\\p{scx=Lao}\\p{scx=Khmr}\\p{scx=Mymr}]]';

  // Whole words only, so that "live" doesn't match "Alive" or "Oliver"
  function containsWord(text, words) {
    const query = words.normalize().toLowerCase().trim();
    if (!query) return false;

    const startsInWord = new RegExp(`^${WORD_CHAR}`, 'v').test(query);
    const endsInWord = new RegExp(`${WORD_CHAR}$`, 'v').test(query);
    const literal = query.replace(/[^\p{L}\p{M}\p{N}\s]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`);
    return new RegExp(
      (startsInWord ? `(?<!${WORD_CHAR})` : '') + literal + (endsInWord ? `(?!${WORD_CHAR})` : ''), 'v'
    ).test((text || '').normalize().toLowerCase());
  }

  function skipTrack() {
    // Direct selector skip click
    let nextBtn = document.querySelector('ytmusic-player-bar .next-button');
    if (nextBtn) {
      nextBtn.click();
      return;
    }
    
    // Fallback: search all buttons containing "next" labels
    const buttons = document.querySelectorAll('ytmusic-player-bar button, ytmusic-player-bar tp-yt-paper-icon-button');
    const found = Array.from(buttons).find(btn => {
      const title = (btn.getAttribute('title') || '').toLowerCase();
      const label = (btn.getAttribute('aria-label') || '').toLowerCase();
      return title.includes('next') || label.includes('next');
    });

    if (found) {
      found.click();
    } else {
      // Hotkey override (Shift + N)
      const event = new KeyboardEvent('keydown', {
        key: 'N',
        code: 'KeyN',
        shiftKey: true,
        bubbles: true
      });
      document.dispatchEvent(event);
    }
  }

  // ==========================================================================
  // 5. Injected Playlist Search Engine
  // ==========================================================================
  function injectPlaylistSearchBar() {
    const shelf = document.querySelector('ytmusic-playlist-shelf-renderer');
    if (!shelf) return;

    const existing = document.getElementById('yt-playlist-search-container');
    if (existing) {
      // YouTube Music can reuse the same shelf when you open another playlist,
      // which would otherwise carry the old search over to it
      if (existing.dataset.page !== location.href) {
        existing.dataset.page = location.href;
        const input = existing.querySelector('input');
        if (input && input.value) {
          input.value = '';
          keepPlaylistFiltered();
        }
      }
      return;
    }

    // Create Search Bar Elements
    const searchContainer = document.createElement('div');
    searchContainer.id = 'yt-playlist-search-container';
    searchContainer.className = 'yt-playlist-search-container';
    searchContainer.dataset.page = location.href;

    // SVG Search Icon
    searchContainer.innerHTML = `
      <svg class="yt-playlist-search-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        <path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
      </svg>
    `;

    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'yt-playlist-search-input';
    input.className = 'yt-playlist-search-input';
    input.placeholder = 'Search this playlist';

    const countSpan = document.createElement('span');
    countSpan.className = 'yt-playlist-search-count';
    
    // Calculate initial count
    const rows = shelf.querySelectorAll('ytmusic-responsive-list-item-renderer');
    countSpan.textContent = trackCount(rows.length);

    searchContainer.appendChild(input);
    searchContainer.appendChild(countSpan);

    // Prepend search bar as first element inside the playlist shelf
    shelf.insertBefore(searchContainer, shelf.firstChild);

    // Event listener for typing
    input.addEventListener('input', () => {
      keepPlaylistFiltered();
    });
  }

  function trackCount(n) {
    return n === 1 ? '1 song' : `${n} songs`;
  }

  // Rows load in bursts while scrolling, so filter at most every 100ms. A pending
  // run is never postponed, or steady row updates could hold it off indefinitely.
  function schedulePlaylistFilter() {
    if (playlistFilterTimer !== null) return;
    playlistFilterTimer = setTimeout(() => {
      playlistFilterTimer = null;
      keepPlaylistFiltered();
    }, 100);
  }

  function keepPlaylistFiltered() {
    const input = document.getElementById('yt-playlist-search-input');
    if (!input) return;

    const query = input.value.toLowerCase().trim();
    const shelf = document.querySelector('ytmusic-playlist-shelf-renderer');
    if (!shelf) return;

    const rows = shelf.querySelectorAll('ytmusic-responsive-list-item-renderer');
    let visibleCount = 0;

    rows.forEach(row => {
      const text = row.textContent.toLowerCase();
      if (text.includes(query)) {
        row.style.display = '';
        visibleCount++;
      } else {
        row.style.display = 'none';
      }
    });

    const counter = shelf.querySelector('.yt-playlist-search-count');
    if (counter) {
      if (query === '') {
        counter.textContent = trackCount(rows.length);
      } else {
        counter.textContent = `${visibleCount} of ${rows.length}`;
      }
    }
  }

  // ==========================================================================
  // 7. Injected Buttons Setup (Player controls bar)
  // ==========================================================================
  function injectSpeedController() {
    const controlsContainer = document.querySelector('ytmusic-player-bar .right-controls-buttons');
    if (!controlsContainer) return;

    if (document.getElementById('yt-speed-control-container')) return;

    const speedContainer = document.createElement('div');
    speedContainer.id = 'yt-speed-control-container';
    speedContainer.className = 'yt-speed-control-container';

    const speedBtn = document.createElement('button');
    speedBtn.id = 'yt-speed-control-btn';
    speedBtn.className = 'yt-speed-control-btn';
    speedBtn.title = 'Playback speed (Alt+↑ / Alt+↓, Alt+0 for 1×)';
    
    const label = document.createElement('span');
    label.className = 'yt-speed-btn-label';
    label.id = 'yt-speed-btn-label';
    label.textContent = `${targetSpeed.toFixed(2)}×`;
    speedBtn.appendChild(label);

    const dropdown = document.createElement('div');
    dropdown.id = 'yt-speed-dropdown';
    dropdown.className = 'yt-speed-dropdown hidden';

    const header = document.createElement('div');
    header.className = 'yt-speed-dropdown-header';
    header.textContent = 'Playback speed';
    dropdown.appendChild(header);

    const presetsGrid = document.createElement('div');
    presetsGrid.className = 'yt-speed-presets';
    
    const speeds = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];
    speeds.forEach(speed => {
      const opt = document.createElement('button');
      opt.className = 'yt-speed-preset-opt';
      opt.textContent = `${speed}×`;
      opt.dataset.speed = speed;
      
      if (Math.abs(speed - targetSpeed) < 0.01) {
        opt.classList.add('active');
      }

      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        updatePlaybackSpeed(speed);
      });

      presetsGrid.appendChild(opt);
    });
    dropdown.appendChild(presetsGrid);

    const sliderContainer = document.createElement('div');
    sliderContainer.className = 'yt-speed-slider-container';

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = 'yt-speed-dropdown-slider';
    slider.min = MIN_SPEED;
    slider.max = MAX_SPEED;
    slider.step = SPEED_STEP;
    slider.value = targetSpeed.toFixed(2);

    slider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      updatePlaybackSpeed(val, false);
    });

    const sliderValue = document.createElement('div');
    sliderValue.className = 'yt-speed-slider-value';
    sliderValue.id = 'yt-speed-slider-value';
    sliderValue.textContent = `${targetSpeed.toFixed(2)}×`;

    sliderContainer.appendChild(slider);
    sliderContainer.appendChild(sliderValue);
    dropdown.appendChild(sliderContainer);

    speedContainer.appendChild(speedBtn);
    speedContainer.appendChild(dropdown);

    const volumeControl = controlsContainer.querySelector('#volume-slider') || controlsContainer.querySelector('.volume');
    if (volumeControl) {
      controlsContainer.insertBefore(speedContainer, volumeControl);
    } else {
      controlsContainer.appendChild(speedContainer);
    }

    speedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('hidden');
    });

    updateInjectedUI();
  }

  // Close the dropdown on outside clicks. Registered once (in setupWatchers)
  // and looks the elements up by id, so re-injecting the button after YTM
  // re-renders the player bar doesn't stack listeners holding stale nodes.
  function closeDropdownOnOutsideClick(e) {
    const container = document.getElementById('yt-speed-control-container');
    const dropdown = document.getElementById('yt-speed-dropdown');
    if (container && dropdown && !container.contains(e.target)) {
      dropdown.classList.add('hidden');
    }
  }

  function updatePlaybackSpeed(speed, closeDropdown = true) {
    targetSpeed = parseFloat(speed);
    applySpeed();
    updateInjectedUI();

    saveSpeed();

    if (closeDropdown) {
      const dropdown = document.getElementById('yt-speed-dropdown');
      if (dropdown) dropdown.classList.add('hidden');
    }
  }

  // Alt+Up and Alt+Down change the speed, Alt+0 resets it
  function onShortcut(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isTyping(e)) return;

    let speed;
    if (e.code === 'ArrowUp') speed = targetSpeed + SPEED_STEP;
    else if (e.code === 'ArrowDown') speed = targetSpeed - SPEED_STEP;
    else if (e.code === 'Digit0') speed = 1;
    else return;

    e.preventDefault();
    e.stopImmediatePropagation();
    // Rounded so that repeated steps don't drift
    speed = Math.round(Math.min(Math.max(speed, MIN_SPEED), MAX_SPEED) * 100) / 100;
    if (speed !== targetSpeed) updatePlaybackSpeed(speed, false);
  }

  // Alt with an arrow moves the cursor in text fields on a Mac
  function isTyping(e) {
    const el = e.composedPath()[0];
    return el instanceof HTMLElement
      && (el.isContentEditable || el.matches('textarea, input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"])'));
  }

  // Store the current speed for this song, or as the global speed
  function saveSpeed(onDone) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

    chrome.storage.local.get(['rememberSpeedPerSong', 'songSpeeds', 'rememberSpeed'], (data) => {
      if (data.rememberSpeedPerSong !== false) {
        // Save under the song whose speed is loaded. The player bar can't be
        // trusted here: during an ad it shows the ad's title, and while a song
        // change is settling it can mix the new title with the old artist.
        if (playingSongKey && !songChangePending && !isAdActive()) {
          const songSpeeds = data.songSpeeds || {};
          if (!isDefaultSpeed(targetSpeed)) {
            songSpeeds[playingSongKey] = targetSpeed;
            chrome.storage.local.set({ songSpeeds });
          } else if (songSpeeds[playingSongKey] !== undefined) {
            // 1x is what a song without a saved speed plays at
            delete songSpeeds[playingSongKey];
            ownRemovals++;
            chrome.storage.local.set({ songSpeeds });
          }
        }
      } else if (data.rememberSpeed === true) {
        chrome.storage.local.set({ preferredSpeed: targetSpeed });
      }
      if (onDone) onDone();
    });
  }

  function updateInjectedUI() {
    const label = document.getElementById('yt-speed-btn-label');
    const speedBtn = document.getElementById('yt-speed-control-btn');
    const dropdownSlider = document.getElementById('yt-speed-dropdown-slider');
    const sliderValue = document.getElementById('yt-speed-slider-value');

    if (label) {
      label.textContent = `${targetSpeed.toFixed(2)}×`;
    }

    if (speedBtn) {
      if (Math.abs(targetSpeed - 1.00) > 0.01) {
        speedBtn.classList.add('active-speed');
      } else {
        speedBtn.classList.remove('active-speed');
      }
    }

    if (dropdownSlider) {
      dropdownSlider.value = targetSpeed.toFixed(2);
    }

    if (sliderValue) {
      sliderValue.textContent = `${targetSpeed.toFixed(2)}×`;
    }

    const presetButtons = document.querySelectorAll('.yt-speed-preset-opt');
    presetButtons.forEach(btn => {
      const btnSpeed = parseFloat(btn.dataset.speed);
      if (Math.abs(btnSpeed - targetSpeed) < 0.01) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
  }

  // Retrieve track details
  function getTrackInfo() {
    const titleEl = document.querySelector('ytmusic-player-bar .title');
    const bylineEl = document.querySelector('ytmusic-player-bar .byline');
    const artEl = document.querySelector('ytmusic-player-bar img');
    const video = document.querySelector('video');

    let title = 'No song playing';
    let artist = 'Unknown Artist';
    let artUrl = '';
    let isPlaying = false;

    if (titleEl && titleEl.textContent.trim()) {
      title = titleEl.textContent.trim();
    }

    if (bylineEl && bylineEl.textContent.trim()) {
      artist = bylineEl.textContent.trim();
    } else {
      const links = document.querySelectorAll('ytmusic-player-bar a');
      if (links && links.length > 0) {
        artist = links[0].textContent.trim();
      }
    }

    if (artEl) {
      artUrl = artEl.src;
    }

    if (video) {
      isPlaying = !video.paused && !video.ended;
    }

    return { title, artist, artUrl, isPlaying };
  }

  /**
   * Build a stable, normalized song key from track info.
   *
   * YouTube Music's byline can contain extra metadata like "Artist • Album", 
   * "Artist1, Artist2 • Year", etc. This makes the raw byline text an 
   * unreliable key that differs across page loads.
   *
   * We normalize by taking only the text before the first "•" or "·" separator,
   * giving us just the primary artist name.
   */
  function getSongKey(track) {
    const title = track.title || 'Unknown';
    return `${title} - ${primaryArtist(track)}`;
  }

  // The part of the byline before the first bullet separator
  function primaryArtist(track) {
    return (track.artist || 'Unknown Artist').split(/\s*[•·]\s*/)[0].trim();
  }

  // ==========================================================================
  // 8. Runtime Messaging listener (Coordinates with popup)
  // ==========================================================================
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'GET_STATUS') {
        sendResponse({
          speed: targetSpeed,
          speedReady: speedReady,
          trackInfo: getTrackInfo()
        });
      } else if (message.action === 'SET_SPEED') {
        targetSpeed = parseFloat(message.speed);
        applySpeed();
        updateInjectedUI();
        saveSpeed(() => sendResponse({ success: true, speed: targetSpeed }));
      } else if (message.action === 'SET_SETTINGS') {
        if (message.rememberSpeedPerSong !== undefined) {
          rememberSpeedPerSong = message.rememberSpeedPerSong;
        }
        if (message.rememberSpeedGlobally !== undefined) {
          rememberSpeedGlobally = message.rememberSpeedGlobally;
        }
        if (message.autoSkipAds !== undefined) {
          autoSkipAds = message.autoSkipAds;
        }
        // Auto-skip may have been switched on or off during an ad
        handleAds();

        // Reload track speed based on updated settings
        if (playingSongKey) loadTrackSpeed(playingSongKey);

        sendResponse({ success: true });
      } else if (message.action === 'SET_SKIP_LIST') {
        if (message.skipList !== undefined) {
          skipList = message.skipList;
        }
        // A word added for the song that's playing now should skip it too
        if (playingSongKey && !songChangePending && !isAdActive()) {
          checkAutoSkipBlocklist(getTrackInfo());
        }
        sendResponse({ success: true });
      }
      return true;
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.keepPitch) return;
      keepPitch = changes.keepPitch.newValue !== false;
      applyPitch();
    });
  }

  // When the playing song's saved speed is removed in the popup, go back to 1.00x
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.songSpeeds || !rememberSpeedPerSong) return;

      const before = changes.songSpeeds.oldValue || {};
      const after = changes.songSpeeds.newValue || {};
      if (before[playingSongKey] !== undefined && after[playingSongKey] === undefined) {
        // Removed because it was set to 1x here. The speed is already right,
        // and may have moved on if the slider is being dragged.
        if (ownRemovals > 0) {
          ownRemovals--;
          return;
        }
        loadTrackSpeed(playingSongKey);
      }
    });
  }

  // Initialize
  loadSettingsAndSetup();
})();
