// Runs in YouTube Music's own page context (see "world" in the manifest),
// because the player's getVideoData() isn't reachable from a content script.
// history.js asks with one event and gets the answer in another, synchronously.
document.addEventListener('yt-speed-video-request', () => {
  let answer = {};
  try {
    const data = document.getElementById('movie_player').getVideoData();
    answer = { videoId: data.video_id || '', list: data.list || '' };
  } catch (e) {
    // Player not ready, or changed by YouTube Music: history.js uses the URL
  }
  document.dispatchEvent(new CustomEvent('yt-speed-video-response', { detail: JSON.stringify(answer) }));
});
