document.addEventListener('DOMContentLoaded', () => {
  // Tab Navigation Elements
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  const statusDot = document.getElementById('status-dot');
  
  // Speed Card Elements
  const trackTitle = document.getElementById('track-title');
  const trackArtist = document.getElementById('track-artist');
  const albumArt = document.getElementById('album-art');
  const playingBars = document.getElementById('playing-bars');
  
  const speedSlider = document.getElementById('speed-slider');
  const speedVal = document.getElementById('speed-val');
  const presetBtns = document.querySelectorAll('.preset-btn');
  
  // Preferences Checkboxes
  const rememberPerSongCheckbox = document.getElementById('remember-speed-per-song');
  const rememberGloballyCheckbox = document.getElementById('remember-speed-globally');
  
  // Audio Enhancement Checkboxes
  const autoSkipAdsCheckbox = document.getElementById('auto-skip-ads');
  
  // Auto-Skip Filters Elements
  const skipInput = document.getElementById('skip-input');
  const skipAddBtn = document.getElementById('skip-add-btn');
  const skipTagsContainer = document.getElementById('skip-tags-container');
  const toastMessage = document.getElementById('toast-message');

  let activeTabId = null;
  let pollInterval = null;
  let skipList = [];

  // Initialize
  initTabs();
  checkConnection();
  loadSavedSettings();

  // 1. Tab Navigation Setup
  function initTabs() {
    tabButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        
        tabButtons.forEach(b => b.classList.remove('active'));
        tabPanes.forEach(p => p.classList.remove('active'));
        
        btn.classList.add('active');
        document.getElementById(targetTab).classList.add('active');
      });
    });

    // Add keydown listener to input for "Enter" key
    skipInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        handleAddSkipFilter();
      }
    });

    skipAddBtn.addEventListener('click', handleAddSkipFilter);
  }

  // 2. Load Saved Settings (from chrome.storage.local)
  function loadSavedSettings() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([
        'preferredSpeed', 
        'rememberSpeed', 
        'rememberSpeedPerSong',
        'autoSkipAds',
        'skipList'
      ], (data) => {
        // A. Speed Preferences
        const perSong = data.rememberSpeedPerSong !== false; // default to true
        const globally = data.rememberSpeed === true;
        rememberPerSongCheckbox.checked = perSong;
        rememberGloballyCheckbox.checked = globally;

        if (globally && data.preferredSpeed !== undefined) {
          updateSpeedUI(data.preferredSpeed, false);
        }

        // B. Audio Enhancements
        autoSkipAdsCheckbox.checked = data.autoSkipAds !== false; // default to true

        // C. Skip list
        skipList = data.skipList || [];
        renderSkipTags();
      });
    }
  }

  // 3. Connect to YouTube Music Content Script
  function checkConnection() {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      updateStatusUI('disconnected');
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (activeTab && activeTab.url && activeTab.url.includes('music.youtube.com')) {
        activeTabId = activeTab.id;
        updateStatusUI('connected');
        
        // Initial status pull
        pullStatusFromContentScript();
        
        // Start polling for active track updates
        startPolling();
      } else {
        updateStatusUI('disconnected');
        trackTitle.textContent = 'Not on YouTube Music';
        trackArtist.textContent = 'Please open music.youtube.com';
      }
    });
  }

  function updateStatusUI(status) {
    statusDot.className = 'status-indicator ' + status;
    if (status === 'connected') {
      statusDot.title = 'Connected to YouTube Music';
    } else if (status === 'idle') {
      statusDot.title = 'Connected but Player Idle';
    } else {
      statusDot.title = 'No active YouTube Music tab';
    }
  }

  // 4. Polling Active Song Status
  function pullStatusFromContentScript() {
    if (!activeTabId) return;

    chrome.tabs.sendMessage(activeTabId, { action: 'GET_STATUS' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        updateStatusUI('idle');
        return;
      }

      updateStatusUI('connected');
      
      // Update Speed UI only after content script has finished loading the
      // stored speed (speedReady=true). This prevents the popup from briefly
      // showing 1.00x during the async chrome.storage read window.
      if (response.speed && response.speedReady && !rememberGloballyCheckbox.checked) {
        updateSpeedUI(response.speed, false);
      }

      // Update Active Track Display
      if (response.trackInfo) {
        const info = response.trackInfo;
        if (info.title && info.title !== 'No song playing') {
          trackTitle.textContent = info.title;
          trackArtist.textContent = info.artist || 'Unknown Artist';
          if (info.artUrl) {
            albumArt.src = info.artUrl;
          }
          
          if (info.isPlaying) {
            playingBars.classList.add('active');
          } else {
            playingBars.classList.remove('active');
          }
        } else {
          trackTitle.textContent = 'No song playing';
          trackArtist.textContent = 'Play a track on YT Music';
          playingBars.classList.remove('active');
        }
      }
    });
  }

  function startPolling() {
    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(pullStatusFromContentScript, 1000);
  }

  // 5. Speed Adjustment Actions
  speedSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    updateSpeedUI(val, true);
  });

  presetBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const speed = parseFloat(btn.getAttribute('data-speed'));
      updateSpeedUI(speed, true);
    });
  });

  // 6. Settings Checkbox Handlers
  rememberPerSongCheckbox.addEventListener('change', () => {
    if (rememberPerSongCheckbox.checked) {
      rememberGloballyCheckbox.checked = false;
    }
    saveSettings();
  });

  rememberGloballyCheckbox.addEventListener('change', () => {
    if (rememberGloballyCheckbox.checked) {
      rememberPerSongCheckbox.checked = false;
    }
    saveSettings();
  });

  // Audio Enhancements Checkbox Handlers
  autoSkipAdsCheckbox.addEventListener('change', saveSettings);

  function saveSettings() {
    const perSong = rememberPerSongCheckbox.checked;
    const globally = rememberGloballyCheckbox.checked;
    const skipAds = autoSkipAdsCheckbox.checked;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        rememberSpeedPerSong: perSong,
        rememberSpeed: globally,
        autoSkipAds: skipAds
      }, () => {
        // Send settings update message to content script
        if (activeTabId) {
          chrome.tabs.sendMessage(activeTabId, {
            action: 'SET_SETTINGS',
            rememberSpeedPerSong: perSong,
            rememberSpeedGlobally: globally,
            autoSkipAds: skipAds
          });
        }
      });
    }
  }

  // Update Speed Slider and Text Display
  function updateSpeedUI(speed, notifyContentScript = false) {
    const formattedSpeed = parseFloat(speed).toFixed(2);
    speedVal.textContent = formattedSpeed;
    speedSlider.value = formattedSpeed;

    presetBtns.forEach(btn => {
      const btnSpeed = parseFloat(btn.getAttribute('data-speed')).toFixed(2);
      if (btnSpeed === formattedSpeed) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    if (notifyContentScript && activeTabId) {
      chrome.tabs.sendMessage(activeTabId, { 
        action: 'SET_SPEED', 
        speed: parseFloat(formattedSpeed) 
      });
    }
  }

  // ==========================================================================
  // 7. Auto-Skip Blocklist Manager
  // ==========================================================================
  function handleAddSkipFilter() {
    const val = skipInput.value.trim();
    if (!val) return;

    if (skipList.some(item => item.toLowerCase() === val.toLowerCase())) {
      showToast('Filter keyword already exists!');
      return;
    }

    skipList.push(val);
    skipInput.value = '';

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ skipList: skipList }, () => {
        renderSkipTags();
        showToast(`Filter added: "${val}"`);
        notifyContentScriptOfSkipList();
      });
    } else {
      renderSkipTags();
    }
  }

  function renderSkipTags() {
    skipTagsContainer.innerHTML = '';
    
    if (skipList.length === 0) {
      skipTagsContainer.innerHTML = `<span class="no-skips-msg">No skip filters active. Add filters above.</span>`;
      return;
    }

    skipList.forEach((item, index) => {
      const badge = document.createElement('span');
      badge.className = 'skip-tag';
      badge.textContent = item;

      const removeBtn = document.createElement('span');
      removeBtn.className = 'skip-tag-remove';
      removeBtn.innerHTML = '&times;';
      
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeSkipFilter(index);
      });

      badge.appendChild(removeBtn);
      skipTagsContainer.appendChild(badge);
    });
  }

  function removeSkipFilter(index) {
    const removedItem = skipList[index];
    skipList.splice(index, 1);

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ skipList: skipList }, () => {
        renderSkipTags();
        showToast(`Filter removed: "${removedItem}"`);
        notifyContentScriptOfSkipList();
      });
    } else {
      renderSkipTags();
    }
  }

  function notifyContentScriptOfSkipList() {
    if (activeTabId) {
      chrome.tabs.sendMessage(activeTabId, {
        action: 'SET_SKIP_LIST',
        skipList: skipList
      });
    }
  }

  // Show a toast message success popup
  function showToast(message) {
    toastMessage.textContent = message;
    toastMessage.classList.remove('hidden');
    
    setTimeout(() => {
      toastMessage.classList.add('hidden');
    }, 2000);
  }

  // Cleanup intervals on popup close
  window.addEventListener('unload', () => {
    if (pollInterval) clearInterval(pollInterval);
  });
});
