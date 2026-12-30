// Writes the public channels to lists/channels.m3u (for "Auto") and to channels.js. Run it after build_channels.py:
//   node tools/make_list.js
// It also reads the new file back with the app's own reader and stops if anything got lost.
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const app = vm.createContext({ URL, Intl, AbortController, fetch, setTimeout, clearTimeout, location: { protocol: 'file:' } });
const get = (name) => vm.runInContext(name, app);
const source = fs.existsSync(path.join(root, 'own', 'channels.js')) ? 'own/channels.js' : 'channels.js'; // own/ is a private list and stays out of Git
for (const f of ['data.js', source, 'lists.js']) vm.runInContext(read(f), app, { filename: f });

// These hosting companies carry many channels. Only the channels named here link to them on their own site.
const SHARED = /\.(wns|persiana)\.live$/, CONFIRMED = ['ICnet1.ca', 'ICnet2.ca', 'icnet3.ca', 'KanalJadid.uk', 'MetaFilmTV.ir'];
const channels = get('CHANNELS').filter((c) => !SHARED.test(new URL(c.u).hostname) || CONFIRMED.includes(c.id));
const detail = (k, v) => (v ? ` ${k}="${String(v).replace(/"/g, '')}"` : '');
const lines = channels.map((c) => `#EXTINF:-1${detail('tvg-id', c.id)}${detail('tvg-country', c.c)}${detail('tvg-language', c.l)}${detail('group-title', c.g)}`
  + `${detail('satellites', c.s.join(','))}${detail('height', c.q)}${detail('subtitles', (c.sub || []).join(','))}${detail('name-fa', c.own)},${c.n}\n${c.u}`);
const text = `#EXTM3U\n${lines.join('\n')}\n`;

const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const back = get('Lists').parse(text, 'https://example.com/').channels;
const lost = channels.filter((c, i) => !back[i] || !same(c, back[i]));
if (lost.length || back.length !== channels.length) { console.error('Not the same after reading it back:', back.length, lost.slice(0, 3)); process.exit(1); }
fs.mkdirSync(path.join(root, 'lists'), { recursive: true });
fs.writeFileSync(path.join(root, 'lists', 'channels.m3u'), text);
fs.writeFileSync(path.join(root, 'channels.js'), `// Written by tools/make_list.js. Do not edit by hand.\nconst CHANNELS = [\n${channels.map((c) => `  ${JSON.stringify(c)},\n`).join('')}];\n`);
console.log(`${channels.length} channels written and read back without a difference, ${Math.round(Buffer.byteLength(text) / 1024)} KB`);
