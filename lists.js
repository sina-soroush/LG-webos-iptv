'use strict';
// Reads a channel list from the internet. The format is M3U, which most TV players use.
// lists/channels.m3u adds four details of its own that other players ignore:
// satellites, height (of the picture), subtitles and name-fa (the Persian name).
const Lists = (() => {
  // The public list for "Auto". A preview on a PC reads the copy in its own folder.
  const ONLINE = 'https://raw.githubusercontent.com/sina-soroush/LG-webos-iptv/main/lists/channels.m3u';
  const AUTO = location.protocol === 'http:' ? new URL('lists/channels.m3u', location.href).href : ONLINE;
  const LIMIT = 1000, WAIT = 20000; // channels, milliseconds
  const KNOWN = new Map(Object.entries({
    News: 'news weather business legislative', Sport: 'sport sports outdoor auto', Music: 'music', Kids: 'kids animation family',
    'Films and series': 'movies movie films series classic comedy', 'Culture and documentary': 'documentary culture science education travel',
    Faith: 'religious', Shopping: 'shop shopping', General: 'general entertainment lifestyle cooking public relax interactive',
  }).flatMap(([g, words]) => words.split(' ').map((w) => [w, g])));
  const problem = (text) => Object.assign(new Error(text), { told: true }); // a message for the viewer
  const languages = new Intl.DisplayNames(['en'], { type: 'language' });

  function typeOf(title = '') { // the usual types get the app's names, other groups keep their own
    const all = title.split(';').map((t) => t.trim()).filter((t) => t && !/^undefined$/i.test(t));
    for (const t of all) { const g = GROUPS.includes(t) ? t : KNOWN.get(t.toLowerCase()); if (g) return g; }
    return (all[0] || 'General').slice(0, 40);
  }
  function languageOf(text = '') {
    let l = text.split(/[;,]/)[0].trim();
    if (/^[a-z]{2,3}$/i.test(l)) l = languages.of(l.toLowerCase());
    if (/^(persian|farsi)$/i.test(l)) return 'Farsi';
    return l ? l[0].toUpperCase() + l.slice(1, 30) : 'Other';
  }
  const items = (text = '') => text.split(',').map((t) => t.trim()).filter(Boolean);

  function parse(text, base) {
    if (/^#EXT-X-(STREAM-INF|TARGETDURATION|MEDIA)/m.test(text)) throw problem('This address is a single channel, not a list of channels.');
    if (!/^#EXTINF/m.test(text)) throw problem('There is no channel list (M3U) at this address.');
    const channels = [], ids = new Set(), urls = new Set();
    let info = null, total = 0;
    for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
      if (line.startsWith('#EXTINF')) {
        const bare = line.replace(/="[^"]*"/g, '');
        info = { name: bare.includes(',') ? bare.slice(bare.indexOf(',') + 1).trim() : '' };
        for (const [, k, v] of line.matchAll(/([\w-]+)="([^"]*)"/g)) info[k.toLowerCase()] = v.trim();
      } else if (info && line.startsWith('#EXTGRP:')) info['group-title'] ||= line.slice(8);
      else if (info && line && !line.startsWith('#')) {
        const d = info; info = null;
        let url; try { url = new URL(line, base); } catch { continue; }
        if (!/^https?:$/.test(url.protocol) || urls.has(line)) continue;
        urls.add(line); total++;
        if (channels.length >= LIMIT) continue;
        const wanted = (d['tvg-id'] || '').replace(/["\\]/g, ''), id = wanted && !ids.has(wanted) ? wanted : url.href; ids.add(id);
        const height = Number(d.height || d.name.match(/\((\d{3,4})[pi]\)/)?.[1] || 0);
        const name = d.name.replace(/\s*\(\d{3,4}[pi]\)/, '').replace(/\s*\[(Geo-blocked|Not 24\/7)\]/gi, '').trim() || d['tvg-name'] || url.hostname;
        const place = (d['tvg-country'] || '').split(/[;,]/)[0].trim().toUpperCase(), subs = items(d.subtitles).filter((s) => /^[a-z]{2}$/.test(s));
        channels.push({
          id, n: name, ...(d['name-fa'] ? { own: d['name-fa'] } : {}), l: languageOf(d['tvg-language']), g: typeOf(d['group-title']), c: /^[A-Z]{2}$/.test(place) ? place : '',
          s: items(d.satellites).filter((s) => SATS.some((x) => x.id === s)), u: /^https?:/.test(line) ? line : url.href, ...(subs.length ? { sub: subs } : {}), ...(height ? { q: height } : {}),
        });
      }
    }
    if (!channels.length) throw problem('This list has no channels that the TV could open.');
    return { channels, total };
  }
  function tidy(typed) { // what people type becomes a full address
    let t = typed.trim(), u;
    if (!/^[a-z][a-z\d+.-]*:\/\//i.test(t)) t = `https://${t}`;
    try { u = new URL(t); } catch { throw problem('This isn’t a complete web address.'); }
    if (!/^https?:$/.test(u.protocol) || !/\.|^localhost$/.test(u.hostname)) throw problem('This isn’t a complete web address.');
    const page = u.hostname === 'github.com' && u.pathname.match(/^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/); // GitHub's page about a file isn't the file
    return page ? `https://raw.githubusercontent.com/${page[1]}/${page[2]}` : u.href;
  }
  async function load(url) {
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), WAIT);
    try {
      const r = await fetch(url, { signal: stop.signal, cache: 'no-cache' });
      if (!r.ok) throw problem(`There is no list at this address (error ${r.status}).`);
      return parse(await r.text(), r.url || url);
    } catch (e) {
      throw e.told ? e : problem(`The list didn’t load. Check the ${url === AUTO ? '' : 'address and the '}internet connection.`);
    } finally { clearTimeout(limit); }
  }
  return { auto: AUTO, parse, tidy, load };
})();
