// Works out listening stats from the plays in the history. The fields of a
// play are described in docs/listening-history.md.
var Stats = (() => {
  const TOP = 5;
  // Leaving a song once can be for any reason, so it takes two to be listed
  const MIN_SKIPS = 2;

  function summarize(plays) {
    const songs = groupBy(plays, p => JSON.stringify([p.title, p.artist]));
    const artists = groupBy(plays, p => p.artist);
    const listenedSec = sum(plays, timeSpent);

    return {
      listenedSec,
      // Estimated, as a play only has the speed it ended at
      savedSec: sum(plays, p => p.listenedSec) - listenedSec,
      songs: top(songs, group => group.length, group => sum(group, timeSpent)),
      artists: top(artists, group => sum(group, timeSpent)),
      skipped: top(songs, group => group.filter(isSkip).length).filter(entry => entry.value >= MIN_SKIPS)
    };
  }

  // Real time, so an hour of music at 2x is half an hour
  function timeSpent(play) {
    return play.listenedSec / (play.speed || 1);
  }

  // Another song was started before halfway
  function isSkip(play) {
    return play.endReason === 'changed' && play.listenedSec < play.durationSec / 2;
  }

  // The groups with the highest value, as { title, artist, value }
  function top(groups, valueOf, tieBreaker = () => 0) {
    return groups
      .map(group => ({ title: group[0].title, artist: group[0].artist, value: valueOf(group), tie: tieBreaker(group) }))
      .sort((a, b) => b.value - a.value || b.tie - a.tie)
      .slice(0, TOP);
  }

  function groupBy(plays, keyOf) {
    const groups = new Map();
    plays.forEach(play => {
      const key = keyOf(play);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(play);
    });
    return [...groups.values()];
  }

  function sum(plays, valueOf) {
    return plays.reduce((total, play) => total + valueOf(play), 0);
  }

  return { summarize };
})();
