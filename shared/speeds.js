// The rule for which saved speed a song plays at, used by the content script
// and the popup. All three maps are in chrome.storage.local:
//   songSpeeds      { "Title - Artist": speed }
//   artistSpeeds    { "Artist": speed }
//   playlistSpeeds  { playlistId: { speed, name } }
var SavedSpeeds = (() => {
  const KEYS = ['songSpeeds', 'artistSpeeds', 'playlistSpeeds'];

  // Names come from YouTube Music, so one could be "constructor"
  const get = (map, key) => (map && Object.hasOwn(map, key) ? map[key] : undefined);

  // song is { key, artists, playlistId }. The song's own speed comes first,
  // then its playlist's, then its artist's.
  function forSong(data, song) {
    return get(data.songSpeeds, song.key) ?? withoutOwn(data, song);
  }

  // What the song would play at if it had no speed of its own
  function withoutOwn(data, song) {
    const artist = song.artists.find(name => get(data.artistSpeeds, name) !== undefined);
    return get(data.playlistSpeeds, song.playlistId)?.speed ?? get(data.artistSpeeds, artist) ?? 1;
  }

  // Returns songSpeeds with the song's speed changed. 1x is only stored if the
  // song would play at another speed without it.
  function withSong(data, song, speed) {
    const songSpeeds = { ...data.songSpeeds };
    if (speed === 1 && withoutOwn(data, song) === 1) delete songSpeeds[song.key];
    else songSpeeds[song.key] = speed;
    return songSpeeds;
  }

  return { KEYS, get, forSong, withoutOwn, withSong };
})();
