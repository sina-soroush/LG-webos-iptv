'use strict';
// Live subtitles. The TV's player doesn't pass on subtitles of live HLS streams, so the app
// reads the subtitle files of the stream itself and lines them up with the picture.
//
// Three clocks have to meet:
//   place   seconds along the subtitle playlist (sum of the segment lengths)
//   stamp   the time inside the subtitle files
//   video   video.currentTime
// The newest end of the subtitle playlist and the newest end of the video playlist are the same
// moment, which links "place" to "video". Subtitles lie inside their segment, which links
// "stamp" to "place". Both links get more exact with every segment.
const Subtitles = (() => {
  const WRAP = 2 ** 33 / 90000; // MPEG time stamps start again after about 26 hours
  const clock = (s) => s.trim().split(':').reduce((a, p) => a * 60 + Number(p), 0);
  const attr = (line, name) => line.match(new RegExp(`${name}="([^"]*)"`))?.[1];
  const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&(lrm|rlm);/g, '').replace(/&amp;/g, '&').trim();
  const load = async (url, signal) => { const r = await fetch(url, { signal, cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return { url: r.url, text: await r.text() }; };

  function readFile(text) {
    const map = text.match(/X-TIMESTAMP-MAP=(.*)/)?.[1] || '';
    const shift = Number(map.match(/MPEGTS:(\d+)/)?.[1] || 0) / 90000 - clock(map.match(/LOCAL:([\d:.]+)/)?.[1] || '0');
    return text.replace(/\r/g, '').split(/\n{2,}/).flatMap((block) => {
      const lines = block.split('\n'), at = lines.findIndex((l) => l.includes('-->'));
      if (at < 0) return [];
      const [from, to] = lines[at].split('-->').map((t) => clock(t.trim().split(/\s/)[0]) + shift);
      const words = lines.slice(at + 1).map(plain).filter(Boolean).join('\n');
      return words && to > from ? [{ from, to, words }] : [];
    });
  }

  function readList(text, base) {
    let seq = Number(text.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/)?.[1] || 0), length = 0;
    const out = [];
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('#EXTINF:')) length = parseFloat(line.slice(8));
      else if (line && !line.startsWith('#')) out.push({ seq: seq++, length, url: new URL(line, base).href });
    }
    return out;
  }

  // Starts the subtitles of one language. show(text) gets the text to display, fail() is called once if they can't be read.
  function start(video, master, language, show, fail) {
    const stop = new AbortController(), cues = [], spots = new Map(), read = new Set();
    let end = null, listEnd = -Infinity, videoEnd = -Infinity, low = -Infinity, high = Infinity, shown = '', timer, bad = 0, list = null;
    const seconds = () => performance.now() / 1000;
    const sample = () => { const s = video.seekable; if (s.length && Number.isFinite(s.end(s.length - 1))) videoEnd = Math.max(videoEnd, s.end(s.length - 1) - seconds()); };

    async function poll() {
      try {
        if (!list) {
          const m = await load(master, stop.signal);
          const line = m.text.split(/\r?\n/).find((l) => l.includes('TYPE=SUBTITLES') && (attr(l, 'LANGUAGE') || '').toLowerCase().slice(0, 2) === language);
          if (!line) throw new Error('no subtitles');
          list = new URL(attr(line, 'URI'), m.url).href;
        }
        const p = await load(list, stop.signal), segments = readList(p.text, p.url), arrived = seconds();
        if (segments.length) {
          const first = segments[0].seq;
          if (end && first > end.seq + 10) { end = null; spots.clear(); listEnd = -Infinity; low = -Infinity; high = Infinity; cues.length = 0; } // the stream restarted
          let at = spots.get(first) ?? (end ? end.at + (first - end.seq - 1) * segments[0].length : 0);
          for (const s of segments) { s.at = at; spots.set(s.seq, at); at += s.length; }
          end = { seq: segments[segments.length - 1].seq, at };
          listEnd = Math.max(listEnd, at - arrived);
          const fresh = segments.filter((s) => !read.has(s.url)).slice(-5);
          await Promise.all(fresh.map(async (s) => { read.add(s.url); add(readFile((await load(s.url, stop.signal)).text), s); }));
          for (const k of spots.keys()) if (k < first - 5) spots.delete(k);
        }
        bad = 0;
        timer = setTimeout(poll, Math.max(1500, (segments[0]?.length || 4) * 400));
      } catch (e) {
        if (stop.signal.aborted) return;
        if (++bad >= 4) { fail(); return; }
        timer = setTimeout(poll, 2500);
      }
    }
    function add(found, s) {
      for (const c of found) {
        const near = cues.length ? cues[cues.length - 1].from : c.from;
        if (c.from - near > WRAP / 2) { c.from -= WRAP; c.to -= WRAP; } else if (near - c.from > WRAP / 2) { c.from += WRAP; c.to += WRAP; }
        high = Math.min(high, c.from - s.at); low = Math.max(low, c.to - s.at - s.length);
        if (!cues.some((x) => x.from === c.from && x.words === c.words)) cues.push(c);
      }
      cues.sort((a, b) => a.from - b.from);
      while (cues.length > 600) cues.shift();
    }
    const stampNow = () => video.currentTime - (videoEnd - listEnd) + (low + high) / 2;
    const draw = setInterval(() => {
      sample();
      if (!cues.length || videoEnd === -Infinity || listEnd === -Infinity) return;
      const t = stampNow(), text = cues.filter((c) => c.from <= t && t < c.to).map((c) => c.words).join('\n');
      if (text !== shown) { shown = text; show(text); }
    }, 120);
    poll();
    return {
      stop() { stop.abort(); clearTimeout(timer); clearInterval(draw); show(''); },
      state: () => ({ cues: cues.length, unsure: +(high - low).toFixed(2), stamp: +stampNow().toFixed(2), first: cues[0]?.from, last: cues[cues.length - 1]?.to }),
    };
  }
  return { start };
})();
