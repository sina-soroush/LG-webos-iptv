"""Builds channels.js: free channels per satellite, with streams run by the broadcaster.

Input folder (argument 1): channels.json, streams.json, feeds.json and blocklist.json from
https://iptv-org.github.io/api/ and srp.index (satellite positions) from github.com/picons/picons.
Every stream is opened once. Only streams that answer with a playable HLS list are kept.
"""
import collections, concurrent.futures as cf, json, re, sys, time, unicodedata, urllib.parse, urllib.request

SRC, OUT = sys.argv[1], sys.argv[2]
load = lambda n: json.load(open(f'{SRC}/{n}.json', encoding='utf-8'))
SAT = {'820000': 'hotbird', 'C00000': 'astra1', '11A0000': 'astra2', '1A40000': 'turksat', 'DCA0000': 'nilesat'}
EUROPE = set('AL AD AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA UK VA XK AM AZ GE'.split())
MIDDLE = set('AE BH DZ EG IL IQ IR JO KW LB LY MA OM PS QA SA SD SY TN YE TR AF KZ KG TJ TM UZ SO ER ET'.split())
WIDE = {'r/INT', 'r/WW', 'r/EUR', 'r/EMEA', 'r/MENA', 'r/EU', 'r/MIDEAST', 'r/ME', 'r/ARAB', 'r/CEE', 'r/WEU', 'r/WER'}
# Hosts run by, or working for, the broadcaster although the name doesn't show it.
OWN_HOST = {
    'getaj.net': 'jazeera', 'bbci.co.uk': 'bbc', 'presstv.ir': 'irib', 'presstv.co.uk': 'irib', 'telewebion.ir': 'irib',
    'persiana.live': 'persian', 'wns.live': 'persian', 'imamhossaintv.com': '*', 'erfanhalgheh.live': '*', 'irannrtv.live': '*',
    'tapesh.tv': '*', 'nejat.live': '*', 'trt.com.tr': 'trt', 'antenaplay.ro': 'antena', 'rtve.es': 'rtve', 'ard-mcdn.de': '*', 'zdf.de': '*',
}
# Broadcasters' own streams on a shared network, recognised by the start of the host name.
OWN_LABEL = [(r'dwamdstream', r'DW\.'), (r'artesimulcast', r'arte\.'), (r'zdf-hls', r'ZDF|3sat|phoenix|KiKA'), (r'mdrtv', 'MDR'), (r'wdr', 'WDR'),
             (r'swr', 'SWR'), (r'rbb-hls', 'rbb'), (r'hrhls', 'hrf'), (r'srfs', 'SRF'), (r'ndrint', 'NDR'), (r'voa-ingest', 'VoA')]
CDN = ('akamaized.net', 'akamaihd.net', 'fastly.net', 'azureedge.net', 'amagi.tv', 'wurl.com', 'wurl.tv', 'llnwi.net', 'cdn77.org', 'brightcove.com', 'mediatailor', 'edgenextcdn.net')
SECOND = {'co', 'com', 'org', 'net', 'gov', 'ac'}
GROUPS = [('News', 'news weather business legislative'), ('Sport', 'sports outdoor auto'), ('Music', 'music'), ('Kids', 'kids animation family'),
          ('Films and series', 'movies series classic comedy'), ('Culture and documentary', 'documentary culture science education travel'),
          ('Faith', 'religious'), ('Shopping', 'shop'), ('General', 'general entertainment lifestyle cooking public relax interactive')]

def norm(s):
    s = s.lower().replace('+', 'plus').replace('&', 'and').replace('ı', 'i')
    s = ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c))
    return re.sub(r'(uhd|fhd|hd|sd|4k)$', '', re.sub(r'[^a-z0-9]', '', s))
def host(u): return urllib.parse.urlsplit(u or '').hostname or ''
def reg(h):
    p = h.split('.')
    return '.'.join(p[-3:]) if len(p) > 2 and p[-2] in SECOND and len(p[-1]) == 2 else '.'.join(p[-2:])
def core(h): return norm(reg(h).split('.')[0]) if h else ''

ch = {c['id']: c for c in load('channels') if not c['is_nsfw'] and 'xxx' not in c['categories'] and not c['closed']}
blocked = {b['channel'] for b in load('blocklist')}
langs, areas, feeds = collections.defaultdict(list), collections.defaultdict(set), collections.defaultdict(dict)
for f in sorted(load('feeds'), key=lambda f: not f['is_main']):
    feeds[f['channel']][f['id']] = f
    langs[f['channel']] += [l for l in f['languages'] if l not in langs[f['channel']]]
    areas[f['channel']] |= set(f['broadcast_area'])

on = collections.defaultdict(set)
for line in open(f'{SRC}/srp.index', encoding='utf-8', errors='replace'):
    if '=' not in line: continue
    ref, name = line.strip().split('=', 1)
    ns = ref.upper().split('_')[-1]
    for k, v in SAT.items():
        if len(ns) == len(k) and ns[:-4] == k[:-4]: on[norm(name)].add(v)

def names(c):
    n = {norm(x) for x in [c['name'], *c['alt_names']]}
    return n | {x[:-2] for x in n if x.endswith('tv') and len(x) > 5} | {x + 'tv' for x in n if x}
# Home countries decide when channels in several countries share a name, such as City TV.
HOME = {'hotbird': EUROPE & set('IT PL CH VA MT SM'.split()) | {'IR', 'IQ', 'SY', 'LY', 'AM'}, 'astra1': {'DE', 'AT', 'FR', 'ES', 'CH', 'LU', 'NL', 'BE'},
        'astra2': {'UK', 'IE'}, 'turksat': {'TR', 'CY', 'AZ'}, 'nilesat': MIDDLE - {'TR', 'IR', 'IL', 'AF', 'KZ', 'KG', 'TJ', 'TM', 'UZ'}}
# Names that the satellite list writes differently.
ALSO = {'VoATVPersian.us': ['voapersian'], 'BBCPersian.uk': ['bbcnewspersian'], 'MohabatTV.us': ['mohabat'], 'TBNNejatTV.ir': ['nejat'],
        'VelayatTVNetwork.us': ['velayat'], 'SimayeAzadi.uk': ['simayazadiirannationaltv'], 'iFilmPersian.ir': ['ifilm'],
        'EuronewsEnglish.fr': ['euronews'], 'DW.de': ['deutschewelle']}
RENAME = {'VoATVPersian.us': 'VOA Persian', 'DW.de': 'DW'}
PERSIAN = {'Iran International': 'ایران اینترنشنال', 'BBC Persian': 'بی‌بی‌سی فارسی', 'VOA Persian': 'صدای آمریکا', 'Kalemeh TV': 'کلمه', 'Setareh TV': 'ستاره', 'Pars TV': 'پارس',
           'PBC Tapesh TV': 'تپش', 'Tapesh 2': 'تپش ۲', 'Navahang TV': 'نواهنگ', 'Ganj e Hozour TV': 'گنج حضور', 'IraneFarda TV': 'ایران فردا', 'Kanal Jadid': 'کانال جدید',
           'Mihan TV': 'میهن', 'Mohabat TV': 'محبت', 'TBN Nejat TV': 'نجات', 'Omid e Iran TV': 'امید ایران', 'Shabakeh 7': 'شبکه ۷', 'Simaye Azadi': 'سیمای آزادی',
           'Erfan Halgheh TV': 'عرفان حلقه', 'Rahe Nejat TV': 'راه نجات', 'Payame Aramesh TV': 'پیام آرامش', 'Velayat TV Network': 'ولایت'}
same = collections.defaultdict(set)
for c in ch.values(): same[norm(c['name'])].add(c['country'])
def satellites(i):
    c, out = ch[i], set()
    if i in ALSO: return set().union(*[on.get(n, set()) for n in ALSO[i]]) & ({'hotbird', 'turksat'} if 'fas' in langs[i] else set(SAT.values()))
    if i == 'Euronews.pl' or re.match(r'Radio \d', c['name']): return set()  # share a name with another channel
    main = norm(c['name'])
    for n in names(c):
        if len(n) > (2 if n == main else 3): out |= on.get(n, set())
    if 'fas' in langs[i]: out &= {'hotbird', 'turksat'}
    if len(same[norm(c['name'])]) > 1 and not areas[i] & WIDE: out = {v for v in out if c['country'] in HOME[v]}
    area = c['country'] in EUROPE | MIDDLE or areas[i] & WIDE
    if not area: return set()
    if c['country'] not in MIDDLE and c['country'] not in ('FR', 'UK', 'DE', 'US') : out.discard('nilesat')
    if c['country'] in MIDDLE - {'TR', 'IR', 'IL'} and not areas[i] & WIDE: out -= {'astra2'}
    return out
def own(i, u):
    c, h = ch[i], host(u)
    if reg(h) == 'edgenextcdn.net': return False  # MBC: separate sound, which LG's player can't open (tested on webOS 11.2.0, 30 December 2026)
    if not h or re.fullmatch(r'[\d.]+', h): return False
    if c['website'] and reg(host(c['website'])) == reg(h): return True
    marks = {norm(x) for x in [c['name'], *c['alt_names'], *(c['owners'] or []), c['network'] or '']} | {core(host(c['website']))}
    marks = {m for m in marks if len(m) > 3}
    if core(h) in marks or any(m in core(h) for m in marks): return True
    if any(re.match(a, h) and re.match(b, i) for a, b in OWN_LABEL): return True
    if reg(h) == 'wns.live' and not c['website']: return False  # nothing shows who runs these
    who = OWN_HOST.get(reg(h))
    if who:
        about = norm(' '.join([c['name'], c['website'] or '', *(c['owners'] or []), c['network'] or '']))
        return who == '*' or who in about or (who in ('persian', 'irib') and 'fas' in langs[i])
    return any(x in h for x in CDN) and any(m in norm(u.split('//', 1)[1]) for m in marks)

def fetch(u):
    r = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=7)
    return r.geturl(), r.read(200000).decode('utf-8', 'replace')
def probe(job):
    i, s = job
    try:
        base, t = fetch(s['url'])
        if '#EXTM3U' not in t: return i, s, 'not HLS', [], 0
        subs = sorted({m.lower()[:2] for l in t.splitlines() if 'TYPE=SUBTITLES' in l for m in re.findall(r'LANGUAGE="([^"]+)"', l)})
        lines = max(map(int, re.findall(r'RESOLUTION=\d+x(\d+)', t)), default=0)  # picture height, when the list names it
        if '#EXTINF' not in t:
            v = [l for l in t.splitlines() if l and not l.startswith('#')]
            if not v: return i, s, 'empty', [], 0
            t = fetch(urllib.parse.urljoin(base, v[0].strip()))[1]
        if '#EXTINF' not in t: return i, s, 'empty', [], 0
        if re.search(r'SAMPLE-AES|com\.widevine|skd://', t): return i, s, 'protected', [], 0
        return i, s, 'ok', subs, lines
    except Exception as e:
        return i, s, str(getattr(e, 'code', '') or type(e).__name__), [], 0

jobs = [(s['channel'], s) for s in load('streams') if s['channel'] in ch and s['channel'] not in blocked
        and not s['user_agent'] and not s['referrer'] and '.mpd' not in s['url']
        and reg(host(s['url'])) != 'rai.it' and (satellites(s['channel']) or 'fas' in langs[s['channel']]) and own(s['channel'], s['url'])]
t0 = time.time()
with cf.ThreadPoolExecutor(40) as ex: done = list(ex.map(probe, jobs))
print(f'{len(jobs)} streams tested in {time.time() - t0:.0f} s:', dict(collections.Counter(r[2] for r in done)))

best = {}
for i, s, state, subs, lines in done:
    if state != 'ok': continue
    i = (i, s['feed'] if s['feed'] in feeds[i] else None)
    score = (s['url'].startswith('https'), 'Geo-blocked' not in s['labels'], int((s['quality'] or '0').rstrip('ip') or 0))
    if i not in best or score > best[i][0]: best[i] = (score, s, subs, lines)

def group(c):
    for g, keys in GROUPS:
        if set(keys.split()) & set(c['categories']): return g
    return 'General'
LANG = {'fas': 'Farsi', 'eng': 'English', 'ita': 'Italian', 'deu': 'German', 'fra': 'French', 'ara': 'Arabic', 'tur': 'Turkish', 'spa': 'Spanish', 'pol': 'Polish', 'rus': 'Russian', 'por': 'Portuguese', 'ron': 'Romanian', 'ell': 'Greek', 'kur': 'Kurdish', 'kmr': 'Kurdish', 'ckb': 'Kurdish', 'nld': 'Dutch', 'ukr': 'Ukrainian', 'hun': 'Hungarian', 'bul': 'Bulgarian', 'srp': 'Serbian', 'hrv': 'Croatian', 'sqi': 'Albanian', 'heb': 'Hebrew', 'aze': 'Azerbaijani', 'hye': 'Armenian', 'kat': 'Georgian', 'zho': 'Chinese', 'jpn': 'Japanese', 'kor': 'Korean', 'hin': 'Hindi', 'gle': 'Irish', 'urd': 'Urdu', 'ces': 'Czech', 'cat': 'Catalan', 'pus': 'Pashto', 'amh': 'Amharic', 'som': 'Somali', 'ber': 'Berber', 'kab': 'Berber', 'uzb': 'Uzbek', 'kaz': 'Kazakh', 'tgk': 'Tajik', 'tam': 'Tamil', 'ben': 'Bengali', 'pan': 'Punjabi', 'slk': 'Slovak', 'slv': 'Slovenian', 'eus': 'Basque', 'glg': 'Galician', 'mkd': 'Macedonian', 'swa': 'Swahili', 'vie': 'Vietnamese', 'tuk': 'Turkmen', 'ltz': 'Luxembourgish', 'gsw': 'German'}
out = []
PLAIN = re.compile(r'^(sd|hd|fhd|uhd|4k|main|east|west|\d+[ip])?$', re.I)
taken = set()
for (i, fid), (_, s, subs, lines) in sorted(best.items(), key=lambda kv: (kv[0][0], not feeds[kv[0][0]].get(kv[0][1], {}).get('is_main'))):
    c, f = ch[i], feeds[i].get(fid, {}); l = f.get('languages') or langs[i]
    lang = 'Farsi' if 'fas' in l else LANG.get(l[0], 'Other') if l else 'Other'
    if (i, lang) in taken: continue  # a regional copy in the same language
    taken.add((i, lang))
    several = len({tuple(feeds[a].get(b, {}).get('languages', [])) for a, b in best if a == i}) > 1
    base = RENAME.get(i, c['name'])
    own_name = PERSIAN.get(base)
    label = base + (f' {lang}' if several and lang not in base and not PLAIN.match(f.get('name', '')) else '')
    out.append({'id': i + (f'@{fid}' if several else ''), 'n': label, **({'own': own_name} if own_name else {}), 'l': lang, 'g': group(c), 'c': c['country'],
                's': sorted(satellites(i)), 'u': s['url'], **({'sub': subs} if subs else {}), **({'q': lines} if lines else {})})
out.sort(key=lambda c: c['n'].lower())
with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
    f.write(f'// Built by tools/build_channels.py on {time.strftime("%d %B %Y")}. Do not edit by hand.\nconst CHANNELS = [\n')
    f.writelines('  ' + json.dumps(c, ensure_ascii=False) + ',\n' for c in out)
    f.write('];\n')
print(len(out), 'channels kept')
for v in SAT.values(): print(f'  {v}:', sum(v in c['s'] for c in out), dict(collections.Counter(c['g'] for c in out if v in c['s'])))
print('  Farsi:', sum(c['l'] == 'Farsi' for c in out), dict(collections.Counter(c['g'] for c in out if c['l'] == 'Farsi')), 'of them on a listed satellite', sum(c['l'] == 'Farsi' and bool(c['s']) for c in out))
print('  with subtitles:', [(c['n'], c['sub']) for c in out if 'sub' in c])
json.dump([(i, s['url'], st) for i, s, st, *_ in done], open(f'{SRC}/probe_result.json', 'w'))
