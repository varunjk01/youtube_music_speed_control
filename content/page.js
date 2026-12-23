// Runs in YouTube Music's own page context (see "world" in the manifest),
// because the player's getVideoData() isn't reachable from a content script.
// content.js asks with one event and gets the answer in another, synchronously.
document.addEventListener('yt-speed-playlist-request', () => {
  let id = '';
  try {
    id = document.getElementById('movie_player').getVideoData().list || '';
  } catch (e) {
    // Player not ready, or changed by YouTube Music
  }
  document.dispatchEvent(new CustomEvent('yt-speed-playlist-response', { detail: id }));
});
