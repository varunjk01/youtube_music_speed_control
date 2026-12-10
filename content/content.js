// YT Music Speed Control & Smart Controls - Content Script

(function () {
  // Speed preferences
  let targetSpeed = 1.00;
  let rememberSpeedPerSong = true;
  let rememberSpeedGlobally = false;
  
  // Audio enhancements settings
  let autoSkipAds = true;
  let skipList = [];

  // Active track tracking states
  let playingSongKey = '';
  let currentVideoElement = null;
  let injectionObserver = null;

  let lastAdState = false;
  // Whether the video was already muted when the ad started, restored afterwards
  let mutedBeforeAd = false;

  // Flag: true once loadTrackSpeed() has completed for the current track
  let speedReady = false;

  // YouTube Music can update the title before the byline when a track changes,
  // so a key read at that instant mixes the new title with the old artist.
  // A detected change is committed only after the player bar has settled.
  const SONG_CHANGE_SETTLE_MS = 400;
  let songChangePending = false;

  // Initialize
  loadSettingsAndSetup();

  // 1. Load preferences from local storage and trigger loops
  function loadSettingsAndSetup() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([
        'preferredSpeed', 
        'rememberSpeed', 
        'rememberSpeedPerSong',
        'autoSkipAds',
        'skipList'
      ], (data) => {
        rememberSpeedPerSong = data.rememberSpeedPerSong !== false;
        rememberSpeedGlobally = data.rememberSpeed === true;
        autoSkipAds = data.autoSkipAds !== false;
        skipList = data.skipList || [];

        setupLoops();
        setupUIObservers();
      });
    } else {
      setupLoops();
      setupUIObservers();
    }
  }

  // 2. Setup periodic loops (poller)
  function setupLoops() {
    // A fast 500ms loop for responsive events (ads, transitions, and loops)
    setInterval(() => {
      const video = document.querySelector('video');

      // Handle Ads skipping (requires immediate reaction). Called even when
      // auto-skip is off so that disabling it mid-ad still restores audio/speed.
      handleAds(video);
    }, 500);

    // A standard 1000ms loop for DOM injection, track change checks, and search filtering
    setInterval(() => {
      const video = document.querySelector('video');

      // Bind listeners if a new video element is detected
      if (video && video !== currentVideoElement) {
        console.log('[YT Speed Controller] New video player element detected!');
        currentVideoElement = video;
        
        // Remove old listeners to prevent leaks
        video.removeEventListener('ratechange', onRateChange);
        
        // Bind event listeners
        video.addEventListener('ratechange', onRateChange);
        
        // NOTE: Do NOT call applySpeed() here directly — loadTrackSpeed (async)
        // will apply the correct speed once storage is read. Calling it here
        // would briefly force 1.00x before the stored speed is retrieved.
      }

      // Track active song change events (poller backup/fallback)
      const track = getTrackInfo();
      if (!songChangePending && track.title !== 'No song playing' && getSongKey(track) !== playingSongKey) {
        songChangePending = true;
        speedReady = false; // Mark speed as not yet loaded for new track
        setTimeout(commitSongChange, SONG_CHANGE_SETTLE_MS);
      }

      // Keep speed locked (overriding YouTube Music adjustments)
      if (video && !isAdActive() && speedReady && Math.abs(video.playbackRate - targetSpeed) > 0.01) {
        applySpeed();
      }

      // Inject Playlist Search Bar if on playlist views
      injectPlaylistSearchBar();

      // Ensure newly loaded tracks in dynamic playlists are filtered
      keepPlaylistFiltered();
    }, 1000);
  }

  // Re-read the player bar once it has settled and commit the song change
  function commitSongChange() {
    songChangePending = false;
    const track = getTrackInfo();
    const songKey = getSongKey(track);

    if (track.title === 'No song playing' || songKey === playingSongKey) {
      // The change was transient: the previously loaded speed still applies
      speedReady = playingSongKey !== '';
      return;
    }

    playingSongKey = songKey;
    console.log(`[YT Speed Controller] Song transition detected (poller): ${songKey}`);

    // Trigger Auto-Skip blocklist check
    checkAutoSkipBlocklist(track);

    // Always load the speed, even after a skip attempt: if skipping failed
    // (e.g. last track in the queue) this track still needs its speed, and
    // if it succeeded the next track's load simply replaces it.
    loadTrackSpeed(songKey);
  }

  // Native playback rate change interceptor
  function onRateChange(e) {
    const video = e.target;
    if (video && !isAdActive() && Math.abs(video.playbackRate - targetSpeed) > 0.01) {
      applySpeed();
    }
  }

  // No-op for audio events (Web Audio bypass)

  function applySpeed() {
    const video = document.querySelector('video');
    if (video && !isAdActive()) {
      video.playbackRate = targetSpeed;
    }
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
          console.log(`[YT Speed Controller] Loaded per-song speed for "${songKey}": ${targetSpeed}x`);
        } else {
          // No saved speed for this song — reset to 1.00
          targetSpeed = 1.00;
          console.log(`[YT Speed Controller] No saved speed for "${songKey}", defaulting to 1.00x`);
        }
      } else if (rememberSpeedGlobally && data.preferredSpeed !== undefined) {
        // Global lock mode: use the globally locked speed
        targetSpeed = parseFloat(data.preferredSpeed);
        console.log(`[YT Speed Controller] Applying global locked speed: ${targetSpeed}x`);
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

  function handleAds(video) {
    if (!video) return;

    const adPlaying = autoSkipAds && isAdActive();

    if (adPlaying) {
      // 1. Mute ad audio instantly, remembering the user's own mute state
      if (!lastAdState) {
        mutedBeforeAd = video.muted;
      }
      video.muted = true;
      
      // 2. Maximize speed to zoom through ad
      if (video.playbackRate !== 16.0) {
        video.playbackRate = 16.0;
        console.log('[YT Speed Controller] Ad detected! Accelerating playback to 16x (Muted).');
      }

      // 3. Trigger programmatic click on Skip buttons
      const skipBtn = document.querySelector('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern');
      if (skipBtn) {
        console.log('[YT Speed Controller] Native Skip Ad button visible. Clicking...');
        skipBtn.click();
      }

      lastAdState = true;
    } else if (lastAdState) {
      // Restore normal playback state after the ad ends (or auto-skip is
      // switched off mid-ad), keeping the mute state the user had before it
      console.log('[YT Speed Controller] Ad finished. Restoring track audio and speed.');
      video.muted = mutedBeforeAd;
      video.playbackRate = targetSpeed;
      lastAdState = false;
    }
  }

  // ==========================================================================
  // 4. Auto-Skip Blocklist Filters
  // ==========================================================================
  function checkAutoSkipBlocklist(track) {
    if (skipList.length === 0) return false;

    const title = (track.title || '').toLowerCase();
    const artist = (track.artist || '').toLowerCase();

    const shouldSkip = skipList.some(keyword => {
      const query = keyword.toLowerCase().trim();
      if (!query) return false;
      return title.includes(query) || artist.includes(query);
    });

    if (shouldSkip) {
      console.log(`[YT Speed Controller] Track matched auto-skip filter! Skipping: "${track.title}" by "${track.artist}"`);
      skipTrack();
      return true;
    }

    return false;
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

    // Skip if search bar already exists
    if (document.getElementById('yt-playlist-search-container')) return;

    console.log('[YT Speed Controller] Injecting Search Bar into playlist shelf...');

    // Create Search Bar Elements
    const searchContainer = document.createElement('div');
    searchContainer.id = 'yt-playlist-search-container';
    searchContainer.className = 'yt-playlist-search-container';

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
    input.placeholder = 'Search song or artist in playlist...';

    const countSpan = document.createElement('span');
    countSpan.className = 'yt-playlist-search-count';
    
    // Calculate initial count
    const rows = shelf.querySelectorAll('ytmusic-responsive-list-item-renderer');
    countSpan.textContent = `${rows.length} tracks`;

    searchContainer.appendChild(input);
    searchContainer.appendChild(countSpan);

    // Prepend search bar as first element inside the playlist shelf
    shelf.insertBefore(searchContainer, shelf.firstChild);

    // Event listener for typing
    input.addEventListener('input', () => {
      keepPlaylistFiltered();
    });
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
        counter.textContent = `${rows.length} tracks`;
      } else {
        counter.textContent = `Found ${visibleCount} of ${rows.length}`;
      }
    }
  }

  // 6. Web Audio API removed

  // ==========================================================================
  // 7. Injected Buttons Setup (Player controls bar)
  // ==========================================================================
  function setupUIObservers() {
    document.addEventListener('click', closeDropdownOnOutsideClick);
    injectSpeedController();

    if (injectionObserver) injectionObserver.disconnect();
    
    injectionObserver = new MutationObserver(() => {
      injectSpeedController();
    });

    injectionObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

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
    speedBtn.title = 'Adjust playback speed';
    
    const label = document.createElement('span');
    label.className = 'yt-speed-btn-label';
    label.id = 'yt-speed-btn-label';
    label.textContent = `${targetSpeed.toFixed(2)}x`;
    speedBtn.appendChild(label);

    const dropdown = document.createElement('div');
    dropdown.id = 'yt-speed-dropdown';
    dropdown.className = 'yt-speed-dropdown hidden';

    const header = document.createElement('div');
    header.className = 'yt-speed-dropdown-header';
    header.textContent = 'Playback Speed';
    dropdown.appendChild(header);

    const presetsGrid = document.createElement('div');
    presetsGrid.className = 'yt-speed-presets';
    
    const speeds = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0];
    speeds.forEach(speed => {
      const opt = document.createElement('button');
      opt.className = 'yt-speed-preset-opt';
      opt.textContent = speed === 1.0 ? 'Normal' : `${speed}x`;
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
    slider.min = '0.25';
    slider.max = '4.00';
    slider.step = '0.05';
    slider.value = targetSpeed.toFixed(2);

    slider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      updatePlaybackSpeed(val, false);
    });

    const sliderValue = document.createElement('div');
    sliderValue.className = 'yt-speed-slider-value';
    sliderValue.id = 'yt-speed-slider-value';
    sliderValue.textContent = `${targetSpeed.toFixed(2)}x`;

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

  // Close the dropdown on outside clicks. Registered once (in setupUIObservers)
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

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['rememberSpeedPerSong', 'songSpeeds', 'rememberSpeed'], (data) => {
        const perSong = data.rememberSpeedPerSong !== false;
        const globally = data.rememberSpeed === true;
        if (perSong) {
          const songSpeeds = data.songSpeeds || {};
          const track = getTrackInfo();
          const songKey = getSongKey(track);
          if (track.title !== 'No song playing') {
            songSpeeds[songKey] = targetSpeed;
            chrome.storage.local.set({ songSpeeds: songSpeeds });
          }
        } else if (globally) {
          chrome.storage.local.set({ preferredSpeed: targetSpeed });
        }
      });
    }

    if (closeDropdown) {
      const dropdown = document.getElementById('yt-speed-dropdown');
      if (dropdown) dropdown.classList.add('hidden');
    }
  }

  function updateInjectedUI() {
    const label = document.getElementById('yt-speed-btn-label');
    const speedBtn = document.getElementById('yt-speed-control-btn');
    const dropdownSlider = document.getElementById('yt-speed-dropdown-slider');
    const sliderValue = document.getElementById('yt-speed-slider-value');

    if (label) {
      label.textContent = `${targetSpeed.toFixed(2)}x`;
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
      sliderValue.textContent = `${targetSpeed.toFixed(2)}x`;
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
    // Take only the primary artist (part before the first bullet separator)
    const primaryArtist = (track.artist || 'Unknown Artist')
      .split(/\s*[•·]\s*/)[0]
      .trim();
    return `${title} - ${primaryArtist}`;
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
        
        chrome.storage.local.get(['rememberSpeedPerSong', 'songSpeeds', 'rememberSpeed'], (data) => {
          const perSong = data.rememberSpeedPerSong !== false;
          const globally = data.rememberSpeed === true;
          if (perSong) {
            const songSpeeds = data.songSpeeds || {};
            const track = getTrackInfo();
            const songKey = getSongKey(track);
            if (track.title !== 'No song playing') {
              songSpeeds[songKey] = targetSpeed;
              chrome.storage.local.set({ songSpeeds: songSpeeds });
            }
          } else if (globally) {
            chrome.storage.local.set({ preferredSpeed: targetSpeed });
          }
          sendResponse({ success: true, speed: targetSpeed });
        });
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
        // Normalizer and Crossfade properties ignored in clean version
        
        // Reload track speed based on updated settings. Must use the same
        // normalized key the speeds are saved under, or the lookup misses and
        // the current song resets to 1.00x.
        loadTrackSpeed(getSongKey(getTrackInfo()));
        
        sendResponse({ success: true });
      } else if (message.action === 'SET_SKIP_LIST') {
        if (message.skipList !== undefined) {
          skipList = message.skipList;
        }
        sendResponse({ success: true });
      }
      return true;
    });
  }
})();
