'use strict';
// Free Iranian films that the distributor IMVBox publishes on its own YouTube channel.
// The lists are YouTube's public feeds. Films play in YouTube's own player, inside the page in player/.
const Films = (() => {
  // An app on the TV has no web address and YouTube refuses to play there, so player/ has to be
  // online. Its address goes here. Without it the TV doesn't show the Films page.
  const PLAYER_ONLINE = '';
  const PLAYER = PLAYER_ONLINE || (location.protocol === 'http:' ? new URL('player/', location.href).href : '');
  const FEEDS = ['channel_id=UCBSjOb37Sw9zRT9TaKz8xUg',
    ...['Y24Cibr-bCn4dSoFRJ57f4D', 'Y1sz5DVvNDGUq3huSyAJ91J', 'Y0tUr-FB0GTGcFpWHbVeltq', 'Y0IUdHZwOZjJHrAdtAJINfx', 'Y0JGCG4z3uFceymJJyW29js', 'Y3j7a6xtmWgKjAsB_nFXBQ3', 'Y2bHcd_m0AfLECNtN5GJ2GW', 'Y2b-y5UFFUB7S8QT6zPkXje', 'Y3u4J3oUG5FR7IeCUvanRUQ', 'Y1VMh-O6Rvn6_ubF1L2Lwzw', 'Y1OECQQP9iLOpONJaYUkx67']
      .map((k) => `playlist_id=PLQBd4_hM_8${k}`)];
  const persian = /[\u0600-\u06FF]/;

  function readEntry(e) {
    const text = (name) => e.getElementsByTagName(name)[0]?.textContent || '';
    const title = text('title'), parts = title.split('|').map((p) => p.trim()).filter(Boolean);
    const tidy = (s) => s.replace(/^[►*\s]+/, '').replace(/^Iranian Film\s+/i, '').replace(/\s*\([^)]*\)?\s*$/, '').trim();
    const en = tidy(parts.find((p) => !persian.test(p) && !/subtitle/i.test(p)) || '');
    const fa = tidy(parts.find((p) => persian.test(p)) || '').replace(/^فیلم ایرانی\s+/, '').replace(/\s+فیلم$/, '');
    const film = en && !/members only|trailer/i.test(title); // clips have no English title
    return { film, id: text('yt:videoId'), en, fa, date: text('published'), views: Number(e.getElementsByTagName('media:statistics')[0]?.getAttribute('views') || 0) };
  }
  let ready = null;
  function load() {
    ready ||= Promise.allSettled(FEEDS.map(async (q) => {
      const r = await fetch(`https://www.youtube.com/feeds/videos.xml?${q}`);
      if (!r.ok) throw new Error(String(r.status));
      return [...new DOMParser().parseFromString(await r.text(), 'text/xml').getElementsByTagName('entry')].map(readEntry);
    })).then((all) => {
      const films = new Map();
      for (const r of all) if (r.status === 'fulfilled') for (const f of r.value) if (f.id && f.film && !films.has(f.id)) films.set(f.id, f);
      if (!films.size) { ready = null; throw new Error('no films'); }
      return [...films.values()];
    });
    return ready;
  }
  return { available: Boolean(PLAYER), load, address: (id, from) => `${PLAYER}?v=${id}&t=${Math.floor(from || 0)}` };
})();
