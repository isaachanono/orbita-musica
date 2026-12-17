import { S, db, isKnownArtist, persist, shazamArtists, tasteList } from './session.js';
import { $, K, TK, shuffle, store } from './util.js';

export async function resolveArtistId(entry) {
  if (entry.id) return entry.id;
  const r = await dz('/search/artist', { q: entry.name, limit: 1 });
  const a = r.data?.[0];
  if (a && K(a.name) === K(entry.name)) { entry.id = a.id; S.knownIds.add(String(a.id)); }
  else entry.id = -1;
  return entry.id;
}

/* ---------- candidate sources ---------- */
export async function fromArtists(names, novelty, s) {
  const cands = [];
  const seeds = names.slice(0, 4), per = seeds.length > 2 ? 15 : 25;
  await pool(seeds, 2, async name => {
    const r = await dz('/search/artist', { q: name, limit: 1 });
    const seed = r.data?.[0]; if (!seed) return;
    s.seedIds.add(seed.id);
    const rel = (await dz(`/artist/${seed.id}/related`, { limit: per })).data || [];
    const near = rel.map(a => ({ artist: a, why: `Cercano a ${seed.name}`, hop: 1, via: seed.name, src: 'deezer' }));
    let far = [];
    if (novelty >= 35) {
      const via = shuffle(rel).slice(0, novelty >= 70 ? 5 : 3);
      const res = await pool(via, 5, v => dz(`/artist/${v.id}/related`, { limit: 15 }).then(x => (x.data || []).map(a => ({ artist: a, why: `A 2 pasos de ${seed.name} (vía ${v.name})`, hop: 2, via: seed.name, src: 'deezer' }))));
      far = res.flat().filter(Boolean).filter(c => !rel.some(r => r.id === c.artist.id));
    }
    if (novelty < 35) cands.push(...near);
    else if (novelty < 70) cands.push(...near.filter(c => (c.artist.nb_fan || 0) < 1500000), ...far);
    else cands.push(...far, ...near.filter(c => (c.artist.nb_fan || 0) < 300000));
  });
  return cands;
}

export async function fromScenes(scenes, intent) {
  const mod = [intent.region, intent.era].filter(Boolean).join(' ');
  const qual = [intent.instrumental && 'instrumental', intent.vocals === 'female' && 'female vocals'].filter(Boolean).join(' ');
  const res = await pool(scenes, 4, async sc => {
    // Most specific first ("drum and bass running mexico"), then drop qualifiers until Deezer has playlists for it.
    const tries = [...new Set([[sc.term, sc.ctx, qual, mod], [sc.term, sc.ctx, qual], [sc.term, mod], [sc.term]].map(x => x.filter(Boolean).join(' ').trim()))];
    let pls = [], used = '';
    for (const q of tries) { pls = ((await dz('/search/playlist', { q, limit: 15 })).data || []).filter(p => p.nb_tracks >= 15); used = q; if (pls.length >= 2) break; }
    pls = shuffle(pls).slice(0, 2);
    const label = used !== sc.term && sc.ctx && used.includes(sc.ctx) ? `${sc.term} · ${sc.ctx}` : sc.term;
    const tracks = await pool(pls, 2, p => dz(`/playlist/${p.id}/tracks`, { limit: 100 }).then(x => (x.data || []).map(t => ({ track: t, artist: t.artist, why: sc.far ? `Escena «${label}», vecina de ${sc.from}` : `Escena «${label}»`, scene: sc.term, src: 'escena' }))));
    return tracks.flat().filter(Boolean);
  });
  return res.filter(Boolean).flat();
}

// Similar artists from open libraries: ListenBrainz (listening sessions) and Last.fm (only via the gateway node).
export async function fromLibs(s) {
  const seeds = s.intent.artists.length ? shuffle(s.intent.artists).slice(0, 2)
    : s.useTaste ? shuffle((s.intent.shazam ? shazamArtists() : tasteList()).slice(0, 20)).slice(0, 2).map(e => e.name) : [];
  const res = await pool(seeds, 2, async seed => {
    const names = new Map();
    const mb = await soft('musicbrainz', MB.artist(seed), null);
    if (mb?.mbid) (await soft('listenbrainz', lbSimilar(mb.mbid))).forEach(n => names.set(K(n), { n, src: 'ListenBrainz' }));
    (await soft('lastfm', lfmSimilar(seed))).forEach(n => { if (!names.has(K(n))) names.set(K(n), { n, src: 'Last.fm' }); });
    const pick = shuffle([...names.values()].slice(s.novelty >= 60 ? 5 : 0)).filter(x => !db.artists[K(x.n)] && !s.exclude.has(K(x.n)) && K(x.n) !== K(seed)).slice(0, 8);
    const found = await pool(pick, 4, async x => { const a = (await dz('/search/artist', { q: x.n, limit: 1 })).data?.[0]; return a && K(a.name) === K(x.n) ? { a, src: x.src } : null; });
    return found.filter(Boolean).map(({ a, src }) => ({ artist: a, why: `${src === 'Last.fm' ? 'Similar a' : 'Se escucha junto a'} ${seed} · ${src}`, hop: 1, via: seed, scene: 'lib:' + seed, taste: !s.intent.artists.length, src: src === 'Last.fm' ? 'lastfm' : 'listenbrainz' }));
  });
  return res.filter(Boolean).flat();
}

// Taste: related artists of what you already listen to (imported playlists + likes).
export async function fromTaste(s) {
  const top = (s.intent.shazam ? shazamArtists() : tasteList()).slice(0, 40);
  if (!top.length) return [];
  const verb = s.intent.shazam ? 'Porque shazameaste' : 'Porque escuchas';
  const picks = [];
  const bag = top.flatMap(e => Array(Math.min(6, Math.ceil(e.n))).fill(e));
  while (picks.length < Math.min(4, top.length) && bag.length) {
    const e = bag.splice(Math.floor(Math.random() * bag.length), 1)[0];
    if (!picks.includes(e)) picks.push(e);
  }
  const res = await pool(picks, 4, async e => {
    const id = await resolveArtistId(e); if (!id || id < 0) return [];
    const rel = (await dz(`/artist/${id}/related`, { limit: 20 })).data || [];
    rel.forEach(a => { if (!s.tasteNear.has(a.id)) s.tasteNear.set(a.id, e.name); });
    let out = rel.map(a => ({ artist: a, why: `${verb} ${e.name}`, hop: 1, taste: true, via: e.name, src: 'gustos' }));
    if (s.novelty >= 60 && rel.length) {
      const v = shuffle(rel)[0];
      const far = (await dz(`/artist/${v.id}/related`, { limit: 15 })).data || [];
      far.forEach(a => { if (!s.tasteNear.has(a.id)) s.tasteNear.set(a.id, e.name); });
      out = out.concat(far.map(a => ({ artist: a, why: `Más allá de ${e.name} (vía ${v.name})`, hop: 2, taste: true, via: e.name, src: 'gustos' })));
    }
    return out;
  });
  persist();
  return res.filter(Boolean).flat();
}

// Unknown songs by artists you already know (or name in the prompt): top tracks + deeper album cuts.
export const NOT_CUT = /\b(remix|remixed|live|en vivo|karaoke|instrumental|acapella|sped up|slowed)\b/i;
export async function fromDeep(s) {
  const named = s.intent.deep.map(name => ({ name }));
  const mine = s.intent.deepTaste ? shuffle(tasteList().slice(0, 40)).slice(0, 6) : [];
  const res = await pool([...named, ...mine].slice(0, 8), 4, async e => {
    let a;
    if (db.artists[K(e.name)]) { const id = await resolveArtistId(db.artists[K(e.name)]); if (id > 0) a = await dz(`/artist/${id}`); }
    if (!a) a = (await dz('/search/artist', { q: e.name, limit: 1 })).data?.[0];
    if (!a) return [];
    s.seedIds.add(a.id);
    const [top, albums] = await Promise.all([dz(`/artist/${a.id}/top`, { limit: 50 }), dz(`/artist/${a.id}/albums`, { limit: 50 })]);
    const al = shuffle((albums.data || []).filter(x => x.record_type !== 'single')).slice(0, s.novelty >= 60 ? 4 : 2);
    const cuts = await pool(al, 3, x => dz(`/album/${x.id}/tracks`, { limit: 60 }).then(r => (r.data || []).map(t => ({ ...t, album: { id: x.id, title: x.title, cover_medium: x.cover_medium, cover_big: x.cover_big } }))));
    const hits = (top.data || []).slice(s.novelty >= 50 ? 5 : 0).map(t => ({ t, why: `Otra de ${a.name} que no tienes registrada` }));
    const deep = cuts.flat().filter(Boolean).map(t => ({ t, why: `De «${t.album.title}» · ${a.name}` }));
    const seen = new Set();
    const cut = s.intent.instrumental ? /\b(remix|remixed|live|en vivo|karaoke|acapella|sped up|slowed)\b/i : NOT_CUT;
    return [...hits, ...deep].filter(({ t }) => t.artist?.id === a.id && !cut.test(t.title) && !S.knownTracks.has(TK(a.name, t.title)) && !seen.has(K(t.title_short || t.title)) && seen.add(K(t.title_short || t.title)))
      .map(({ t, why }) => ({ track: t, artist: a, why, deep: true, scene: 'deep:' + a.id, src: 'profundo', named: !!named.find(n => K(n.name) === K(e.name)) }));
  });
  return res.filter(Boolean).flat();
}

// Every Noise genre pages list artists by popularity; read them through the public reader and match on Deezer.
export async function enArtists(genre) {
  const cache = store.get('descubre:en', {});
  if (cache[genre]) return cache[genre];
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await readPage('https://everynoise.com/engenremap-' + enSlug(genre) + '.html', { signal: ctl.signal });
    if (!r.ok) throw new Error('everynoise ' + r.status);
    const names = [...(await r.text()).matchAll(/^(.+?)\[»\]\(https:\/\/everynoise\.com\/artistprofile/gm)].map(m => m[1].trim()).filter(Boolean);
    const keys = Object.keys(cache); if (keys.length > 30) delete cache[keys[0]];
    cache[genre] = names; try { store.set('descubre:en', cache); } catch {}
    return names;
  } catch (e) {
    reportFail('everynoise-scrape', e);
    const snap = await enSnapshot(genre);
    if (snap?.length) return snap;
    throw e;
  } finally { clearTimeout(tm); }
}
// Fallback: data/everynoise/<first letter>.json holds the top 30 artists of every genre (Every Noise has been frozen since 2023).
export const enShards = {};
export async function enSnapshot(genre) {
  const c = /^[a-z]/.test(enSlug(genre)) ? enSlug(genre)[0] : '0';
  enShards[c] ||= fetch(`data/everynoise/${c}.json`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  return (await enShards[c])[genre] || null;
}
export async function fromEveryNoise(scenes, s) {
  const gs = [...new Set(scenes.map(sc => enFind(sc.term)?.g).filter(Boolean))].slice(0, 2);
  const res = await pool(gs, 2, async g => {
    const names = await enArtists(g);
    const start = Math.floor(names.length * (s.novelty / 100) * 0.6);
    const pick = shuffle(names.slice(start)).filter(n => !db.artists[K(n)] && !s.exclude.has(K(n))).slice(0, 8);
    const found = await pool(pick, 4, async n => { const a = (await dz('/search/artist', { q: n, limit: 1 })).data?.[0]; return a && K(a.name) === K(n) ? a : null; });
    return found.filter(Boolean).map(a => ({ artist: a, why: `Mapa Every Noise · «${g}»`, hop: 1, scene: 'en:' + g, src: 'everynoise' }));
  });
  return res.filter(Boolean).flat();
}

// ListenBrainz Radio: real recordings for the prompt's tags (genre + mood) and seed artists, from popular (easy) to deep cuts (hard).
// Recordings come as "artist – title" and are matched on Deezer for the preview.
const dzFind = async (artist, title) => {
  const r = (await dz('/search', { q: `artist:"${artist.replace(/"/g, '')}" track:"${title.replace(/"/g, '')}"`, limit: 3 })).data || [];
  return r.find(x => K(x.artist?.name) === K(artist)) || null;
};
export async function fromRadio(s) {
  const prompts = radioPrompts(s.intent, s.novelty);
  const seeds = new Set([...s.intent.artists, ...s.intent.maybe].map(K));
  const res = await pool(prompts, 2, async ({ prompt, mode }) => {
    const recs = await lbRadio(prompt, mode);
    const byTag = prompt.startsWith('tag:');
    const fresh = shuffle(recs.filter(x => !db.artists[K(x.artist)] && !(db.nope || []).includes(K(x.artist)) && !s.exclude.has(K(x.artist)) && !seeds.has(K(x.artist)) && !S.knownTracks.has(TK(x.artist, x.title))));
    const one = new Map(); fresh.forEach(x => one.has(K(x.artist)) || one.set(K(x.artist), x));
    const found = await pool([...one.values()].slice(0, 10), 5, x => dzFind(x.artist, x.title));
    const label = prompt.replace(/^(tag|artist):\(|\)(::or)?$/g, '');
    return found.filter(Boolean).map(t => ({ track: t, artist: t.artist, why: byTag ? `Radio ListenBrainz · «${label}»` : `Radio ListenBrainz desde ${label}`, hop: byTag ? 1 : 2, scene: 'radio:' + label, src: 'radio', via: byTag ? null : label }));
  });
  return res.filter(Boolean).flat();
}

// Region + genre ("rock mexicano", "jazz de Nigeria"): MusicBrainz knows where artists are from.
export async function fromRegion(s, scenes) {
  const cc = REGION_CC[s.intent.region]; if (!cc) return [];
  const tags = [...new Set([...s.intent.genres, ...scenes.map(x => x.term)])].slice(0, 2);
  const res = await pool(tags.length ? tags : [''], 1, async tag => {
    const names = await MB.tagArtists(tag, cc);
    const pick = shuffle(names.filter(n => !db.artists[K(n)] && !s.exclude.has(K(n)) && !(db.nope || []).includes(K(n)))).slice(0, 8);
    const found = await pool(pick, 4, async n => { const a = (await dz('/search/artist', { q: n, limit: 1 })).data?.[0]; return a && K(a.name) === K(n) ? a : null; });
    return found.filter(Boolean).map(a => ({ artist: a, why: `${tag ? `«${tag}» ` : ''}de ${s.intent.region} · MusicBrainz`, hop: 1, scene: 'mb:' + tag + cc, src: 'musicbrainz' }));
  });
  return res.filter(Boolean).flat();
}

// "con Bad Bunny y Feid": names the parser couldn't be sure of. Only exact catalogue matches count as artists.
export async function resolveMaybe(intent) {
  if (!intent.maybe?.length) return { found: [], missing: [] };
  const res = await pool(intent.maybe, 4, async n => { const a = (await dz('/search/artist', { q: n, limit: 3 })).data?.find(x => K(x.name) === K(n)); return a ? a.name : null; });
  const found = res.filter(Boolean), missing = intent.maybe.filter((n, i) => !res[i]);
  for (const n of found) { if (!intent.deep.some(d => K(d) === K(n))) intent.deep.push(n); if (!intent.artists.some(d => K(d) === K(n))) intent.artists.push(n); }
  intent.maybe = []; intent.missing = missing;
  if (found.length) intent.mix = true;
  return { found, missing };
}

// "sin reggaeton": the genre's best-known artists (Every Noise snapshot, local file) and named artists are left out.
async function avoidSet(s) {
  if (s.avoidNames) return s.avoidNames;
  const set = new Set((s.intent.avoid?.artists || []).map(K));
  for (const g of s.intent.avoid?.genres || []) {
    const e = enFind(g)?.g; if (!e) continue;
    const names = store.get('descubre:en', {})[e] || await enSnapshot(e).catch(() => null) || [];
    names.forEach(n => set.add(K(n)));
  }
  return (s.avoidNames = set);
}

// Tempo from Deezer's track endpoint (bpm is 0 when unknown: unknown passes).
const bpmCache = new Map();
export async function withBpm(items) {
  await pool(items.filter(it => it.track && !bpmCache.has(it.track.id)), 6, async it => { const t = await dz(`/track/${it.track.id}`); bpmCache.set(it.track.id, +t.bpm || 0); });
  return items.map(it => ({ ...it, bpm: bpmCache.get(it.track?.id) || 0 }));
}

export const ckey = c => c.deep ? 't' + c.track.id : c.artist.id;
const SRC_NAMES = { deezer: 'Deezer', escena: 'escenas', everynoise: 'Every Noise', listenbrainz: 'ListenBrainz', lastfm: 'Last.fm', radio: 'Radio ListenBrainz', musicbrainz: 'MusicBrainz', gustos: 'tus gustos' };
export function rank(cands, s) {
  const { novelty } = s;
  const byArtist = new Map();
  const hasContext = s.scenes.length || s.intent.artists.length;
  const avoid = s.avoidNames || new Set();
  // Consensus: an artist that several independent sources point to fits the prompt better than a one-off.
  const agree = new Map();
  for (const c of cands) if (c.artist?.id && !c.deep) (agree.get(c.artist.id) || agree.set(c.artist.id, new Set()).get(c.artist.id)).add(c.src || 'otra');
  for (const c of cands) {
    const a = c.artist; if (!a || !a.id) continue;
    if (avoid.has(K(a.name))) continue;
    if (!c.deep && (s.seedIds.has(a.id) || isKnownArtist(a) || s.exclude.has(K(a.name)))) continue;
    if (c.track && (!c.track.readable || S.knownTracks.has(TK(a.name, c.track.title)))) continue;
    const pop = c.track ? (c.track.rank || 0) / 1e6 : Math.min(1, Math.log10((a.nb_fan || 1) + 1) / 7);
    if (novelty >= 70 && pop > 0.85 && !c.deep) continue;
    const target = 1 - novelty / 100;
    let score = Math.random() * 0.45 + (1 - Math.abs(pop - target * 0.9)) * 0.6 + (c.hop === 2 ? novelty / 250 : 0);
    const srcs = c.deep ? null : agree.get(a.id), n = srcs ? srcs.size : 1;
    score += (n - 1) * 0.22;
    if (c.taste && hasContext) score -= 0.3;
    if (c.named) score += 0.25;
    if (c.src === 'musicbrainz' && s.intent.region) score += 0.35; // the only source that guarantees "from there"
    const near = !c.taste && s.tasteNear.get(a.id);
    const item = { ...c, score, agree: n, agreeWith: n > 1 ? [...srcs].map(x => SRC_NAMES[x] || x) : null };
    if (near) { item.score += 0.35; item.why = `${c.why} · cerca de ${near}`; }
    const key = ckey(c);
    const list = byArtist.get(key) || [];
    list.push(item);
    byArtist.set(key, list);
  }
  const groups = [...byArtist.values()].map(l => l.sort((x, y) => y.score - x.score)[0]);
  groups.sort((x, y) => y.score - x.score);
  const seen = {};
  return groups.map(x => { const k = x.scene || x.why; seen[k] = (seen[k] || 0) + 1; return { ...x, score: x.score - seen[k] * 0.08 }; }).sort((x, y) => y.score - x.score);
}

export async function ensureTrack(items) {
  return (await pool(items, 6, async it => {
    if (it.track) return it;
    const top = (await dz(`/artist/${it.artist.id}/top`, { limit: 5 })).data || [];
    const t = top.find(x => x.readable && x.preview && !S.knownTracks.has(TK(it.artist.name, x.title))) || top[0];
    return t ? { ...it, track: t } : null;
  })).filter(Boolean);
}

export const toTrack = it => {
  const t = it.track, a = it.artist;
  return { id: t.id, title: t.title_short || t.title, artist: a.name, artistId: a.id, album: t.album?.title, albumId: t.album?.id,
    cover: t.album?.cover_medium || t.album?.cover_big, coverBig: t.album?.cover_big || t.album?.cover_xl || t.album?.cover_medium,
    preview: t.preview, link: t.link || `https://www.deezer.com/track/${t.id}`, why: it.why, via: it.via,
    ...(it.scene ? { scene: it.scene } : {}), ...(it.agreeWith ? { agree: it.agreeWith } : {}), ...(it.bpm ? { bpm: it.bpm } : {}) };
};

export function newSession({ intent, fmt, novelty, useTaste, exclude = [], want = 9 }) {
  const named = intent.deep.length + (intent.deepTaste ? 6 : 0);
  return { intent, fmt, novelty, useTaste, want, scenes: [], seedIds: new Set(), tasteNear: new Map(), exclude: new Set(exclude.map(K)),
    queue: [], shownArtists: new Set(), shownAlbums: new Set(), perArtist: new Map(), refills: 0, lock: null, dead: false,
    tempo: fmt === 'artist' || fmt === 'album' ? null : tempoRange(intent),
    cap: { named: artistCap({ named, mix: intent.mix, fmt, noRepeat: intent.noRepeat, want }), other: artistCap({ named: 0, fmt, noRepeat: intent.noRepeat, want }) } };
}
// In a mix, the named artists also seed similar artists ("para correr con canciones de Daft Punk" → artists near Daft Punk).
const seedsOf = s => [...new Set([...s.intent.artists, ...(s.intent.mix ? shuffle(s.intent.deep).slice(0, 2) : [])])];
export const pureDeep = s => (s.intent.deep.length || s.intent.deepTaste) && !s.intent.mix;
export async function gather(s) {
  const scenes = pickScenes(s.intent, s.novelty);
  if (!s.scenes.length) s.scenes = scenes;
  await avoidSet(s);
  if (pureDeep(s)) return soft('profundo', fromDeep(s));
  const [dc, ac, sc, tc, ec, lc, rc, gc] = await Promise.all([
    s.intent.deep.length || s.intent.deepTaste ? soft('profundo', fromDeep(s)) : [],
    seedsOf(s).length ? soft('artistas', fromArtists(seedsOf(s), s.novelty, s)) : [],
    scenes.length ? soft('escenas', fromScenes(scenes, s.intent)) : [],
    s.useTaste ? soft('gustos', fromTaste(s)) : [],
    scenes.length ? soft('everynoise', fromEveryNoise(scenes, s)) : [],
    soft('bibliotecas', fromLibs(s)),
    s.refills <= 2 ? soft('radio', fromRadio(s)) : [],
    s.intent.region && s.refills <= 2 ? soft('region', fromRegion(s, scenes)) : [],
  ]);
  return [...dc, ...ac, ...sc, ...tc, ...ec, ...lc, ...rc, ...gc];
}
export function refill(s) {
  if (s.lock) return s.lock;
  if (s.refills >= 4) return Promise.resolve();
  s.lock = (async () => {
    s.refills++;
    let ranked = rank(await gather(s), s);
    if (!ranked.length && s.novelty >= 70) ranked = rank(await gather(s), { ...s, novelty: 50 });
    const inQ = new Set(s.queue.map(ckey));
    s.queue.push(...ranked.filter(c => !inQ.has(ckey(c)) && (c.deep || !s.shownArtists.has(c.artist.id))));
  })().finally(() => { s.lock = null; });
  return s.lock;
}
const capOf = (s, c) => c.deep ? s.cap.named : s.cap.other;
const full = (s, c) => (s.perArtist.get(c.artist.id) || 0) >= capOf(s, c);
export const stillValid = (s, c) => c.deep ? !S.knownTracks.has(TK(c.artist.name, c.track.title)) && !(s.shownTracks && s.shownTracks.has(String(c.track.id))) && !full(s, c)
  : !s.shownArtists.has(c.artist.id) && !isKnownArtist(c.artist) && !s.exclude.has(K(c.artist.name)) && !full(s, c);
export async function nextItems(s, n) {
  const out = [];
  while (out.length < n) {
    if (s.queue.length < (n - out.length) + 3) await refill(s);
    s.queue = s.queue.filter(c => stillValid(s, c));
    if (!s.queue.length) break;
    let batch = await ensureTrack(s.queue.splice(0, (n - out.length) + 2));
    // Activities with a tempo ("correr", "dormir"): drop songs whose known bpm doesn't fit.
    if (s.tempo) {
      const timed = await soft('deezer', withBpm(batch), batch);
      batch = timed.filter(it => tempoFits(it.bpm, s.tempo));
      s.tempoOff = (s.tempoOff || 0) + timed.length - batch.length;
    }
    for (const it of batch) {
      if (out.length >= n) { s.queue.unshift(it); continue; }
      if (!stillValid(s, it) || S.knownTracks.has(TK(it.artist.name, it.track.title))) continue;
      const shownT = s.shownTracks || (s.shownTracks = new Set());
      const shownK = s.shownTK || (s.shownTK = new Set()), tk = TK(it.artist.name, it.track.title);
      if (shownT.has(String(it.track.id)) || shownK.has(tk)) continue;
      shownT.add(String(it.track.id)); shownK.add(tk);
      if (s.fmt === 'album') { const al = it.track.album?.id; if (!al || s.shownAlbums.has(al)) continue; s.shownAlbums.add(al); }
      s.perArtist.set(it.artist.id, (s.perArtist.get(it.artist.id) || 0) + 1);
      if (!it.deep && s.perArtist.get(it.artist.id) >= s.cap.other) s.shownArtists.add(it.artist.id);
      out.push(it);
    }
  }
  if (s.queue.length < 6 && !s.dead) refill(s);
  return out;
}
