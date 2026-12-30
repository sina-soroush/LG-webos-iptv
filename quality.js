'use strict';
// Picture quality. The TV picks a picture size by itself and changes it with the internet speed.
// For a fixed size the app reads the channel's own list and gives the TV only that size, as LG's
// developer forum recommends. Nothing is converted: a channel can only show the sizes that it sends.
//
// Tested on webOS 11.2.0 on 30 December 2026:
//   - A single size plays. If the channel sends its sound as a separate stream, the picture is silent.
//   - A list made by the app (data: or blob: address) doesn't play, so the sound can't be added again.
//   - LG's mediaOption maxHeight has no effect on HLS: with a limit of 540 the TV still went to 1080.
// That is why channels with separate sound stay on the TV's own choice.
const Quality = (() => {
  const attr = (line, name) => line.match(new RegExp(`[:,]${name}=("[^"]*"|[^,]*)`))?.[1].replace(/"/g, '');

  async function read(url) {
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 5000);
    try {
      const r = await fetch(url, { cache: 'no-store', signal: stop.signal });
      if (!r.ok) throw new Error(String(r.status));
      return parse(await r.text(), r.url);
    } finally { clearTimeout(limit); }
  }
  // sizes: largest first, empty when there is nothing to choose. apart: the sound is a separate stream.
  function parse(text, base) {
    const lines = text.split(/\r?\n/).filter(Boolean), found = new Map();
    const sound = new Set(lines.filter((l) => l.startsWith('#EXT-X-MEDIA:') && attr(l, 'TYPE') === 'AUDIO' && attr(l, 'URI')).map((l) => attr(l, 'GROUP-ID')));
    let apart = false;
    lines.forEach((line, i) => {
      if (!line.startsWith('#EXT-X-STREAM-INF')) return;
      const height = Number(attr(line, 'RESOLUTION')?.split('x')[1]), rate = Number(attr(line, 'BANDWIDTH')) || 0, uri = lines.slice(i + 1).find((l) => !l.startsWith('#'));
      if (!height || !uri) return;
      if (sound.has(attr(line, 'AUDIO'))) apart = true;
      if (!(found.get(height)?.rate >= rate)) found.set(height, { height, rate, url: new URL(uri, base).href }); // the best picture of each size
    });
    const all = [...found.values()].sort((a, b) => b.height - a.height), clear = all.filter((x) => x.height >= 240);
    return { apart, sizes: clear.length > 1 ? clear : all.length > 1 ? all : [] }; // stamp-sized pictures are of no use on a TV
  }
  // want: 'best' or a height. The largest size up to that height, or the smallest one there is.
  const pick = (sizes, want) => (want === 'best' ? sizes[0] : sizes.find((x) => x.height <= Number(want)) || sizes[sizes.length - 1]);
  return { read, parse, pick };
})();
