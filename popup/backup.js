// Backup files: saved speeds, skip words and settings as JSON. The listening
// history isn't included, it has downloads of its own.
var Backup = (() => {
  const TYPE = 'yt-music-speed-backup';
  const VERSION = 1;
  const MIN_SPEED = 0.25;
  const MAX_SPEED = 4;

  const SWITCHES = ['rememberSpeedPerSong', 'rememberSpeed', 'autoSkipAds', 'keepPitch'];
  const KEYS = ['songSpeeds', 'skipList', 'preferredSpeed', ...SWITCHES];

  // data is what's in storage under KEYS
  function toText(data) {
    return JSON.stringify({ type: TYPE, v: VERSION, exportedAt: new Date().toISOString(), ...data }, null, 2);
  }

  // Returns the usable parts of a backup, under the same keys as in storage.
  // Throws an error with a message for the user if it isn't one.
  function parse(text) {
    let file = null;
    try { file = JSON.parse(text); } catch (e) { /* refused below */ }
    if (!file || file.type !== TYPE) throw new Error('That isn’t a backup from this extension.');
    if (file.v > VERSION) throw new Error('This backup is from a newer version. Update the extension first.');

    const data = {};
    if (isObject(file.songSpeeds)) data.songSpeeds = validSpeeds(file.songSpeeds);
    if (Array.isArray(file.skipList)) {
      data.skipList = addWords([], file.skipList.filter(word => typeof word === 'string'));
    }
    if (isSpeed(file.preferredSpeed)) data.preferredSpeed = file.preferredSpeed;
    SWITCHES.forEach(key => { if (typeof file[key] === 'boolean') data[key] = file[key]; });
    return data;
  }

  // Adds a parsed backup to what's in storage. The backup wins where both
  // have a value.
  function merge(current, backup) {
    const merged = { ...backup };
    if (backup.songSpeeds) merged.songSpeeds = { ...current.songSpeeds, ...backup.songSpeeds };
    if (backup.skipList) merged.skipList = addWords(current.skipList || [], backup.skipList);
    return merged;
  }

  // Like adding them in the popup: no blanks, and no repeats in another case
  function addWords(list, words) {
    const all = [...list];
    words.map(word => word.trim()).forEach(word => {
      if (word && !all.some(item => item.toLowerCase() === word.toLowerCase())) all.push(word);
    });
    return all;
  }

  function validSpeeds(speeds) {
    return Object.fromEntries(Object.entries(speeds).filter(([, speed]) => isSpeed(speed) && speed !== 1));
  }

  function isSpeed(value) {
    return typeof value === 'number' && value >= MIN_SPEED && value <= MAX_SPEED;
  }

  function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  return { KEYS, toText, parse, merge };
})();
