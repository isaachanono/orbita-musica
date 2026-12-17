// Intent parser: turns a free-text prompt (es/en) into genres, moods, artist seeds, format and modifiers.
const norm = s => ' ' + s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ&'\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

const MOODS = [
  { label: 'concentración', keys: ['estudiar', 'estudio', 'concentr', 'focus', 'study', 'trabajar', 'trabajo', 'programar', 'codear', 'coding', 'leer', 'lectura', 'home office', 'oficina'], genres: ['lofi', 'jazzhop', 'ambient', 'post-rock', 'neo-classical', 'chillhop', 'downtempo'], q: 'focus', tags: ['instrumental', 'chillout'] },
  { label: 'ejercicio', keys: ['gym', 'correr', 'running', 'ejercicio', 'entrenar', 'workout', 'pesas', 'crossfit', 'cardio', 'bici', 'run '], genres: ['drum and bass', 'phonk', 'hard techno', 'trap', 'electro house', 'breakbeat', 'nu metal'], q: 'running', tags: ['energetic', 'workout'], bpm: [118, 190] },
  { label: 'manejar', keys: ['manejar', 'carretera', 'road trip', 'roadtrip', 'driving', 'viaje', 'conducir', 'coche', 'carro'], genres: ['synthwave', 'city pop', 'yacht rock', 'indie rock', 'krautrock', 'desert rock'], q: 'road trip', tags: ['driving', 'summer'] },
  { label: 'noche', keys: ['noche', 'night', 'madrugada', 'nocturn', '3am', 'late night'], genres: ['darkwave', 'trip hop', 'dream pop', 'deep house', 'alternative r&b', 'nu jazz'], q: 'late night', tags: ['night', 'atmospheric'] },
  { label: 'relajado', keys: ['relaj', 'chill', 'tranqui', 'calma', 'descans', 'relax', 'sunset', 'atardecer', 'domingo'], genres: ['bossa nova', 'chillwave', 'neo soul', 'balearic', 'indie folk', 'downtempo'], q: 'chill', tags: ['chillout', 'mellow'], bpm: [0, 118] },
  { label: 'dormir', keys: ['dormir', 'sleep', 'sueño', 'meditar', 'meditacion', 'yoga', 'respirar'], genres: ['ambient', 'drone', 'neo-classical', 'new age', 'field recordings'], q: 'sleep', tags: ['ambient', 'calm'], bpm: [0, 100] },
  { label: 'fiesta', keys: ['fiesta', 'party', 'bailar', 'bailable', 'antro', 'peda', 'perreo', 'dance', 'pregame', 'previa', 'club'], genres: ['nu-disco', 'afro house', 'baile funk', 'reggaeton', 'french house', 'amapiano', 'electro swing'], q: 'party', tags: ['dance', 'party'], bpm: [92, 140] },
  { label: 'triste', keys: ['triste', 'sad', 'llorar', 'melancol', 'desamor', 'corazon roto', 'heartbreak', 'nostalg', 'extrañ', 'soledad'], genres: ['slowcore', 'sadcore', 'indie folk', 'dream pop', 'bolero', 'emo'], q: 'sad', tags: ['sad', 'melancholic'] },
  { label: 'feliz', keys: ['feliz', 'happy', 'alegre', 'buen humor', 'contento', 'verano', 'summer', 'good vibes', 'buena vibra'], genres: ['indie pop', 'afrobeat', 'tropicalia', 'surf rock', 'highlife', 'funk'], q: 'happy', tags: ['happy', 'summer'] },
  { label: 'playa', keys: ['playa', 'beach', 'mar ', 'tropical', 'vacacion'], genres: ['tropical house', 'reggae', 'surf rock', 'cumbia', 'bossa nova', 'dub'], q: 'beach', tags: ['summer', 'tropical'] },
  { label: 'energía', keys: ['energia', 'energy', 'motiv', 'hype', 'intenso', 'adrenalina', 'despertar'], genres: ['punk', 'garage rock', 'big beat', 'grime', 'drum and bass'], q: 'energy', tags: ['energetic'], bpm: [112, 200] },
  { label: 'enojo', keys: ['enojad', 'rabia', 'coraje', 'angry', 'furia', 'estres', 'frustr'], genres: ['hardcore punk', 'metalcore', 'industrial', 'noise rock', 'drill'], q: 'rage', tags: ['aggressive'] },
  { label: 'romántico', keys: ['romant', 'amor', 'love', 'cita', 'date', 'sensual', 'pareja', 'cena'], genres: ['neo soul', 'bolero', 'r&b', 'bossa nova', 'quiet storm', 'jazz vocal'], q: 'romantic', tags: ['romantic', 'love'] },
  { label: 'mañana / café', keys: ['mañana', 'morning', 'cafe', 'coffee', 'desayuno', 'amanecer', 'brunch', 'empezar el dia', 'start the day'], genres: ['jazz', 'indie folk', 'soft rock', 'bossa nova', 'chamber pop'], q: 'morning coffee', tags: ['mellow', 'acoustic'] },
  { label: 'lluvia', keys: ['lluvia', 'rain', 'lluvioso', 'nublado', 'otoño', 'autumn', 'invierno'], genres: ['trip hop', 'shoegaze', 'post-rock', 'jazz', 'slowcore'], q: 'rainy day', tags: ['melancholic', 'atmospheric'] },
  { label: 'cocinar', keys: ['cocinar', 'cooking', 'limpiar'], genres: ['funk', 'soul', 'afrobeat', 'latin jazz', 'disco'], q: 'cooking', tags: ['groovy', 'funk'] },
  { label: 'gaming', keys: ['gaming', 'jugar', 'videojuego', 'gamer'], genres: ['synthwave', 'chiptune', 'drum and bass', 'future funk', 'dubstep'], q: 'gaming', tags: ['video game music'] },
  { label: 'creatividad', keys: ['crear', 'creativ', 'pintar', 'diseñar', 'escribir', 'inspira'], genres: ['art pop', 'experimental', 'idm', 'jazz fusion', 'psychedelic rock'], q: 'creative', tags: ['experimental'] },
  { label: 'raro / experimental', keys: ['raro', 'rara', 'weird', 'experimental', 'diferente', 'sorprend', 'loco', 'extraño'], genres: ['experimental', 'avant-garde', 'idm', 'zeuhl', 'free jazz', 'hyperpop'], q: 'experimental', tags: ['experimental'] },
];

const GENRES = ['rock', 'pop', 'indie', 'electronic', 'lofi', 'jazzhop', 'chillhop', 'ambient', 'post-rock', 'post-punk', 'neo-classical', 'downtempo', 'drum and bass', 'jungle', 'phonk', 'hard techno', 'techno', 'house', 'deep house', 'tech house', 'trap', 'electro house', 'breakbeat', 'nu metal', 'metal', 'black metal', 'doom metal', 'metalcore', 'synthwave', 'city pop', 'yacht rock', 'indie rock', 'krautrock', 'desert rock', 'stoner rock', 'darkwave', 'coldwave', 'trip hop', 'dream pop', 'alternative r&b', 'r&b', 'nu jazz', 'jazz', 'free jazz', 'jazz fusion', 'latin jazz', 'bossa nova', 'samba', 'mpb', 'tropicalia', 'chillwave', 'vaporwave', 'neo soul', 'soul', 'funk', 'disco', 'nu-disco', 'italo disco', 'balearic', 'indie folk', 'folk', 'drone', 'new age', 'afro house', 'afrobeat', 'afrobeats', 'amapiano', 'highlife', 'baile funk', 'reggaeton', 'dembow', 'french house', 'electro swing', 'slowcore', 'sadcore', 'bolero', 'emo', 'midwest emo', 'indie pop', 'surf rock', 'garage rock', 'punk', 'hardcore punk', 'big beat', 'grime', 'uk garage', 'drill', 'industrial', 'noise rock', 'shoegaze', 'chamber pop', 'art pop', 'experimental', 'idm', 'psychedelic rock', 'psychedelic', 'avant-garde', 'zeuhl', 'hyperpop', 'chiptune', 'future funk', 'dubstep', 'reggae', 'dub', 'ska', 'cumbia', 'cumbia psicodelica', 'cumbia rebajada', 'chicha', 'tropical house', 'corridos', 'corridos tumbados', 'regional mexicano', 'norteño', 'son jarocho', 'mariachi', 'bachata', 'salsa', 'merengue', 'champeta', 'tango', 'flamenco', 'nuevo flamenco', 'rock en español', 'rock nacional', 'trova', 'nueva cancion', 'k-pop', 'j-pop', 'j-rock', 'k-indie', 'math rock', 'hip hop', 'boom bap', 'rap', 'jazz rap', 'cloud rap', 'gospel', 'blues', 'country', 'americana', 'bluegrass', 'classical', 'minimal', 'minimalism', 'opera', 'soundtrack', 'lo-fi house', 'quiet storm', 'jazz vocal', 'soft rock', 'pop punk', 'grunge', 'britpop', 'new wave', 'synthpop', 'electropop', 'electronica', 'trance', 'progressive house', 'hardstyle', 'gqom', 'kuduro', 'rai', 'qawwali', 'bollywood', 'ethio jazz', 'desert blues', 'arabic pop', 'turkish psych', 'anatolian rock', 'cumbia villera', 'field recordings', 'garage', 'neo-psychedelia', 'space rock', 'progressive rock', 'art rock', 'glam rock', 'dark ambient', 'witch house', 'footwork', 'bass music', 'uk bass', 'electroclash', 'indietronica', 'bedroom pop', 'jangle pop', 'twee pop', 'riot grrrl', 'shibuya-kei', 'enka', 'fado', 'chanson', 'musique concrete'];

// Further-away neighbours used when the novelty slider is high.
const NEIGHBORS = {
  'lofi': ['jazzhop', 'lo-fi house', 'nu jazz', 'ambient'], 'jazzhop': ['nu jazz', 'jazz rap', 'broken beat'], 'chillhop': ['jazzhop', 'neo soul', 'nu jazz'],
  'ambient': ['dark ambient', 'drone', 'kankyo ongaku', 'field recordings'], 'post-rock': ['math rock', 'slowcore', 'krautrock'], 'neo-classical': ['minimalism', 'modern classical', 'drone'],
  'downtempo': ['trip hop', 'balearic', 'dub'], 'drum and bass': ['jungle', 'liquid funk', 'footwork'], 'phonk': ['memphis rap', 'drift phonk', 'witch house'],
  'hard techno': ['industrial techno', 'gabber', 'ebm'], 'trap': ['cloud rap', 'drill', 'rage'], 'electro house': ['big room', 'fidget house', 'electroclash'],
  'breakbeat': ['big beat', 'uk garage', 'nu skool breaks'], 'nu metal': ['alternative metal', 'industrial metal', 'metalcore'], 'synthwave': ['italo disco', 'darksynth', 'future funk'],
  'city pop': ['shibuya-kei', 'japanese funk', 'future funk', 'aor'], 'yacht rock': ['aor', 'soft rock', 'city pop'], 'indie rock': ['jangle pop', 'math rock', 'post-punk revival'],
  'krautrock': ['kosmische', 'space rock', 'neu!'], 'desert rock': ['stoner rock', 'desert blues', 'turkish psych'], 'darkwave': ['coldwave', 'minimal wave', 'ebm'],
  'trip hop': ['downtempo', 'illbient', 'dub'], 'dream pop': ['shoegaze', 'ethereal wave', 'slowcore'], 'deep house': ['lo-fi house', 'afro house', 'micro house'],
  'alternative r&b': ['neo soul', 'quiet storm', 'pnb r&b'], 'nu jazz': ['broken beat', 'jazz fusion', 'spiritual jazz'], 'bossa nova': ['mpb', 'tropicalia', 'samba jazz'],
  'chillwave': ['vaporwave', 'hypnagogic pop', 'dream pop'], 'neo soul': ['quiet storm', 'jazz funk', 'alternative r&b'], 'balearic': ['italo disco', 'cosmic disco', 'ambient house'],
  'indie folk': ['freak folk', 'chamber folk', 'american primitive'], 'drone': ['dark ambient', 'minimalism', 'musique concrete'], 'new age': ['kankyo ongaku', 'fourth world', 'ambient'],
  'nu-disco': ['italo disco', 'cosmic disco', 'boogie'], 'afro house': ['amapiano', 'gqom', 'afro tech'], 'baile funk': ['funk mandelao', 'kuduro', 'gqom'],
  'reggaeton': ['dembow', 'moombahton', 'neoperreo'], 'french house': ['filter house', 'nu-disco', 'electroclash'], 'electro swing': ['gypsy jazz', 'nu jazz', 'balkan beat'],
  'slowcore': ['sadcore', 'dream pop', 'post-rock'], 'sadcore': ['slowcore', 'chamber folk', 'emo'], 'bolero': ['trova', 'son cubano', 'filin'], 'emo': ['midwest emo', 'math rock', 'screamo'],
  'indie pop': ['jangle pop', 'twee pop', 'bedroom pop'], 'afrobeat': ['ethio jazz', 'highlife', 'afro funk'], 'tropicalia': ['mpb', 'brazilian psych', 'samba rock'],
  'surf rock': ['garage rock', 'exotica', 'cumbia psicodelica'], 'highlife': ['palm wine', 'afrobeat', 'soukous'], 'funk': ['p-funk', 'jazz funk', 'boogie', 'afro funk'],
  'reggae': ['dub', 'lovers rock', 'rocksteady'], 'cumbia': ['cumbia psicodelica', 'chicha', 'cumbia rebajada', 'cumbia digital'], 'punk': ['post-punk', 'garage punk', 'hardcore punk'],
  'garage rock': ['garage punk', 'proto-punk', 'psych garage'], 'big beat': ['breakbeat', 'trip hop', 'electroclash'], 'grime': ['uk drill', 'uk garage', 'dubstep'],
  'hardcore punk': ['powerviolence', 'post-hardcore', 'crust punk'], 'metalcore': ['mathcore', 'post-hardcore', 'deathcore'], 'industrial': ['ebm', 'power electronics', 'industrial rock'],
  'noise rock': ['no wave', 'sludge', 'post-hardcore'], 'drill': ['uk drill', 'brooklyn drill', 'grime'], 'r&b': ['quiet storm', 'new jack swing', 'neo soul'],
  'quiet storm': ['smooth soul', 'philly soul', 'neo soul'], 'jazz vocal': ['vocal jazz', 'bossa nova', 'cabaret'], 'jazz': ['spiritual jazz', 'ethio jazz', 'modal jazz', 'jazz fusion'],
  'soft rock': ['aor', 'yacht rock', 'sunshine pop'], 'chamber pop': ['baroque pop', 'chamber folk', 'art pop'], 'shoegaze': ['dream pop', 'blackgaze', 'nu gaze'],
  'latin jazz': ['boogaloo', 'descarga', 'salsa dura'], 'disco': ['italo disco', 'boogie', 'cosmic disco'], 'chiptune': ['bitpop', 'video game music', 'synthwave'],
  'future funk': ['city pop', 'vaporwave', 'nu-disco'], 'dubstep': ['uk bass', 'riddim', 'brostep'], 'art pop': ['chamber pop', 'avant-pop', 'experimental pop'],
  'experimental': ['musique concrete', 'avant-garde', 'sound collage'], 'idm': ['glitch', 'braindance', 'ambient techno'], 'jazz fusion': ['zeuhl', 'canterbury scene', 'jazz rock'],
  'psychedelic rock': ['turkish psych', 'anatolian rock', 'space rock', 'neo-psychedelia'], 'avant-garde': ['free improvisation', 'musique concrete', 'zeuhl'], 'free jazz': ['spiritual jazz', 'free improvisation', 'avant-garde jazz'],
  'hyperpop': ['digicore', 'glitchcore', 'bubblegum bass'], 'tropical house': ['balearic', 'afro house', 'deep house'], 'dub': ['dub techno', 'roots reggae', 'digital dub'],
  'corridos tumbados': ['corridos', 'sierreño', 'trap corridos'], 'regional mexicano': ['son jarocho', 'huapango', 'norteño'], 'rock en español': ['rock nacional', 'rock alternativo mexicano', 'latin alternative'],
  'hip hop': ['jazz rap', 'boom bap', 'abstract hip hop'], 'rap': ['abstract hip hop', 'jazz rap', 'cloud rap'], 'techno': ['dub techno', 'minimal techno', 'detroit techno'], 'house': ['deep house', 'chicago house', 'garage house'],
  'k-pop': ['k-indie', 'k-r&b', 'city pop'], 'j-pop': ['shibuya-kei', 'city pop', 'j-rock'], 'post-punk': ['coldwave', 'darkwave', 'no wave'], 'synthpop': ['minimal wave', 'italo disco', 'new wave'],
};

// An explicit "playlist" wins over "artistas" in the same prompt ("playlist con varios artistas").
const FORMAT_KEYS = [
  ['playlist', ['playlist', 'lista', 'mix ', 'mixtape', 'setlist']], ['album', ['album', 'disco ', 'lp ', 'ep ']], ['artist', ['artista', 'banda', 'grupo', 'cantante', 'artist', 'band ', 'rapero', 'dj ']],
  ['track', ['cancion', 'canciones', 'rola', 'rolas', 'tema ', 'temas', 'track', 'song', 'single']],
];
const ERAS = [[/\b(60s|sesentas|anos 60|60's)\b/, '60s'], [/\b(70s|setentas|anos 70|70's)\b/, '70s'], [/\b(80s|ochentas|anos 80|80's)\b/, '80s'], [/\b(90s|noventas|anos 90|90's)\b/, '90s'], [/\b(2000s|dosmiles|y2k)\b/, '2000s'], [/\b(nuev[oa]s?|reciente|2025|2026|actual)\b/, '2026']];
const REGIONS = [['mexic', 'mexico'], ['latin', 'latino'], ['espanol', 'español'], ['japon', 'japan'], ['japanese', 'japan'], ['brasil', 'brasil'], ['brazil', 'brasil'], ['franc', 'french'], ['african', 'africa'], ['nigeria', 'nigeria'], ['corea', 'korean'], ['korean', 'korean'], ['argentin', 'argentina'], ['colombia', 'colombia'], ['peru', 'peru'], ['chile', 'chile'], ['cuba', 'cuba'], ['turk', 'turkish'], ['ital', 'italian'], ['aleman', 'german'], ['ingles', 'uk'], ['britan', 'uk'], ['arabe', 'arabic'], ['india', 'india']];
// ISO country codes for MusicBrainz searches by region (artists actually from there, not just playlists named after it).
const REGION_CC = { mexico: 'MX', japan: 'JP', brasil: 'BR', french: 'FR', nigeria: 'NG', korean: 'KR', argentina: 'AR', colombia: 'CO', peru: 'PE', chile: 'CL', cuba: 'CU', turkish: 'TR', italian: 'IT', german: 'DE', uk: 'GB', india: 'IN', 'español': 'ES' };
// A list of names: "X", "X, Y y Z", "X and Y", "X o Y", "X / Y" ("&" stays inside a name: Simon & Garfunkel).
const STOP = String.raw`(?=\s+(?:pero|para|con|que|sin|mientras|cuando|en|de los|de las|de la|but|for|with|that|while)\s|[.;!?]|$)`;
const ARTIST_RE = new RegExp(String.raw`(?:parecid[oa]s? a|similar(?:es)? a|del estilo de|estilo de|tipo|como|onda|rollo|like|similar to|vibe de|vibes de|a lo)\s+(.+?)` + STOP, 'gi');
const DEEP_RE = new RegExp(String.raw`(m[aá]s (?:canciones |rolas |temas )?de|otras (?:canciones |rolas |temas )?de|lo menos conocido de|deep cuts de|canciones de|rolas de|temas de|songs by|tracks by)\s+(.+?)` + STOP, 'gi');
// "playlist para correr con Bad Bunny, Feid y Young Miko": names after con/with/incluye. Checked against the catalogue later.
const WITH_RE = new RegExp(String.raw`(?:^|\s)(?:con|with|incluye|incluyendo|including|que tenga|mezcla de|mezclando|entre)\s+(.+?)` + STOP.replace('con|', ''), 'gi');
// Negations: "sin reggaeton", "que no sea lofi típico", "nada de trap", "without metal", "no EDM".
const NEG_RE = /(?:^|\s)(sin|que no sean?|nada de|excepto|evitando|evita|cero|no|without|except|no more|but not)\s+(.+?)(?=\s+(?:pero|para|con|que|mientras|cuando|y que|but|for|with)\s|[,.;!?]|$)/gi;
const NOT_ARTIST = /^(algo|para|un|una|el|la|los|las|que|si|cuando|de|lo|mas|muy|esto|eso|tipo|varios|varias|otros|otras|diferentes|distintos|muchos|muchas|mucho|mucha|poca|poco|buen|buena|ritmo|letra|voz|groove|onda|sabor|estilo)\b/;
const splitNames = span => span.split(/\s*,\s*|\s+(?:y|e|and|o|or|ni)\s+|\s+\/\s+/).map(x => x.trim().replace(/^(a|de|el|la|los|las|the)\s+/i, '').replace(/[,\s]+$/, '')).filter(Boolean);
const keyHit = (t, k) => t.includes(' ' + norm(k).trim() + (k.endsWith(' ') ? ' ' : ''));
const isMoodWord = n => n.split(' ').every(w => MOODS.some(md => md.keys.some(k => w.startsWith(norm(k).trim().split(' ')[0]))));

// In loose phrases ("canciones de X"), X is a genre/region search when it is exactly one, or "<genre> con/para/… qualifier".
const genreLike = x => GENRES.some(g => norm(g).trim() === x) || (typeof enFind === 'function' && !!enFind(x)) || REGIONS.some(([k]) => x.startsWith(k) && !x.includes(' '));
const looseGenre = n => { const m = n.match(/^(.+?) (?:con|para|sin|de|y|que|en) /); return genreLike(n) || (!!m && genreLike(m[1])); };
const genresIn = text => {
  const out = []; let r = text;
  if (typeof enMatchText === 'function') for (const g of enMatchText(r)) { const ng = norm(g); if (!GENRES.includes(g) && r.includes(ng) && GENRES.some(d => ng.includes(norm(d)))) { out.push(g); r = r.replace(ng, ' '); } }
  for (const g of [...GENRES].sort((a, b) => b.length - a.length)) { const ng = norm(g); if (r.includes(ng)) { out.push(g); r = r.replace(ng, ' '); } }
  return { genres: out, rest: r };
};

function parseIntent(prompt) {
  const raw = prompt.trim();
  const t = norm(raw);
  const intent = { raw, genres: [], moods: [], artists: [], deep: [], maybe: [], avoid: { genres: [], artists: [] }, deepTaste: false, shazam: false, format: null, era: null, region: null,
    instrumental: false, vocals: null, obscure: false, popular: false, noRepeat: false, mix: false, keywords: [] };

  for (const [fmt, keys] of FORMAT_KEYS) if (keys.some(k => t.includes(' ' + k))) { intent.format = fmt; break; }

  // 1. Negations first, so "sin reggaeton" never becomes a reggaeton search.
  let rest = t, m;
  NEG_RE.lastIndex = 0;
  while ((m = NEG_RE.exec(raw))) {
    const before = raw.slice(0, m.index + (m[0].length - m[0].trimStart().length)).trim().split(/\s+/).pop()?.toLowerCase() || '';
    if (['de', 'como', 'a', 'tipo', 'by'].includes(before)) continue; // "canciones de Sin Bandera"
    const span = norm(m[2]), word = norm(m[1]).trim();
    if (/^ (letra|lyrics|palabras|voz|voces|vocals|cantar|vocal) /.test(span)) { intent.instrumental = true; rest = rest.replace(norm(m[0]), ' '); continue; }
    if (/^ (repetir|repeat)/.test(span)) { intent.noRepeat = true; rest = rest.replace(norm(m[0]), ' '); continue; }
    const { genres } = genresIn(span);
    if (genres.length) { intent.avoid.genres.push(...genres); rest = rest.replace(span.trim(), ' '); continue; }
    if (word === 'no' || word === 'cero') continue; // "no tan conocido", "no sé": only genres after a bare "no"
    const names = splitNames(m[2]).filter(x => /^\p{Lu}/u.test(x) && !NOT_ARTIST.test(norm(x).trim()) && !isMoodWord(norm(x).trim()));
    if (names.length) { intent.avoid.artists.push(...names); rest = rest.replace(span.trim(), ' '); }
  }

  // 2. Genres: specific Every Noise genres that contain a dictionary one ("chicago house" ⊃ "house") win over the generic match.
  const g = genresIn(rest); intent.genres = g.genres; rest = g.rest;
  if (typeof enMatchText === 'function' && intent.genres.length < 4) for (const x of enMatchText(rest)) { if (!intent.genres.includes(x) && !intent.avoid.genres.includes(x)) { intent.genres.push(x); rest = rest.replace(norm(x), ' '); } }

  const okName = n => n && n.length >= 2 && !NOT_ARTIST.test(n) && !GENRES.some(x => norm(x).trim() === n) && !MOODS.some(md => md.keys.some(k => n.startsWith(norm(k).trim())));
  ARTIST_RE.lastIndex = 0;
  while ((m = ARTIST_RE.exec(raw))) for (const name of splitNames(m[1])) if (okName(norm(name).trim())) intent.artists.push(name);

  DEEP_RE.lastIndex = 0;
  while ((m = DEEP_RE.exec(raw))) {
    const whole = norm(m[2]).trim(), loose = /(canciones|rolas|temas) de$/i.test(m[1]);
    if (/^(mis|tus|los|las)? ?artistas\b/.test(whole)) { intent.deepTaste = true; continue; }
    if (!whole || (loose && looseGenre(whole))) continue;
    for (const name of splitNames(m[2])) {
      const n = norm(name).trim();
      if (!n || n.length < 2 || NOT_ARTIST.test(n) || isMoodWord(n) || (loose && genreLike(n))) continue;
      intent.deep.push(name);
    }
  }
  WITH_RE.lastIndex = 0;
  while ((m = WITH_RE.exec(raw))) {
    if (/^(canciones|rolas|temas|musica|música|songs|tracks|beats|ritmo|algo)\b/i.test(m[1].trim())) continue;
    const names = splitNames(m[1]).filter(x => okName(norm(x).trim()) && !isMoodWord(norm(x).trim()) && !genreLike(norm(x).trim()));
    // A single lowercase word after "con" is usually a quality ("con groove"); a list or a Capitalised name is usually artists.
    const plausible = names.filter(x => names.length > 1 || /^\p{Lu}|\d/u.test(x));
    for (const x of plausible) if (![...intent.artists, ...intent.deep].some(a => norm(a) === norm(x))) intent.maybe.push(x);
  }
  if (/ mis artistas | artistas que (ya )?conozco /.test(t)) intent.deepTaste = true;
  if (/ (mis )?shazam/.test(t)) intent.shazam = true;
  intent.artists = intent.artists.filter(a => !intent.deep.some(d => norm(d) === norm(a)));
  const names = [...intent.artists, ...intent.deep, ...intent.maybe].map(norm);
  intent.genres = intent.genres.filter(x => !names.some(n => n.includes(norm(x))));

  for (const md of MOODS) if (md.keys.some(k => keyHit(t, k))) intent.moods.push(md);
  for (const [re, era] of ERAS) if (re.test(t)) { intent.era = era; break; }
  for (const [k, v] of REGIONS) if (t.includes(' ' + k)) { intent.region = v; break; }

  if (/ (instrumental(es)?|sin letra|no lyrics|without lyrics) /.test(t)) intent.instrumental = true;
  if (/ (voz|voces|vocalistas?|cantantes?) femenin|female vocal|mujeres|cantautoras| artistas mujeres /.test(t)) intent.vocals = 'female';
  else if (/ (voz|voces) masculin|male vocal/.test(t)) intent.vocals = 'male';
  if (/ (menos conocid|poco conocid|casi nadie|nadie conoce|underground|obscur|oscur[ao]s? |joyas|gemas|hidden gems|less known|rare |raras |b-sides|lados b)/.test(t)) intent.obscure = true;
  if (/ (hits|exitos|populares|famos|conocidas|clasicos|clasicas|classics|greatest|mas escuchad)/.test(t) && !intent.obscure) intent.popular = true;
  if (/ (sin repetir|no repetir|varios artistas|distintos artistas|diferentes artistas|muchos artistas|different artists|various artists)/.test(t)) intent.noRepeat = true;

  // "Más de X" on its own is a deep dive into X. With a mood, a genre or several names it becomes a mix:
  // some songs of the named artists plus new artists that fit the rest of the prompt.
  const extra = intent.moods.length || intent.genres.length || intent.artists.length || intent.maybe.length;
  if (intent.deep.length && (extra || intent.deep.length > 1)) intent.mix = true;
  if (intent.maybe.length) intent.mix = true;
  if (!intent.genres.length && !intent.moods.length && !intent.artists.length && !intent.deep.length && !intent.maybe.length && !intent.deepTaste && !intent.shazam) {
    const stop = new Set('algo quiero dame ponme necesito busco musica music para que con sin una uno unos unas el la los las de del y o a en mi me por favor muy mas tipo cosas canciones artistas album albums playlist nuevo nueva nuevas nuevos'.split(' '));
    const regionWord = w => REGIONS.some(([k]) => w.startsWith(k)) || ERAS.some(([re]) => re.test(' ' + w + ' '));
    intent.keywords = rest.trim().split(' ').filter(w => w.length > 2 && !stop.has(w) && !(intent.region || intent.era ? regionWord(w) : false)).slice(0, 4);
  }
  return intent;
}

function pickScenes(intent, novelty, rnd = Math.random) {
  const shuffle = a => a.map(v => [rnd(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  const bare = x => norm(x).replace(/[^a-z0-9]/g, '');
  const avoid = (intent.avoid?.genres || []).map(bare).filter(Boolean);
  const ok = g => g && !avoid.some(a => bare(g).includes(a) || a.includes(bare(g)));
  const farShare = novelty / 100;
  const nbOf = g => {
    const own = (NEIGHBORS[g] || []).filter(ok), en = typeof enNear === 'function' ? enNear(g, 8, 0).filter(ok) : [];
    return own.length && (!en.length || rnd() < 0.5) ? { list: own, en: false } : en.length ? { list: en, en: true } : null;
  };
  const swap = (g, p, ctx) => { const nb = nbOf(g); return nb && rnd() < p ? { term: shuffle(nb.list)[0], from: g, far: true, en: nb.en, ctx } : { term: g, from: null, far: false, ctx }; };
  const max = intent.artists.length ? 3 : 4;
  // Scenes from a mood carry the activity ("running", "late night") so the playlists searched are made for it.
  const ctxOf = g => intent.moods.find(md => md.genres.includes(g))?.q || null;
  const lead = intent.moods[0]?.q || null;
  const scenes = intent.genres.filter(ok).slice(0, max).map(g => ({ term: g, from: null, far: false, ctx: lead }));
  if (intent.genres.length && novelty >= 60 && scenes.length < max) scenes.push(swap(shuffle(intent.genres.filter(ok))[0], 1, lead));
  const moodGenres = [...new Set(intent.moods.flatMap(md => shuffle(md.genres.filter(ok)).slice(0, intent.genres.length ? 1 : 3)))];
  for (const g of shuffle(moodGenres)) { if (scenes.length >= max) break; if (!scenes.some(s => s.term === g)) scenes.push(swap(g, farShare, ctxOf(g))); }
  if (!scenes.length && intent.keywords.length) scenes.push({ term: intent.keywords.join(' '), from: null, far: false });
  if (!scenes.length && intent.region && !intent.artists.length) scenes.push({ term: intent.region, from: null, far: false, ctx: lead });
  const seen = new Set();
  return scenes.filter(s => s.term && !seen.has(s.term) && seen.add(s.term));
}

// ListenBrainz Radio prompts (https://listenbrainz.org/explore/lb-radio): tags from genres and the mood, artists from the seeds.
// easy = popular recordings, hard = deep cuts; the mode follows "Qué tan diferente".
function radioPrompts(intent, novelty) {
  const clean = x => String(x).replace(/[():,]/g, ' ').replace(/\s+/g, ' ').trim();
  const mode = intent.obscure ? 'hard' : intent.popular ? 'easy' : novelty < 35 ? 'easy' : novelty < 70 ? 'medium' : 'hard';
  const out = [];
  const extra = [intent.instrumental && 'instrumental', intent.vocals === 'female' && 'female vocalists'].filter(Boolean);
  for (const g of intent.genres.slice(0, 2)) out.push(`tag:(${[g, ...extra].map(clean).join(', ')})`);
  const tags = [...new Set(intent.moods.flatMap(md => md.tags || []))].slice(0, 3);
  if (tags.length) out.push(`tag:(${[...new Set([...tags, ...(intent.genres.length ? [] : extra)])].map(clean).join(', ')})::or`);
  for (const a of [...intent.artists, ...intent.maybe].slice(0, 3)) out.push(`artist:(${clean(a)})`);
  return out.slice(0, 4).map(prompt => ({ prompt, mode }));
}

// Tempo window for the prompt: the narrowest bpm range among the moods. Half/double time counts as a fit (85 bpm hip hop runs fine at 170).
function tempoRange(intent) {
  const rs = intent.moods.map(md => md.bpm).filter(Boolean);
  if (!rs.length) return null;
  return [Math.max(...rs.map(r => r[0])), Math.min(...rs.map(r => r[1]))];
}
function tempoFits(bpm, range) {
  if (!range || !bpm) return true;
  const [lo, hi] = range;
  if (lo > hi) return true;
  return [bpm, bpm * 2, bpm / 2].some(b => b >= lo && b <= hi) && (lo === 0 ? bpm <= hi : true);
}

// Playlist order: no artist twice in a row, and sources/scenes alternate so the list doesn't come in clumps.
function orderPlaylist(tracks, key = t => t.artist) {
  const left = [...tracks], out = [];
  while (left.length) {
    const prev = out.at(-1), prev2 = out.at(-2);
    let i = left.findIndex(t => !prev || (key(t) !== key(prev) && (!prev2 || (t.scene || t.why) !== (prev.scene || prev.why) || left.every(x => (x.scene || x.why) === (prev.scene || prev.why)))));
    if (i < 0) i = left.findIndex(t => !prev || key(t) !== key(prev));
    if (i < 0) i = 0;
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

// How many songs one artist may take in a result. Discovered artists: one each.
// Named artists ("canciones de X, Y y Z"): an even share of the list, or a few each when mixed with new artists.
function artistCap({ named, mix, fmt, noRepeat, want }) {
  if (!named) return 1;
  if (noRepeat) return 1;
  if (mix) return fmt === 'playlist' ? 3 : 2;
  return Math.max(2, Math.ceil(want / Math.max(1, named)));
}

if (typeof module !== 'undefined') module.exports = { parseIntent, pickScenes, radioPrompts, tempoRange, tempoFits, orderPlaylist, artistCap, MOODS, GENRES, NEIGHBORS, REGION_CC };
