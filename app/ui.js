import './globals.js';
import { playTrack, sameTrack, syncPlaying } from './player.js';
import { newSession, nextItems, pureDeep, resolveMaybe, toTrack } from './ranking.js';
import { DB_KEY, S, addArtist, applyProfile, db, hooks, markKnownTrack, persist, retired, shazamArtists, tasteList } from './session.js';
import { coverflow, cubeSvg } from './motion.js';
import { $, $$, K, TK, cssUrl, esc, flag, icon, links, safeHref, shuffle, sleep, status, toast, uid } from './util.js';

Object.assign(hooks, { refreshCounts, removeSource, renderAll });

/* add-to-playlist menu */
export function openMenu(anchor, tracks) {
  const m = $('#menu');
  const pls = db.playlists;
  m.innerHTML = `<div class="mh">Añadir a playlist</div><button data-new>${icon('plus')}Nueva playlist…</button>` + pls.map(p => `<button data-id="${esc(p.id)}">${icon('list')}${esc(p.name)}</button>`).join('');
  placeMenu(anchor, Math.min(320, 80 + pls.length * 36));
  m.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    let p;
    if (b.hasAttribute('data-new')) { const name = prompt('Nombre de la playlist', 'Mi descubrimiento'); if (!name) return; p = createPlaylist(name); }
    else p = db.playlists.find(x => x.id === b.dataset.id);
    const added = addToPlaylist(p, tracks);
    closeMenu(); toast(added ? `Añadida a «${p.name}»` : `Ya estaba en «${p.name}»`);
  };
  setTimeout(() => document.addEventListener('click', closeMenuOutside), 0);
}
export function placeMenu(anchor, h, w = 230) {
  const m = $('#menu'), r = anchor.getBoundingClientRect();
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - w / 2)) + 'px';
  m.style.top = (r.bottom + h > innerHeight ? Math.max(8, r.top - h) : r.bottom + 4) + 'px';
}
// "Ya lo conozco": ask whether they like the artist; yes → taste profile + map, no → never recommended again.
export function askKnown(anchor, { name, id, title, via }, done) {
  const m = $('#menu');
  m.innerHTML = `<div class="mh q">Ya conoces a ${esc(name)}. ¿Te gusta?</div><button data-k="yes">${icon('heart')}Sí, agrégalo a mis gustos y al mapa</button><button data-k="meh">${icon('known')}Lo conozco, pero no es para mí</button>`;
  placeMenu(anchor, 130, 270);
  m.onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const k = K(name);
    if (b.dataset.k === 'yes') { db.nope = (db.nope || []).filter(x => x !== k); addArtist(name, { id, src: 'liked', w: 3, via }); toast(`${name} quedó en tus gustos y en tu mapa`); }
    else { db.nope = [...new Set([...(db.nope || []), k])]; if (id) S.knownIds.add(String(id)); toast(`Anotado: no te recomiendo más a ${name}`); }
    if (title) markKnownTrack(name, title);
    persist(); closeMenu(); done?.();
  };
  setTimeout(() => document.addEventListener('click', closeMenuOutside), 0);
}
export function closeMenuOutside(e) { if (!$('#menu').contains(e.target)) closeMenu(); }
export function closeMenu() { $('#menu').hidden = true; document.removeEventListener('click', closeMenuOutside); }

/* ---------- discover view ---------- */
export function tile(it, fmt) {
  const t = toTrack(it), a = it.artist;
  let cover = t.coverBig, title = t.title, sub = `<a href="https://www.deezer.com/artist/${esc(a.id)}" class="go" data-open="artist" title="Ver artista">${esc(a.name)}</a>`, q = `${a.name} ${t.title}`;
  if (fmt === 'artist') { cover = a.picture_big || a.picture_medium || `${API}/artist/${a.id}/image?size=big`; title = a.name; sub = `Escucha: ${esc(t.title)}`; q = a.name; }
  if (fmt === 'album') { title = t.album || t.title; q = `${a.name} ${t.album || ''}`; }
  const el = document.createElement('article');
  el.className = `tile ${fmt}`; el.dataset.tid = t.id;
  el.innerHTML = `<div class="art" style="background-image:url('${cssUrl(cover)}')"><button class="pbtn" title="Preview 30 s">${icon('play')}</button></div>
  <div class="meta"><div class="t-title go" data-open="${fmt === 'artist' ? 'artist' : 'album'}" title="Ver más de ${esc(title)}">${esc(title)}</div><div class="t-sub">${sub}</div><div class="why">${esc(it.why)}</div>${agreeBadge(t)}<div class="tags" data-artist="${esc(a.name)}"></div>
  <div class="t-acts">
    <button class="icon-btn" data-a="like" title="Guardar (te doy otra)">${icon('heart')}</button>
    <button class="icon-btn" data-a="known" title="Ya la conozco (te doy otra)">${icon('known')}</button>
    <button class="icon-btn" data-a="swap" title="Otra opción">${icon('swap')}</button>
    <button class="icon-btn" data-a="add" title="Añadir a playlist">${icon('plus')}</button>
    <button class="icon-btn" data-a="more" title="Ver más canciones y abrir en tu servicio">${icon('list')}</button>
    <button class="icon-btn" data-a="seed" title="Añadir ${esc(a.name)} a tu constelación">${icon('orbit')}</button>
    <span class="links"><a href="https://open.spotify.com/search/${encodeURIComponent(q)}" target="_blank" rel="noopener">Spotify</a><a href="https://music.apple.com/us/search?term=${encodeURIComponent(q)}" target="_blank" rel="noopener">Apple</a></span>
  </div></div>`;
  const play = () => playTrack(t, currentTracks());
  el.querySelector('.art').onclick = play;
  el.querySelector('.pbtn').onclick = e => { e.stopPropagation(); play(); };
  const detail = (type, extra = {}) => openDetail({ type, id: type === 'album' ? t.albumId : a.id, via: it.via, trackId: t.id, ...extra });
  el.querySelectorAll('[data-open]').forEach(x => x.onclick = e => { e.preventDefault(); detail(x.dataset.open); });
  el.querySelector('.t-acts').onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const act = b.dataset.a;
    if (act === 'add') { e.stopPropagation(); openMenu(b, [t]); return; }
    if (act === 'more') return detail(fmt === 'artist' ? 'artist' : 'album');
    if (act === 'seed') { addSeed('artist', a.name); return; }
    if (act === 'like' && fmt !== 'track') return detail(fmt, { pick: true, onSaved: () => replaceTile(el) });
    if (act === 'known') { e.stopPropagation(); askKnown(b, { name: a.name, id: a.id, title: t.title, via: it.via }, () => replaceTile(el)); return; }
    if (act === 'like') { like(t); toast('Guardada ♥ — aquí va otra opción'); }
    replaceTile(el);
  };
  el._track = t;
  return el;
}
// Several independent sources pointing to the same artist is the strongest "this fits" signal we have: show it.
export const agreeBadge = t => t.agree?.length > 1 ? `<div class="agree" title="Lo sugieren: ${esc(t.agree.join(', '))}">${icon('spark')}Coinciden ${t.agree.length} fuentes</div>` : '';
export const currentTracks = () => $$('#results [data-tid]').map(el => el._track).filter(Boolean);

export async function enrichTiles() {
  for (const el of $$('#results .tags:not([data-done])')) {
    el.dataset.done = '1';
    const info = await soft('musicbrainz', MB.artist(el.dataset.artist), null);
    if (!info || !el.isConnected) continue;
    el.innerHTML = [...info.genres.slice(0, 2).map(g => `<button type="button" class="tag" data-g="${esc(g)}" title="Buscar ${esc(g)}">${esc(g)}</button>`),
      info.country ? `<span class="tag mut" title="${esc(info.area || info.country)}">${flag(info.country)} ${esc(info.country)}</span>` : '',
      info.begin ? `<span class="tag mut">desde ${esc(info.begin)}</span>` : ''].join('');
    el.querySelectorAll('[data-g]').forEach(b => b.onclick = () => deepSearch(b.dataset.g));
  }
}
export async function replaceTile(el) {
  const s = S.session; if (!s) return;
  el.classList.add('out');
  el.style.pointerEvents = 'none';
  const [nx] = await nextItems(s, 1);
  if (s !== S.session) return;
  if (nx) { const n = tile(nx, s.fmt); el.replaceWith(n); syncPlaying(); enrichTiles(); return n; }
  else { el.remove(); toast('No encontré más opciones con ese prompt; prueba otro'); }
}

export function likeMany(tracks, via = null) {
  const arts = new Map();
  if (S.session) S.session.liked = [...(S.session.liked || []), ...tracks];
  for (const t of tracks) {
    if (!db.liked.some(x => sameTrack(x, t))) db.liked.unshift({ ...t, added: Date.now() });
    S.knownTracks.add(TK(t.artist, t.title));
    arts.set(K(t.artist), t);
  }
  arts.forEach((t, k) => { db.nope = (db.nope || []).filter(x => x !== k); addArtist(t.artist, { id: t.artistId, src: 'liked', w: 3, via: t.via || via }); });
  persist();
}
export const like = t => likeMany([t]);

/* ---------- detail sheet: an artist or album with more previews, links to your service, and pick what to save ---------- */
export const dlg = $('#detail');
export const dzTrack = (x, al, ar) => {
  const a = x.artist || ar, b = x.album || al;
  return { id: x.id, title: x.title_short || x.title, artist: a.name, artistId: a.id, album: b?.title, albumId: b?.id, cover: b?.cover_medium, coverBig: b?.cover_big,
    preview: x.preview, link: x.link || `https://www.deezer.com/track/${x.id}` };
};
export function openIn(kind, name, album, dzUrl) {
  const q = encodeURIComponent(kind === 'album' ? `${name} ${album}` : name), a = (h, l, x = '') => `<a href="${esc(h)}" target="_blank" rel="noopener"${x}>${l}</a>`;
  return `<div class="d-open">Abrir en: ${a(`https://open.spotify.com/search/${q}/${kind === 'album' ? 'albums' : 'artists'}`, 'Spotify', ' data-sp')}${a(`https://music.apple.com/us/search?term=${q}`, 'Apple Music')}${a(`https://music.youtube.com/search?q=${q}`, 'YouTube Music')}${a(`https://music.amazon.com/search/${q}`, 'Amazon Music')}${safeHref(dzUrl) ? a(dzUrl, 'Deezer') : ''}</div>`;
}
export async function openDetail(o, push = true) {
  if (push) S.dStack.push(o);
  dlg.className = 'dlg detail ' + o.type;
  const box = $('#detailBody');
  box.innerHTML = `<button class="icon-btn x" data-x title="Cerrar">${icon('x')}</button><div class="d-load">Cargando…</div>`;
  box.querySelector('[data-x]').onclick = closeDetail;
  if (!dlg.open) dlg.showModal();
  try { await (o.type === 'album' ? albumDetail(o) : artistDetail(o)); }
  catch { if (S.dStack.at(-1) === o) box.querySelector('.d-load').textContent = 'No pude cargar esto desde Deezer. Intenta de nuevo.'; }
}
export function closeDetail() { S.dStack = []; if (dlg.open) dlg.close(); }
dlg.addEventListener('close', () => { S.dStack = []; });
dlg.addEventListener('click', e => { if (e.target === dlg) closeDetail(); });
export async function artistDetail(o) {
  const [a, top, als] = await Promise.all([dz(`/artist/${o.id}`), dz(`/artist/${o.id}/top`, { limit: 15 }), dz(`/artist/${o.id}/albums`, { limit: 40 }).catch(() => ({ data: [] }))]);
  if (S.dStack.at(-1) !== o) return;
  const seen = new Set(), albums = (als.data || []).sort((x, y) => (y.record_type === 'album') - (x.record_type === 'album') || String(y.release_date).localeCompare(String(x.release_date)))
    .filter(x => { const k = K(x.title.replace(/\s*[([].*$/, '')); return !seen.has(k) && seen.add(k); }).slice(0, 12);
  renderDetail(o, { img: a.picture_big || a.picture_medium, kind: 'Artista', title: a.name, artist: a, albums,
    sub: `${(a.nb_fan || 0).toLocaleString('es-MX')} fans en Deezer${a.nb_album ? ` · ${esc(a.nb_album)} lanzamientos` : ''}`,
    open: openIn('artist', a.name, '', a.link || `https://www.deezer.com/artist/${a.id}`), tracks: (top.data || []).filter(x => x.readable !== false).map(x => dzTrack(x)) });
}
export async function albumDetail(o) {
  const al = await dz(`/album/${o.id}`);
  let rows = al.tracks?.data || [];
  while (rows.length < Math.min(al.nb_tracks || 0, 500)) {
    const r = await soft('deezer', dz(`/album/${o.id}/tracks`, { index: rows.length, limit: 100 }), null);
    if (!r?.data?.length) break;
    rows = rows.concat(r.data);
  }
  if (S.dStack.at(-1) !== o) return;
  renderDetail(o, { img: al.cover_big || al.cover_medium, kind: { single: 'Sencillo', ep: 'EP', compile: 'Compilación' }[al.record_type] || 'Álbum', title: al.title, artist: al.artist,
    sub: `<a href="#" data-artist="${esc(al.artist.id)}">${esc(al.artist.name)}</a>${al.release_date ? ` · ${esc(al.release_date.slice(0, 4))}` : ''} · ${esc(al.nb_tracks)} canciones`,
    facts: (al.genres?.data || []).map(g => `<button type="button" class="chip g" data-g="${esc(g.name)}">${esc(g.name)}</button>`).join(''),
    open: openIn('album', al.artist.name, al.title, al.link), tracks: [...new Map(rows.map(x => [x.id, x])).values()].map(x => dzTrack(x, al, al.artist)) });
}
export function renderDetail(o, d) {
  const box = $('#detailBody'), name = d.artist.name, known = !!db.artists[K(name)];
  const isNew = t => !S.knownTracks.has(TK(t.artist, t.title));
  box.innerHTML = `${S.dStack.length > 1 ? `<button class="icon-btn back" data-back title="Atrás">←</button>` : ''}<button class="icon-btn x" data-x title="Cerrar">${icon('x')}</button>
    <div class="d-head"><div class="d-img" style="background-image:url('${cssUrl(d.img)}')"></div><div><div class="d-kind">${d.kind}${known ? ' · ya está en tus gustos' : ''}</div><h3>${esc(d.title)}</h3><div class="d-sub">${d.sub}</div><div class="facts" data-facts>${d.facts || ''}</div></div></div>
    ${d.open}
    ${o.pick ? `<div class="d-ask">${o.type === 'album' ? 'Lo guardo completo. Desmarca las canciones que no quieras.' : `Agrego a ${esc(name)} a tus gustos y a tu mapa, junto con las canciones que marques.`}</div>` : ''}
    <h4>${o.type === 'album' ? 'Canciones' : 'Canciones más escuchadas'}</h4><div class="d-tracks"></div>
    ${d.albums?.length ? `<h4>Álbumes</h4><div class="d-albums">${d.albums.map(x => `<button type="button" data-al="${esc(x.id)}"><i style="background-image:url('${cssUrl(x.cover_medium)}')"></i><b title="${esc(x.title)}">${esc(x.title)}</b><small>${esc(String(x.release_date || '').slice(0, 4))}</small></button>`).join('')}</div>` : ''}
    <div class="d-foot"><label class="chk"><input type="checkbox" data-all> Todas</label><button class="btn" data-pl>${icon('plus')}Añadir a playlist</button><button class="btn primary" data-save></button></div>`;
  const list = d.tracks, rows = [];
  let preset = o.pick ? (o.type === 'album' ? list.filter(isNew) : [list.find(t => String(t.id) === String(o.trackId)), ...list.filter(isNew)].filter(Boolean).slice(0, 5)) : [];
  preset = new Set(preset.map(t => t.id));
  list.forEach((t, i) => {
    if (!isNew(t)) t.why = 'ya la conoces';
    const r = trackRow(t, i, list, [{ a: 'heart', t: 'Guardar esta', fn: b => { likeMany([t], o.via); b.disabled = true; toast(`Guardada: ${t.title}`); } }]);
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = preset.has(t.id); cb.title = 'Marcar'; cb.onchange = upd;
    r.querySelector('.n').replaceChildren(cb);
    rows.push({ t, cb }); box.querySelector('.d-tracks').appendChild(r);
  });
  if (!list.length) box.querySelector('.d-tracks').innerHTML = '<p class="empty">Deezer no tiene canciones de esto.</p>';
  const all = box.querySelector('[data-all]'), save = box.querySelector('[data-save]');
  const picked = () => rows.filter(r => r.cb.checked).map(r => r.t);
  function upd() {
    const n = picked().length, songs = `${n} ${n === 1 ? 'canción' : 'canciones'}`;
    all.checked = n > 0 && n === rows.length;
    save.textContent = o.type === 'artist' ? (n ? `Guardar artista + ${songs}` : known ? 'Guardar' : 'Agregar artista a mis gustos') : !n ? 'Marca canciones para guardar' : n === rows.length ? `Guardar álbum completo (${n})` : `Guardar ${songs}`;
    save.disabled = o.type === 'album' ? !n : known && !n;
  }
  all.onchange = () => { rows.forEach(r => r.cb.checked = all.checked); upd(); };
  upd();
  save.onclick = () => {
    const sel = picked();
    likeMany(sel, o.via);
    if (o.type === 'artist') { db.nope = (db.nope || []).filter(x => x !== K(name)); addArtist(name, { id: d.artist.id, src: 'liked', w: 3, via: o.via }); persist(); }
    toast(o.type === 'artist' ? `${name} quedó en tus gustos y en tu mapa${sel.length ? ` con ${sel.length} ${sel.length === 1 ? 'canción guardada' : 'canciones guardadas'}` : ''}` : `Guardé ${sel.length} ${sel.length === 1 ? 'canción' : 'canciones'} de «${d.title}»`);
    const done = o.onSaved; closeDetail(); done?.();
  };
  box.querySelector('[data-pl]').onclick = e => { e.stopPropagation(); const sel = picked(); sel.length ? openMenu(e.currentTarget, sel) : toast('Marca al menos una canción'); };
  box.querySelector('[data-x]').onclick = closeDetail;
  box.querySelector('[data-back]')?.addEventListener('click', () => { S.dStack.pop(); openDetail(S.dStack.at(-1), false); });
  box.querySelectorAll('[data-al]').forEach(b => b.onclick = () => openDetail({ type: 'album', id: b.dataset.al, via: o.via }));
  box.querySelectorAll('[data-artist]').forEach(b => b.onclick = e => { e.preventDefault(); openDetail({ type: 'artist', id: b.dataset.artist, via: o.via }); });
  const facts = box.querySelector('[data-facts]');
  const bindG = () => facts.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { closeDetail(); deepSearch(b.dataset.g); });
  bindG();
  if (o.type === 'artist') MB.artist(name).then(info => {
    if (!info || S.dStack.at(-1) !== o) return;
    facts.innerHTML = [...info.genres.slice(0, 4).map(g => `<button type="button" class="chip g" data-g="${esc(g)}">${esc(g)}</button>`), info.country ? `<span class="chip">${flag(info.country)} ${esc(info.area || info.country)}</span>` : '', info.begin ? `<span class="chip">desde ${esc(info.begin)}</span>` : ''].join('');
    bindG();
  }).catch(() => {});
  if (Spotify.connected()) Spotify.findUrl(o.type, name, o.type === 'album' ? d.title : '').then(u => { const l = box.querySelector('[data-sp]'); if (u && l && safeHref(u)) l.href = u; }).catch(() => {});
  syncPlaying();
}

export function skeleton(n) { $('#results').innerHTML = Array.from({ length: n }, () => `<div class="tile skel"><div class="art"></div><div class="meta"><i></i><i></i></div></div>`).join(''); }

// "Entendí": every part of the reading is a chip; × removes it and runs again with the rest (no re-parsing).
export function showIntent(s) {
  const { intent, fmt } = s;
  const fmtName = { track: 'canciones', artist: 'artistas', album: 'álbumes', playlist: 'playlist' }[fmt];
  const rm = (kind, v = '') => `<button type="button" class="rm" data-rm="${esc(kind)}" data-v="${esc(v)}" title="Quitar y volver a buscar">${icon('x')}</button>`;
  const chip = (cls, html, kind, v) => `<span class="chip ${cls}">${html}${kind ? rm(kind, v) : ''}</span>`;
  const chips = [
    `<span class="lbl">Entendí</span>`,
    ...intent.moods.map(m => chip('', esc(m.label), 'mood', m.label)),
    ...intent.deep.filter(a => !intent.artists.includes(a)).map(a => chip('g', `canciones de ${esc(a)}`, 'deep', a)),
    ...intent.artists.map(a => chip('', `${intent.deep.includes(a) ? 'con' : 'como'} ${esc(a)}`, 'artist', a)),
    intent.deepTaste ? chip('g', 'canciones nuevas de tus artistas', 'deepTaste') : '',
    ...s.scenes.map(x => chip('g', `${esc(x.term)}${x.far ? ` <small>vecina de ${esc(x.from)}</small>` : ''}`, 'scene', x.term)),
    ...(intent.avoid?.genres || []).map(g => chip('no', `sin ${esc(g)}`, 'avoidG', g)),
    ...(intent.avoid?.artists || []).map(a => chip('no', `sin ${esc(a)}`, 'avoidA', a)),
    intent.instrumental ? chip('', 'instrumental', 'instrumental') : '',
    intent.vocals ? chip('', intent.vocals === 'female' ? 'voz femenina' : 'voz masculina', 'vocals') : '',
    s.tempo ? chip('', `${s.tempo[0] ? `${s.tempo[0]}–` : 'hasta '}${s.tempo[1]} bpm`, 'tempo') : '',
    intent.era ? chip('', esc(intent.era), 'era') : '', intent.region ? chip('', esc(intent.region), 'region') : '',
    intent.obscure ? chip('', 'poco conocido', 'obscure') : intent.popular ? chip('', 'más conocido', 'popular') : '',
    intent.noRepeat ? chip('', 'sin repetir artistas', 'noRepeat') : '',
    intent.shazam ? chip('g', 'desde tus Shazams') : s.useTaste ? chip('g', `${icon('user')} según tus gustos${intent.fromProfile ? ' y tus géneros' : ''}`, 'taste') : '',
    intent.seeded ? chip('g', `${icon('orbit')} constelación (${intent.seeded})`) : '',
    `<span class="chip fmt">→ ${fmtName}</span>`,
    intent.missing?.length ? `<span class="miss">No encontré en el catálogo: ${esc(intent.missing.join(', '))}</span>` : '',
  ];
  $('#intent').innerHTML = chips.join(''); $('#intent').hidden = false;
  $('#intent').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => dropFromIntent(b.dataset.rm, b.dataset.v));
}
function dropFromIntent(kind, v) {
  const s = S.session; if (!s) return;
  const i = structuredClone({ ...s.intent, moods: [] }); i.moods = s.intent.moods.filter(m => !(kind === 'mood' && m.label === v));
  const del = (arr, x) => arr.filter(y => K(y) !== K(x));
  if (kind === 'deep' || kind === 'artist') { i.deep = del(i.deep, v); i.artists = del(i.artists, v); }
  if (kind === 'deepTaste') i.deepTaste = false;
  if (kind === 'scene') { i.genres = del(i.genres, v); i.avoid.genres.push(v); }
  if (kind === 'avoidG') i.avoid.genres = del(i.avoid.genres, v);
  if (kind === 'avoidA') i.avoid.artists = del(i.avoid.artists, v);
  if (['instrumental', 'obscure', 'popular', 'noRepeat'].includes(kind)) i[kind] = false;
  if (['vocals', 'era', 'region'].includes(kind)) i[kind] = null;
  if (kind === 'tempo') i.noTempo = true;
  if (!i.deep.length) i.mix = false;
  i.mix = !!i.deep.length && (i.moods.length || i.genres.length || i.artists.length || i.deep.length > 1);
  run(i, { prompt: $('#prompt').value.trim(), useTaste: kind === 'taste' ? false : s.useTaste });
}

// Refine the current results without rewriting the prompt.
const REFINE = {
  known: { label: 'Más conocido', fn: o => { o.novelty = Math.max(0, o.novelty - 30); } },
  far: { label: 'Más diferente', fn: o => { o.novelty = Math.min(100, o.novelty + 30); } },
  up: { label: 'Más energía', fn: o => { o.intent.moods = [...o.intent.moods.filter(m => !['relajado', 'dormir'].includes(m.label)), ...MOODS.filter(m => m.label === 'energía')]; } },
  down: { label: 'Más calma', fn: o => { o.intent.moods = [...o.intent.moods.filter(m => !['energía', 'ejercicio', 'fiesta'].includes(m.label)), ...MOODS.filter(m => m.label === 'relajado')]; } },
  liked: { label: 'Más como lo que guardé', fn: o => { const names = [...new Set((S.session?.liked || []).map(t => t.artist))]; o.intent.artists = [...new Set([...names, ...o.intent.artists])].slice(0, 4); } },
};
export function renderRefine() {
  const s = S.session, box = $('#refine'); if (!s || pureDeep(s)) { box.hidden = true; return; }
  const keys = ['known', 'far', 'up', 'down', ...(s.liked?.length ? ['liked'] : [])];
  box.innerHTML = `<span class="lbl">Ajustar</span>` + keys.map(k => `<button type="button" class="chip btn-chip" data-ref="${k}">${REFINE[k].label}</button>`).join('');
  box.hidden = false;
  box.querySelectorAll('[data-ref]').forEach(b => b.onclick = () => {
    const o = { intent: structuredClone({ ...s.intent, moods: [] }), novelty: s.novelty };
    o.intent.moods = [...s.intent.moods];
    REFINE[b.dataset.ref].fn(o);
    if (o.novelty !== s.novelty) { nov.value = o.novelty; novLabel(); }
    run(o.intent, { prompt: $('#prompt').value.trim(), useTaste: s.useTaste, novelty: o.novelty });
  });
}

export async function discover() {
  const prompt = $('#prompt').value.trim();
  const useTaste = $('#useTaste').checked && tasteList().length > 0;
  const intent = parseIntent(prompt);
  if (intent.deepTaste && !tasteList().length) { toast('Primero importa tus playlists en Mis gustos'); return; }
  if (intent.shazam && !shazamArtists().length) { toast('Primero importa tus Shazams en Mis gustos'); location.hash = '#gustos'; return; }
  const seeds = db.prefs.seeds || [];
  if (seeds.length) {
    intent.artists = [...new Set([...intent.artists, ...seeds.filter(x => x.t === 'artist').map(x => x.name)])];
    intent.genres = [...new Set([...intent.genres, ...seeds.filter(x => x.t === 'genre').map(x => x.name)])];
    intent.seeded = seeds.length;
  }
  if (!prompt && !seeds.length && useTaste && db.prefs.genres?.length) { intent.genres = shuffle(db.prefs.genres.slice(0, 8).map(x => x.g)).slice(0, 2); intent.fromProfile = true; }
  if (!prompt && !seeds.length && !useTaste && !intent.shazam) { $('#prompt').focus(); toast(tasteList().length ? 'Escribe un prompt o activa “Usar mis gustos”' : 'Escribe un prompt (o importa tus playlists en Mis gustos)'); return; }
  const deep = intent.deep.length || intent.deepTaste;
  if (prompt && !deep && !intent.maybe.length && !intent.shazam && !intent.genres.length && !intent.moods.length && !intent.artists.length && !intent.keywords.length && !intent.region) intent.keywords = [prompt];
  let novelty = +$('#novelty').value;
  if (intent.obscure) novelty = Math.max(novelty, 80);
  if (intent.popular) novelty = Math.min(novelty, 30);
  return run(intent, { prompt, useTaste, novelty });
}

// Runs a search for an already-parsed intent (prompt, chip removal, refine buttons, constellation).
export async function run(intent, { prompt = '', useTaste = false, novelty = +$('#novelty').value } = {}) {
  const chosen = document.querySelector('input[name=format]:checked').value;
  let fmt = chosen === 'auto' ? (intent.format || 'track') : chosen;
  $('#status').classList.add('busy'); $('#status').style.setProperty('--cube', `url("data:image/svg+xml,${encodeURIComponent(cubeSvg(22).replace('<svg', '<svg xmlns=\'http://www.w3.org/2000/svg\''))}")`);
  Telemetry.ev('buscar'); $('#go').disabled = true; $('#actions').hidden = true; $('#legend').hidden = true; $('#intent').hidden = true; $('#refine').hidden = true;
  const want = fmt === 'playlist' ? 25 : 9;
  fmt === 'playlist' ? ($('#results').innerHTML = '') : skeleton(9);
  if (intent.maybe?.length) { status('#status', `Buscando a ${intent.maybe.join(', ')} en el catálogo…`); await soft('deezer', resolveMaybe(intent), null); }
  const deep = intent.deep.length || intent.deepTaste;
  if (deep && !intent.mix && fmt === 'artist') fmt = 'track';
  history.replaceState(null, '', '?' + new URLSearchParams({ q: prompt, f: chosen, n: novelty }) + '#descubrir');
  const s = S.session = newSession({ intent, fmt, novelty, useTaste: (useTaste || intent.shazam) && !(deep && !intent.mix), want });
  if (intent.noTempo) s.tempo = null;
  const named = intent.deep.length;
  status('#status', deep && !intent.mix ? `Buscando canciones que no tienes registradas de ${named > 1 ? `${named} artistas` : 'ese artista'}…`
    : intent.mix ? `Mezclando canciones de ${intent.deep.slice(0, 3).join(', ')} con artistas nuevos que encajan…`
    : s.tempo ? `Buscando escenas y artistas, y revisando el tempo (${s.tempo[0] ? s.tempo[0] + '–' : 'hasta '}${s.tempo[1]} bpm)…`
    : useTaste ? 'Explorando escenas y artistas cercanos a lo que escuchas…' : 'Explorando escenas, radios y artistas relacionados…');
  try {
    const items = await nextItems(s, want);
    if (s !== S.session) return;
    showIntent(s);
    if (!items.length) { $('#results').innerHTML = ''; status('#status', 'No encontré nada nuevo con eso. Quita algo de «Entendí», prueba otras palabras, un género o "como <artista>".'); return; }
    status('#status', '');
    $('#results').innerHTML = '';
    renderRefine();
    if (fmt === 'playlist') { renderDraft(orderPlaylist(items.map(toTrack)), prompt || (intent.seeded ? 'Mi constelación' : '')); return; }
    items.forEach(i => $('#results').appendChild(tile(i, fmt)));
    $('#legend').hidden = false; $('#actions').hidden = false;
    syncPlaying(); enrichTiles();
  } catch (e) {
    console.error(e); $('#results').innerHTML = ''; status('#status', 'Algo falló consultando el catálogo (' + e.message + '). Intenta de nuevo.');
  } finally { if (s === S.session) { $('#go').disabled = false; $('#status').classList.remove('busy'); renderExamples(); } }
}

/* playlist format: an editable draft you can save */
const ORIGIN = [[/^radio:/, 'Radio ListenBrainz'], [/^deep:/, 'Artistas que pediste'], [/^mb:/, 'Por región'], [/^en:/, 'Every Noise'], [/^lib:/, 'Afines'], [/./, 'Escenas']];
const originOf = t => (ORIGIN.find(([re]) => re.test(t.scene || '')) || [, t.why?.startsWith('Porque') ? 'Tus gustos' : 'Afines'])[1];
export function draftSummary(tracks) {
  const by = {}; tracks.forEach(t => { const o = t.scene ? originOf(t) : (t.why?.startsWith('Porque') || t.why?.startsWith('Más allá') ? 'Tus gustos' : 'Afines'); by[o] = (by[o] || 0) + 1; });
  const artists = new Set(tracks.map(t => K(t.artist))).size;
  const agree = tracks.filter(t => t.agree?.length > 1).length;
  return `<b>${tracks.length}</b> canciones · <b>${artists}</b> artistas${agree ? ` · <b>${agree}</b> con varias fuentes de acuerdo` : ''}<span class="mix">${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<i>${esc(k)} ${n}</i>`).join('')}</span>`;
}
export function renderDraft(tracks, prompt) {
  const name = prompt ? prompt.charAt(0).toUpperCase() + prompt.slice(1, 60) : 'Según mis gustos';
  const box = document.createElement('div');
  box.className = 'draft';
  box.innerHTML = `<div class="pl-head">${collage(tracks)}<div class="pl-meta"><small class="mut">Borrador de playlist</small>
    <input class="pl-name" id="draftName" value="${esc(name)}"><div class="draft-sum" id="draftCount"></div>
    <div class="actions left"><button class="btn primary" id="draftSave">${icon('plus')}Guardar en mis playlists</button><button class="btn" id="draftPlay">${icon('play')}Reproducir</button><button class="btn" id="draftMore">${icon('plus')}10 más</button><button class="btn ghost" id="draftOrder">${icon('swap')}Reordenar</button><button class="btn" id="draftSpotify">Guardar y pasar a Spotify</button><button class="btn ghost" id="draftCopy">Copiar lista</button></div>
    <p class="hint">Quita o cambia canciones antes de guardarla. ${icon('known')} = ya la conozco, ${icon('swap')} = otra opción. Nunca van dos seguidas del mismo artista.</p></div></div><div class="tracks" id="draftRows"></div>`;
  $('#results').appendChild(box);
  $('#draftSpotify').hidden = !$('#spPanel') && !Spotify.clientId();
  const draw = () => {
    $('#draftCount').innerHTML = draftSummary(tracks);
    $('#draftRows').innerHTML = '';
    tracks.forEach((t, i) => $('#draftRows').appendChild(trackRow(t, i, tracks, [
      { a: 'known', t: 'Ya la conozco', fn: async () => { addArtist(t.artist, { id: t.artistId }); markKnownTrack(t.artist, t.title); persist(); await swapIn(i); } },
      { a: 'swap', t: 'Otra opción', fn: () => swapIn(i) },
      { a: 'orbit', t: 'Añadir artista a la constelación', fn: () => addSeed('artist', t.artist) },
      { a: 'x', t: 'Quitar', fn: () => { tracks.splice(i, 1); draw(); } },
    ])));
    syncPlaying();
  };
  const swapIn = async i => {
    const [nx] = await nextItems(S.session, 1);
    if (nx) tracks.splice(i, 1, toTrack(nx)); else { tracks.splice(i, 1); toast('No encontré más opciones'); }
    draw();
  };
  draw();
  $('#draftSave').onclick = () => { const p = createPlaylist($('#draftName').value || name); addToPlaylist(p, tracks); toast(`Playlist «${p.name}» guardada`); location.hash = '#playlist/' + p.id; };
  $('#draftPlay').onclick = () => tracks[0] && playTrack(tracks[0], tracks);
  $('#draftCopy').onclick = () => copyList(tracks, $('#draftCopy'));
  $('#draftOrder').onclick = () => { const o = orderPlaylist(shuffle(tracks)); tracks.splice(0, tracks.length, ...o); draw(); };
  $('#draftMore').onclick = async () => {
    const b = $('#draftMore'), s = S.session; b.disabled = true; b.textContent = 'Buscando…';
    const more = (await nextItems(s, 10)).map(toTrack);
    if (s !== S.session) return;
    b.disabled = false; b.innerHTML = `${icon('plus')}10 más`;
    if (!more.length) return toast('Ya no encontré más con ese prompt');
    tracks.push(...more); const o = orderPlaylist(tracks); tracks.splice(0, tracks.length, ...o); draw(); toast(`Agregué ${more.length} canciones`);
  };
  $('#draftSpotify').onclick = () => { const p = createPlaylist($('#draftName').value || name); addToPlaylist(p, tracks); location.hash = '#playlist/' + p.id; sendToSpotify(p); };
}

/* constellation: artists and genres you pin (from cards, drafts or the map) and combine into one search or playlist */
export function addSeed(t, name) {
  const list = db.prefs.seeds || (db.prefs.seeds = []);
  if (list.some(x => x.t === t && K(x.name) === K(name))) { toast(`${name} ya está en tu constelación`); return; }
  list.push({ t, name }); if (list.length > 8) list.shift();
  persist(); renderSeeds(); toast(`${name} quedó en tu constelación`);
}
export function renderSeeds() {
  const list = db.prefs.seeds || [], box = $('#seeds');
  box.hidden = !list.length;
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="seeds-h">${icon('orbit')}<b>Tu constelación</b><span class="mut">se combina con lo que escribas</span></div>
    <div class="seeds-list">${list.map((x, i) => `<span class="chip ${x.t === 'genre' ? 'g' : ''}">${esc(x.name)}<button type="button" class="rm" data-i="${i}" title="Quitar">${icon('x')}</button></span>`).join('')}</div>
    <div class="actions left"><button type="button" class="btn primary sm" data-sp="playlist">${icon('list')}Playlist con esto</button><button type="button" class="btn sm" data-sp="track">Canciones</button><button type="button" class="btn sm" data-sp="artist">Artistas</button><button type="button" class="btn ghost sm" data-clear>Vaciar</button></div>`;
  box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { list.splice(+b.dataset.i, 1); persist(); renderSeeds(); });
  box.querySelector('[data-clear]').onclick = () => { db.prefs.seeds = []; persist(); renderSeeds(); };
  box.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => {
    const r = document.querySelector(`input[name=format][value=${b.dataset.sp}]`); if (r) { r.checked = true; renderExamples(); }
    location.hash = '#descubrir'; discover();
  });
}

$('#form').onsubmit = e => { e.preventDefault(); discover(); };
$('#prompt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); discover(); } };
$('#again').onclick = async () => {
  const s = S.session; if (!s) return;
  $('#again').disabled = true; skeleton(9);
  const items = await nextItems(s, 9);
  $('#again').disabled = false;
  if (s !== S.session) return;
  $('#results').innerHTML = '';
  if (!items.length) { status('#status', 'Ya no encontré más con ese prompt. Prueba otro o sube “qué tan diferente”.'); return; }
  items.forEach(i => $('#results').appendChild(tile(i, s.fmt))); syncPlaying(); enrichTiles();
  scrollTo({ top: $('#intent').offsetTop - 80, behavior: 'smooth' });
};
$('#toPlaylist').onclick = e => openMenu(e.currentTarget, currentTracks());
$('#copy').onclick = () => copyList(currentTracks(), $('#copy'));
export async function copyList(tracks, btn) {
  const txt = tracks.map(t => `${t.artist} - ${t.title}`).join('\n');
  try { await navigator.clipboard.writeText(txt); const o = btn.textContent; btn.textContent = '¡Copiada!'; setTimeout(() => btn.textContent = o, 1500); } catch { prompt('Copia la lista:', txt); }
}
export const nov = $('#novelty');
export const novLabel = () => $('#noveltyLabel').textContent = nov.value < 35 ? 'Cerca' : nov.value < 70 ? 'Medio' : 'Lejos';
nov.oninput = novLabel;
$('#useTaste').onchange = () => { db.prefs.useTaste = $('#useTaste').checked; persist(); };
export function renderExamples() {
  const fmt = document.querySelector('input[name=format]:checked').value;
  const list = suggestPrompts(fmt, { artists: tasteList().slice(0, 30).map(e => e.name), genres: (db.prefs.genres || []).slice(0, 12).map(x => x.g), shazam: db.sources.some(x => x.shazam) });
  const shazam = shazamArtists().length ? `<button type="button" class="quick" data-pl="descubrir desde mis shazams">⚡ Playlist de mis Shazams</button>` : '';
  $('#examples').innerHTML = shazam + list.map(x => `<button type="button">${esc(x)}</button>`).join('');
  $('#examples').querySelectorAll('button').forEach(b => b.onclick = () => b.dataset.pl ? playlistFromSeed(b.dataset.pl) : ($('#prompt').value = b.textContent, discover()));
  $('#prompt').placeholder = 'ej. ' + list[0];
}
$$('input[name=format]').forEach(r => r.addEventListener('change', renderExamples));

/* ---------- track rows (playlists, saved, drafts) ---------- */
export function trackRow(t, i, list, acts) {
  const el = document.createElement('div');
  el.className = 'trow'; el.dataset.tid = t.id;
  el.innerHTML = `<span class="n">${i + 1}</span><div class="th" style="background-image:url('${cssUrl(t.cover)}')">${icon('play')}</div>
    <div class="tt"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.why ? ' · ' + esc(t.why) : ''}</span></div>
    <div class="ra">${acts.map((a, k) => `<button class="icon-btn" data-k="${k}" title="${esc(a.t)}">${icon(a.a)}</button>`).join('')}
    ${t.legacy && safeHref(t.link) ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">Deezer</a>` : ''}<a href="https://open.spotify.com/search/${encodeURIComponent(t.artist + ' ' + t.title)}" target="_blank" rel="noopener">Spotify</a><a href="https://music.apple.com/us/search?term=${encodeURIComponent(t.artist + ' ' + t.title)}" target="_blank" rel="noopener">Apple</a><a href="https://music.youtube.com/search?q=${encodeURIComponent(t.artist + ' ' + t.title)}" target="_blank" rel="noopener">YouTube</a></div>`;
  el.querySelector('.th').onclick = () => playTrack(t, list);
  el.querySelectorAll('[data-k]').forEach(b => b.onclick = e => { e.stopPropagation(); acts[+b.dataset.k].fn(b); });
  return el;
}

/* ---------- playlists ---------- */
export function createPlaylist(name) { const p = { id: uid(), name: name.trim() || 'Nueva playlist', tracks: [], created: Date.now() }; db.playlists.unshift(p); persist(); renderSide(); return p; }
export function addToPlaylist(p, tracks) {
  let n = 0;
  for (const t of tracks) if (!p.tracks.some(x => sameTrack(x, t))) { p.tracks.push({ ...t }); n++; }
  persist(); renderSide(); return n;
}
export function collage(tracks, cls = '') {
  const covers = [...new Set(tracks.map(t => t.coverBig || t.cover).filter(Boolean))];
  if (!covers.length) return `<div class="collage empty ${cls}">${icon('note')}</div>`;
  if (covers.length < 4) return `<div class="collage one ${cls}"><i style="background-image:url('${cssUrl(covers[0])}')"></i></div>`;
  return `<div class="collage ${cls}">${covers.slice(0, 4).map(c => `<i style="background-image:url('${cssUrl(c)}')"></i>`).join('')}</div>`;
}
export function renderSide() {
  $('#sidePlaylists').innerHTML = db.playlists.map(p => { const c = p.tracks.find(t => t.cover)?.cover; return `<a href="#playlist/${esc(p.id)}" data-nav="playlist/${esc(p.id)}"><span class="pl-mini" style="${c ? `background-image:url('${cssUrl(c)}')` : ''}"></span>${esc(p.name)}</a>`; }).join('') || '<span class="hint" style="padding:0 10px">Aún no tienes playlists</span>';
}
export function renderPlaylists() {
  const flow = $('#plFlow'), withCovers = db.playlists.filter(p => p.tracks.some(t => t.cover));
  flow.hidden = withCovers.length < 3;
  if (!flow.hidden) coverflow(flow, withCovers.map(p => ({ cover: p.tracks.find(t => t.coverBig || t.cover)?.coverBig || p.tracks.find(t => t.cover).cover, title: p.name, sub: `${p.tracks.length} canciones`, id: p.id })), it => { location.hash = '#playlist/' + it.id; });
  $('#plGrid').innerHTML = db.playlists.map(p => `<div class="ptile" data-id="${esc(p.id)}">${collage(p.tracks)}<div class="meta"><b>${esc(p.name)}</b><span class="t-sub">${p.tracks.length} canciones</span></div></div>`).join('') || '<p class="empty">Crea una playlist o guarda una desde Descubrir.</p>';
  $$('#plGrid .ptile').forEach(el => el.onclick = () => location.hash = '#playlist/' + el.dataset.id);
}
export function renderPlaylist(id) {
  const p = S.curPl = db.playlists.find(x => x.id === id);
  if (!p) { location.hash = '#playlists'; return; }
  $('#plCover').outerHTML = collage(p.tracks).replace('class="collage', 'id="plCover" class="collage');
  $('#plName').value = p.name;
  $('#plCount').textContent = `${p.tracks.length} canciones`;
  const box = $('#plTracks'); box.innerHTML = '';
  if (!p.tracks.length) box.innerHTML = '<p class="empty">Vacía. Usa “Sugerir canciones” o añade desde Descubrir con el botón +.</p>';
  p.tracks.forEach((t, i) => box.appendChild(trackRow(t, i, p.tracks, [
    { a: 'up', t: 'Subir', fn: () => { if (i) { [p.tracks[i - 1], p.tracks[i]] = [p.tracks[i], p.tracks[i - 1]]; persist(); renderPlaylist(id); } } },
    { a: 'down', t: 'Bajar', fn: () => { if (i < p.tracks.length - 1) { [p.tracks[i + 1], p.tracks[i]] = [p.tracks[i], p.tracks[i + 1]]; persist(); renderPlaylist(id); } } },
    { a: 'x', t: 'Quitar', fn: () => { p.tracks.splice(i, 1); persist(); renderPlaylist(id); renderSide(); } },
  ])));
  syncPlaying();
}
$('#plName').onchange = () => { if (S.curPl) { S.curPl.name = $('#plName').value.trim() || S.curPl.name; persist(); renderSide(); } };
$('#plPlay').onclick = () => S.curPl?.tracks[0] && playTrack(S.curPl.tracks[0], S.curPl.tracks);
$('#plCopy').onclick = () => S.curPl && copyList(S.curPl.tracks, $('#plCopy'));
$('#plExport').onclick = () => S.curPl && download(`${S.curPl.name}.txt`, S.curPl.tracks.map(t => `${t.artist} - ${t.title}`).join('\n'), 'text/plain');
$('#plSpotify').onclick = () => S.curPl && sendToSpotify(S.curPl);
$('#plSpotify').hidden = !$('#spPanel') && !Spotify.clientId();
export const SP_NOT_REGISTERED = 'Tu cuenta de Spotify todavía no está habilitada en Órbita. Mientras la app esté en modo desarrollo de Spotify, solo funcionan las cuentas que el administrador agregó en User Management. Puedes importar con links o archivos sin conectar.';
export const spError = e => e?.message === 'not-registered' ? SP_NOT_REGISTERED : e?.message || String(e);
export async function sendToSpotify(p) {
  if (!p?.tracks.length) { toast('La playlist está vacía'); return; }
  if (!Spotify.clientId()) {
    const p = $('#spPanel');
    if (p) { location.hash = '#gustos'; setTimeout(() => { p.open = true; p.scrollIntoView({ behavior: 'smooth' }); }, 80); toast('Primero configura Spotify (una sola vez)'); }
    else toast('Spotify no está habilitado en esta versión');
    return;
  }
  const st = '#plStatus';
  try {
    status(st, 'Buscando tus canciones en Spotify…');
    const r = await Spotify.exportPlaylist(p, (d, n) => status(st, `Buscando en Spotify… ${d}/${n}`));
    $(st).hidden = false;
    Telemetry.ev('exportar-spotify');
    $(st).innerHTML = `Listo: «${esc(p.name)}» ya está en tu Spotify con ${r.added} canciones${r.missing.length ? ` (no encontré ${r.missing.length}: ${esc(r.missing.slice(0, 3).map(t => t.title).join(', '))}${r.missing.length > 3 ? '…' : ''})` : ''}. ${safeHref(r.url) ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Abrir en Spotify</a>` : ''}`;
  } catch (e) {
    if (e.message === 'auth') { status(st, 'Conectando con Spotify…'); Spotify.connect(p.id).catch(err => status(st, 'No se pudo conectar: ' + err.message)); return; }
    status(st, e.message === 'not-registered' ? SP_NOT_REGISTERED : 'No se pudo crear en Spotify: ' + e.message); renderSpotify();
  }
}
export function renderSpotify() {
  if (!$('#spForm')) return; // panel de Spotify oculto en la beta pública (ver comentario en index.html)
  $('#spRedirect').textContent = Spotify.redirectUri();
  $('#spClient').value = Spotify.clientId();
  const on = Spotify.connected();
  $('#spState').textContent = !Spotify.clientId() ? 'Sin configurar' : on && !Spotify.canRead() ? 'Conectado (vuelve a conectar para leer playlists)' : on ? 'Conectado ✓' : 'Configurado, sin conectar';
  $('#spDisconnect').hidden = !on;
}
if ($('#spForm')) {
  $('#spForm').onsubmit = e => { e.preventDefault(); Spotify.setClientId($('#spClient').value); renderSpotify(); toast($('#spClient').value.trim() ? 'Client ID guardado' : 'Client ID borrado'); };
  $('#spConnect').onclick = () => Spotify.connect('').catch(e => toast(e.message === 'no-client' ? 'Pega primero tu Client ID' : e.message));
  $('#spDisconnect').onclick = () => { Spotify.disconnect(); renderSpotify(); toast('Spotify desconectado en este navegador. Para quitar el permiso por completo: spotify.com/account/apps'); };
}
$('#plDelete').onclick = () => { if (S.curPl && confirm(`¿Eliminar «${S.curPl.name}»?`)) { db.playlists = db.playlists.filter(x => x !== S.curPl); persist(); renderSide(); location.hash = '#playlists'; } };
$('#plSuggest').onclick = async () => {
  const p = S.curPl; if (!p) return;
  const names = [...new Set(p.tracks.map(t => t.artist))];
  if (!names.length && !tasteList().length) { toast('Agrega al menos una canción primero'); return; }
  const btn = $('#plSuggest'); btn.disabled = true;
  $('#plSuggestBox').hidden = false; $('#plSuggestions').innerHTML = '<p class="empty">Buscando canciones que vayan con esta playlist…</p>';
  const intent = { raw: '', genres: [], moods: [], artists: shuffle(names).slice(0, 2), format: 'track', era: null, region: null, keywords: [] };
  const s = newSession({ intent, fmt: 'track', novelty: +nov.value, useTaste: !names.length, exclude: names });
  const items = (await nextItems(s, 9)).map(toTrack);
  btn.disabled = false;
  if (S.curPl !== p) return;
  const box = $('#plSuggestions'); box.innerHTML = items.length ? '' : '<p class="empty">No encontré sugerencias; intenta de nuevo.</p>';
  items.forEach((t, i) => box.appendChild(trackRow(t, i, items, [
    { a: 'plus', t: 'Añadir', fn: b => { addToPlaylist(p, [t]); b.closest('.trow').remove(); renderPlaylist(p.id); toast('Añadida'); } },
    { a: 'known', t: 'Ya la conozco', fn: b => { addArtist(t.artist, { id: t.artistId }); persist(); b.closest('.trow').remove(); } },
  ])));
  syncPlaying();
};
export const newPl = () => { const name = prompt('Nombre de la playlist', 'Nueva playlist'); if (name) { const p = createPlaylist(name); location.hash = '#playlist/' + p.id; } };
$('#newPl').onclick = newPl; $('#newPl2').onclick = newPl;

/* ---------- saved ---------- */
// Library carousel: the albums behind your saved songs, newest first. Picking one plays its songs from your saved list.
export function renderSavedFlow() {
  const flow = $('#savedFlow'), albums = new Map();
  for (const t of db.liked) { const k = t.albumId || K(t.artist + ' ' + (t.album || t.title)); if (!albums.has(k)) albums.set(k, { cover: t.coverBig || t.cover, title: t.album || t.title, sub: t.artist, tracks: [] }); albums.get(k).tracks.push(t); }
  const items = [...albums.values()].slice(0, 40);
  flow.hidden = items.length < 3; if (flow.hidden) return;
  coverflow(flow, items, it => playTrack(it.tracks[0], it.tracks));
}
export function renderSaved() {
  renderSavedFlow();
  const box = $('#savedList'); box.innerHTML = '';
  if (!db.liked.length) { box.innerHTML = '<p class="empty">Aún no guardas nada. Toca ♡ en Descubrir.</p>'; return; }
  db.liked.forEach((t, i) => box.appendChild(trackRow(t, i, db.liked, [
    { a: 'plus', t: 'Añadir a playlist', fn: b => openMenu(b, [t]) },
    { a: 'x', t: 'Quitar de guardados', fn: () => { db.liked.splice(i, 1); persist(); renderSaved(); } },
  ])));
  syncPlaying();
}
$('#savedPlayAll').onclick = () => db.liked[0] && playTrack(db.liked[0], db.liked);
$('#savedToPl').onclick = () => { if (!db.liked.length) return toast('Aún no guardas nada'); const p = createPlaylist('Mis guardados'); addToPlaylist(p, db.liked); location.hash = '#playlist/' + p.id; };

/* ---------- gustos ---------- */
export function registerImport(res, url, extra = {}) {
  const id = uid();
  const keys = new Set(), tks = new Set();
  let n = 0;
  for (const t of res.tracks) {
    t.artists.forEach((a, j) => { const k = addArtist(a, { id: t.ids?.[j], src: id, w: t.w || 1 }); if (k) keys.add(k); });
    if (t.title && t.artists[0]) { const tk = TK(t.artists[0], t.title); S.knownTracks.add(tk); tks.add(tk); n++; }
  }
  db.sources.unshift({ id, url, service: res.service, name: res.name, tracks: n, artists: keys.size, keys: [...tks], date: Date.now(), ...(res.full ? { full: true } : {}), ...extra });
  persist();
  return { n, a: keys.size };
}
// A public page only shows the first ~100 songs; don't replace a complete import (Spotify API or file) with that preview.
// Sources saved before `full` existed count as complete if they have more songs than any preview.
export const keepsFullerImport = (old, res) => !!(old && (old.full || old.tracks > EMBED_CAP) && res.truncated && old.tracks > res.tracks.filter(t => t.title).length);
export const fullerMsg = old => `Ya tienes «${old.name}» completa (${old.tracks} canciones); su página pública solo muestra las primeras. Para actualizarla usa «Elegir de mis playlists de Spotify» o sube el archivo.`;
$('#importForm').onsubmit = async e => {
  e.preventDefault();
  const url = $('#importUrl').value.trim(); if (!url) return;
  if (spotifyUserId(url)) { $('#importUrl').value = ''; $('#profUrl').value = url; $('#profPanel').scrollIntoView({ behavior: 'smooth' }); return importProfile(url); }
  const btn = $('#importBtn'); btn.disabled = true;
  status('#importStatus', 'Leyendo el link… (puede tardar unos segundos)');
  try {
    const res = await importLink(url);
    if (!res.tracks.length) throw new Error('No encontré canciones en ese link.');
    const old = db.sources.find(s => s.url === url && !s.shazam);
    if (keepsFullerImport(old, res)) throw new Error(fullerMsg(old));
    if (old) removeSource(old.id);
    const r = registerImport(res, url);
    Telemetry.ev('importar-' + res.service, res.truncated ? 'incompleta' : '');
    const how = res.service === 'spotify' ? 'Usa «Elegir de mis playlists de Spotify» para leerla completa.' : 'Para leerla completa, exporta la playlist a CSV y usa «Subir archivo».';
    status('#importStatus', `Listo: «${res.name}» — ${r.n} canciones de ${r.a} artistas registradas.${res.truncated ? ` Ojo: ${SERVICES[res.service] || res.service} solo muestra las primeras canciones en su página pública; si tu playlist es más larga, faltan algunas. ${how}` : res.full ? ' (playlist completa)' : ''}`);
    $('#importUrl').value = '';
    renderGustos();
  } catch (err) { status('#importStatus', err.message || 'No pude importar ese link'); }
  finally { btn.disabled = false; }
};
$('#fileImport').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  status('#importStatus', `Leyendo «${f.name}»…`);
  try {
    const tracks = parseFileTracks(await readFileText(f));
    if (!tracks.length) throw new Error('No encontré columnas de canción y artista en ese archivo.');
    const r = registerImport({ service: 'file', name: f.name.replace(/\.[^.]+$/, ''), tracks, full: true }, '');
    Telemetry.ev('importar-archivo');
    status('#importStatus', `Listo: «${f.name}» — ${r.n} canciones de ${r.a} artistas registradas.`);
    renderGustos();
  } catch (err) { status('#importStatus', err.message || 'No pude leer ese archivo'); }
};
export async function pickSpotify() {
  if (!Spotify.clientId()) {
    const p = $('#spPanel');
    if (p) { p.open = true; p.scrollIntoView({ behavior: 'smooth' }); return toast('Primero configura Spotify en «Conectar Spotify» (abajo)'); }
    return toast('Spotify no está habilitado en esta versión');
  }
  if (!Spotify.canRead()) return Spotify.connect('#pick').catch(e => toast(e.message));
  const box = $('#spLists'); box.hidden = false; box.innerHTML = '<p class="empty">Leyendo tus playlists de Spotify…</p>';
  try {
    const lists = await Spotify.myPlaylists();
    box.innerHTML = lists.length ? '' : '<p class="empty">No encontré playlists en tu cuenta.</p>';
    lists.forEach(p => {
      const url = 'https://open.spotify.com/playlist/' + p.id;
      const row = document.createElement('div'); row.className = 'src';
      row.innerHTML = `<span class="badge">Spotify</span><div class="nm"><b>${esc(p.name)}</b><span>${esc(p.n)} canciones${p.owner ? ' · ' + esc(p.owner) : ''}</span></div><button class="btn sm" type="button">${db.sources.some(s => s.url === url) ? 'Actualizar' : 'Importar'}</button>`;
      const btn = row.querySelector('button');
      btn.onclick = async () => {
        btn.disabled = true; btn.textContent = 'Leyendo…';
        try {
          const res = await Spotify.readPlaylist('playlist', p.id);
          const old = db.sources.find(s => s.url === url); if (old) removeSource(old.id);
          const r = registerImport({ service: 'spotify', name: res.name || p.name, tracks: res.tracks, full: true }, url);
          Telemetry.ev('importar-spotify-api');
          btn.textContent = `✓ ${r.n} canciones`; renderGustos();
        } catch (err) { btn.disabled = false; btn.textContent = 'Reintentar'; toast(err.message === 'auth' ? 'Vuelve a conectar Spotify' : err.message); }
      };
      box.appendChild(row);
    });
  } catch (err) { box.innerHTML = `<p class="empty">${esc(err.message === 'auth' ? 'Vuelve a conectar Spotify.' : err.message === 'not-registered' ? SP_NOT_REGISTERED : 'No pude leer tus playlists: ' + err.message)}</p>`; renderSpotify(); }
}
// La lectura de playlists de Spotify solo aparece si el panel de desarrollo está
// en el HTML o ya hay un Client ID guardado (igual que «Pasar a Spotify» arriba).
$('#spPick').hidden = !$('#spPanel') && !Spotify.clientId();
$('#spPick').onclick = pickSpotify;
$('#pasteBtn').onclick = () => {
  const txt = $('#pasteList').value; const tracks = parsePasted(txt);
  if (!tracks.length) return toast('Pega al menos una línea');
  const r = registerImport({ service: 'paste', name: `Lista pegada (${tracks.length})`, tracks }, '');
  $('#pasteList').value = ''; toast(`Agregué ${r.a} artistas`); renderGustos();
};
$('#addArtistForm').onsubmit = e => { e.preventDefault(); const v = $('#addArtist').value.trim(); if (!v) return; addArtist(v, { w: 2 }); persist(); $('#addArtist').value = ''; renderGustos(); };
export function removeSource(id) {
  for (const [k, e] of Object.entries(db.artists)) {
    if (!e.srcs.includes(id)) continue;
    e.srcs = e.srcs.filter(x => x !== id);
    if (e.by?.[id]) { e.n = Math.max(0, e.n - e.by[id]); delete e.by[id]; }
    if (!e.srcs.length) { retired.set(k, { first: e.first, ...(e.via ? { via: e.via } : {}) }); delete db.artists[k]; if (e.id) S.knownIds.delete(String(e.id)); }
  }
  queueMicrotask(() => retired.clear());
  const gone = db.sources.find(s => s.id === id);
  db.sources = db.sources.filter(s => s.id !== id);
  if (gone?.keys) {
    const keep = new Set([...(db.manualTracks || []), ...db.sources.flatMap(s => s.keys || [])]);
    gone.keys.forEach(k => { if (!keep.has(k)) S.knownTracks.delete(k); });
  }
  persist(); renderGustos(); renderExamples();
}
export function renderGustos() {
  const arts = tasteList();
  $('#stats').innerHTML = `<div class="stat"><b>${arts.length}</b><span>artistas que conoces</span></div><div class="stat"><b>${S.knownTracks.size}</b><span>canciones registradas</span></div><div class="stat"><b>${db.sources.length}</b><span>fuentes importadas</span></div><div class="stat"><b>${db.liked.length}</b><span>guardados</span></div>`;
  $('#sources').innerHTML = db.sources.map(s => `<div class="src"><span class="badge">${esc(s.shazam ? 'Shazam' : SERVICES[s.service] || s.service)}</span><div class="nm"><b>${safeHref(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(s.name)}</a>` : esc(s.name)}</b><span>${esc(s.tracks)} canciones · ${esc(s.artists)} artistas · ${new Date(s.date).toLocaleDateString()}</span></div>${safeHref(s.url) ? `<button class="icon-btn" data-re="${esc(s.id)}" title="Actualizar (volver a leer el link)">${icon('swap')}</button>` : ''}<button class="icon-btn" data-src="${esc(s.id)}" title="Quitar esta fuente">${icon('x')}</button></div>`).join('') || '<p class="empty" style="padding:6px 0">Todavía no importas nada.</p>';
  $$('#sources [data-src]').forEach(b => b.onclick = () => removeSource(b.dataset.src));
  $$('#sources [data-re]').forEach(b => b.onclick = () => refreshSource(b.dataset.re, b));
  renderGenres();
  $('#shazamUrl').value = db.prefs.shazamUrl || '';
  if (!$('#profUrl').value) $('#profUrl').value = db.prefs.spProfile || '';
  $('#profBtn').textContent = db.prefs.spProfile ? 'Actualizar perfil' : 'Leer mi perfil';
  $('#shazamBtn').textContent = db.prefs.shazamUrl ? 'Actualizar mis Shazams' : 'Importar mis Shazams';
  $('#artistChips').innerHTML = arts.slice(0, 300).map(e => `<span class="chip n"><a href="#descubrir" data-deep="${esc(e.name)}" title="Canciones de ${esc(e.name)} que no conoces">${esc(e.name)}</a> <em>${Math.round(e.n)}</em><button data-k="${esc(K(e.name))}" title="Olvidar">${icon('x')}</button></span>`).join('') || '<p class="empty" style="padding:6px 0">Sin artistas todavía.</p>';
  $$('#artistChips [data-deep]').forEach(a => a.onclick = e => { e.preventDefault(); deepSearch('más de ' + a.dataset.deep); });
  renderSpotify();
  $$('#artistChips [data-k]').forEach(b => b.onclick = () => { const e = db.artists[b.dataset.k]; if (e?.id) S.knownIds.delete(String(e.id)); delete db.artists[b.dataset.k]; persist(); renderGustos(); });
}
export async function refreshSource(id, btn) {
  const src = db.sources.find(x => x.id === id); if (!src?.url) return;
  if (src.shazam) return importShazam(src.url);
  if (spotifyUserId(src.url)) return importProfile(db.prefs.spProfile || src.url);
  btn.disabled = true; toast('Actualizando «' + src.name + '»…');
  try {
    const res = await importLink(src.url);
    if (!res.tracks.length) throw new Error('No encontré canciones en ese link.');
    if (keepsFullerImport(src, res)) throw new Error(fullerMsg(src));
    removeSource(id); const r = registerImport(res, src.url); renderGustos(); toast(`Actualizada: ${r.n} canciones`);
  } catch (e) { btn.disabled = false; toast(e.message || 'No pude actualizarla'); }
}

export async function importSpotifyPlaylist(id, name, profileId) {
  const url = 'https://open.spotify.com/playlist/' + id;
  const res = await importSpotify('playlist', id);
  const old = db.sources.find(s => s.url === url);
  if (keepsFullerImport(old, res)) return { n: old.tracks, kept: true };
  if (old) removeSource(old.id);
  return { ...registerImport({ ...res, name: res.name || name }, url, profileId ? { profile: profileId } : {}), truncated: res.truncated };
}
export async function importProfile(input) {
  const id = spotifyUserId(input);
  if (!id) return status('#profStatus', 'Pega el link de tu perfil: open.spotify.com/user/…');
  const btn = $('#profBtn'), box = $('#profLists');
  btn.disabled = true; box.hidden = true;
  status('#profStatus', 'Leyendo tu perfil de Spotify… (unos segundos)');
  try {
    const p = await readSpotifyProfile(id);
    db.prefs.spProfile = p.url;
    const rpUrl = p.url + '/recently-played-artists';
    const old = db.sources.find(s => s.url === rpUrl); if (old) removeSource(old.id);
    if (p.artists.length) registerImport({ service: 'spotify', name: `Artistas recientes · ${p.name}`, tracks: p.artists.map(name => ({ title: '', artists: [name], w: 3 })) }, rpUrl, { profile: p.id });
    else persist();
    Telemetry.ev('importar-perfil-spotify', p.artists.length ? 'con-recientes' : 'sin-recientes');
    status('#profStatus', `«${p.name}»: ${p.artists.length ? `registré ${p.artists.length} artistas que escuchas últimamente` : 'tu perfil no muestra artistas recientes (actívalo en Spotify → Configuración → Social → «Artistas escuchados recientemente»)'} y encontré ${p.playlists.length} playlists públicas${p.total > p.playlists.length ? ` de ${p.total} (Spotify solo muestra las primeras)` : ''}. Elige cuáles importar.`);
    renderProfileLists(p);
    renderGustos();
  } catch (e) { status('#profStatus', e.message || 'No pude leer ese perfil'); }
  finally { btn.disabled = false; }
}
export function renderProfileLists(p) {
  const box = $('#profLists'); box.hidden = false; box.innerHTML = '';
  if (!p.playlists.length) { box.innerHTML = '<p class="empty">No tiene playlists públicas. En Spotify, en cada playlist: ··· → Agregar al perfil.</p>'; return; }
  const head = document.createElement('div'); head.className = 'actions left';
  head.innerHTML = `<button class="btn primary sm" type="button">Importar todas (${p.playlists.length})</button>`;
  box.appendChild(head);
  const rows = p.playlists.map(pl => {
    const url = 'https://open.spotify.com/playlist/' + pl.id;
    const row = document.createElement('div'); row.className = 'src';
    row.innerHTML = `<span class="badge">Spotify</span><div class="nm"><b><a href="${esc(url)}" target="_blank" rel="noopener" style="color:inherit">${esc(pl.name)}</a></b><span>${pl.owner ? 'de ' + esc(pl.owner) : 'playlist pública'}</span></div><button class="btn sm" type="button">${db.sources.some(s => s.url === url) ? 'Actualizar' : 'Importar'}</button>`;
    const b = row.querySelector('button');
    const run = async () => {
      b.disabled = true; b.textContent = 'Leyendo…';
      try { const r = await importSpotifyPlaylist(pl.id, pl.name, p.id); b.textContent = `✓ ${r.n} ${r.n === 1 ? 'canción' : 'canciones'}${r.kept ? ' (ya la tenías completa)' : r.truncated ? ' (primeras 100)' : ''}`; return 'ok'; }
      catch (err) {
        // Empty, unavailable or region-locked playlists won't work on retry.
        if (/no regresó canciones/.test(err.message)) { b.textContent = 'Sin canciones visibles'; return 'empty'; }
        b.disabled = false; b.textContent = 'Reintentar'; console.warn(pl.name, err); return 'fail';
      }
    };
    b.onclick = async () => { await run(); renderGustos(); };
    box.appendChild(row);
    return { url, b, run };
  });
  const all = head.querySelector('button');
  all.onclick = async () => {
    all.disabled = true;
    const todo = rows.filter(r => !db.sources.some(s => s.url === r.url));
    let ok = 0, empty = 0, fail = 0;
    const failed = [];
    for (const [i, r] of todo.entries()) {
      all.textContent = `Importando ${i + 1} de ${todo.length}…`;
      const st = await r.run();
      st === 'ok' ? ok++ : st === 'empty' ? empty++ : failed.push(r);
      if (i < todo.length - 1) await sleep(1500);
    }
    // The free reader sometimes answers 429/503 under load; one slower retry recovers most of those.
    for (const [i, r] of failed.entries()) {
      all.textContent = `Reintentando ${i + 1} de ${failed.length}…`;
      await sleep(4000);
      const st = await r.run();
      st === 'ok' ? ok++ : st === 'empty' ? empty++ : fail++;
    }
    renderGustos();
    all.textContent = `✓ ${ok} importadas${empty ? ` · ${empty} sin canciones` : ''}${fail ? ` · ${fail} fallaron (reintenta)` : ''}`;
    all.disabled = !fail;
    Telemetry.ev('importar-perfil-playlists', String(ok));
  };
}
$('#profForm').onsubmit = e => { e.preventDefault(); importProfile($('#profUrl').value || db.prefs.spProfile); };

/* Shazam: the app syncs identified songs to a "My Shazam Tracks" playlist in Spotify or Apple Music; we read that playlist. */
export async function importShazam(url) {
  url = String(url || '').trim(); if (!url) { toast('Pega el link de tu playlist “My Shazam Tracks”'); return; }
  status('#shazamStatus', 'Leyendo tus Shazams…'); $('#shazamBtn').disabled = true;
  try {
    const res = await importLink(url);
    if (!['spotify', 'apple'].includes(res.service)) throw new Error('Usa el link de la playlist “My Shazam Tracks” de Spotify o Apple Music.');
    if (!res.tracks.length) throw new Error('No encontré canciones en esa playlist (¿es pública?).');
    status('#shazamStatus', 'Buscando tus Shazams en el catálogo…');
    const found = await findShazamTracks(res.tracks.filter(t => t.title));
    db.sources.filter(x => x.shazam).forEach(x => removeSource(x.id));
    const r = registerImport({ ...res, name: 'Mis Shazams · ' + SERVICES[res.service] }, url, { shazam: true });
    db.prefs.shazamUrl = url;
    const p = saveShazamPlaylist(found);
    status('#shazamStatus', `Listo: ${r.n} Shazams de ${r.a} artistas y la playlist «${p.name}» con ${p.tracks.length} canciones.`);
    renderGustos(); renderExamples();
  } catch (e) { status('#shazamStatus', e.message || 'No pude leer tus Shazams'); }
  finally { $('#shazamBtn').disabled = false; }
}
export async function findShazamTracks(list) {
  const base = s => K(String(s || '').replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, ''));
  const found = (await pool(list, 5, async t => {
    const r = (await dz('/search', { q: `${t.artists[0]} ${t.title}`, limit: 8 })).data || [];
    const x = r.find(y => t.artists.some(a => K(a) === K(y.artist?.name)) && (base(y.title) === base(t.title) || base(y.title_short) === base(t.title)));
    return x ? toTrack({ track: x, artist: x.artist, why: 'Shazam' }) : null;
  })).filter(Boolean);
  if (!found.length && list.length) throw new Error('No pude encontrar tus Shazams en el catálogo ahora mismo; no cambié nada. Intenta de nuevo.');
  return found;
}
export function saveShazamPlaylist(found) {
  let p = db.playlists.find(x => x.id === db.prefs.shazamPl);
  if (!p) { p = createPlaylist('Mis Shazams'); db.prefs.shazamPl = p.id; }
  p.tracks = []; addToPlaylist(p, found);
  return p;
}
$('#shazamForm').onsubmit = e => { e.preventDefault(); importShazam($('#shazamUrl').value || db.prefs.shazamUrl); };
$('#shazamDiscover').onclick = () => shazamArtists().length ? deepSearch('descubrir desde mis shazams') : toast('Primero importa tus Shazams');
$('#shazamOpen').onclick = () => db.playlists.some(x => x.id === db.prefs.shazamPl) ? location.hash = '#playlist/' + db.prefs.shazamPl : toast('Primero importa tus Shazams');

/* genres of your profile, classified with MusicBrainz tags that Every Noise recognises as genres */
export function renderGenres() {
  const g = db.prefs.genres || [];
  $('#genreChips').innerHTML = g.length ? g.slice(0, 30).map(x => `<button type="button" class="chip g" data-g="${esc(x.g)}">${esc(x.g)} <em>${x.n}</em></button>`).join('')
    : '<p class="empty" style="padding:6px 0">Toca “Clasificar mis artistas” para ver tus géneros.</p>';
  $$('#genreChips [data-g]').forEach(b => b.onclick = () => deepSearch(b.dataset.g));
}
$('#classify').onclick = async () => {
  const top = tasteList().slice(0, 30); if (!top.length) { toast('Primero importa tus playlists'); return; }
  const btn = $('#classify'); btn.disabled = true; const w = {}; let i = 0, ok = 0;
  for (const e of top) {
    $('#classifyStatus').textContent = `${++i}/${top.length} · ${e.name}`;
    const info = await soft('musicbrainz', MB.artist(e.name), null);
    if (!info) continue;
    ok++;
    info.genres.forEach((g, j) => { w[g] = (w[g] || 0) + Math.min(6, e.n) * (1 - j * 0.15); });
    const a = db.artists[K(e.name)]; if (a) { a.genres = info.genres; a.country = info.country; }
  }
  db.prefs.genres = Object.entries(w).sort((a, b) => b[1] - a[1]).map(([g, v]) => ({ g, n: Math.max(1, Math.round(v)) }));
  persist(); btn.disabled = false; $('#classifyStatus').textContent = ''; renderGenres(); renderExamples();
  toast(`Clasifiqué ${ok} de ${top.length} artistas en ${db.prefs.genres.length} géneros`);
};
export function deepSearch(q) { $('#prompt').value = q; location.hash = '#descubrir'; discover(); }
// Same as deepSearch but produces an editable playlist draft (used by the map's "Playlist desde aquí" and the Shazam shortcut).
export function playlistFromSeed(q) {
  $('#prompt').value = q; location.hash = '#descubrir';
  const r = document.querySelector('input[name=format][value=playlist]');
  if (r) { r.checked = true; renderExamples(); }
  discover();
}
$('#deepTaste').onclick = () => deepSearch('canciones que no conozco de mis artistas');
export function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#exportData').onclick = () => { persist(); download(`descubre-respaldo-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db)); };
$('#importData').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || typeof d.artists !== 'object') throw new Error();
    applyProfile(d); toast('Respaldo cargado');
  } catch { toast('Ese archivo no es un respaldo válido'); }
  e.target.value = '';
};
$('#wipe').onclick = async () => {
  if (!confirm('¿Borrar todos tus gustos, guardados, playlists y ajustes de este navegador?')) return;
  const synced = typeof Sync !== 'undefined' && store.get('descubre:sync', {}).code;
  if (synced && confirm('Tienes sincronización activada. ¿Borrar también la copia cifrada del servidor?')) {
    const gone = await Sync.wipeRemote().catch(() => false);
    if (!gone && !confirm('No pude borrar la copia del servidor (¿sin conexión?). ¿Borrar solo lo de este navegador?')) return;
  }
  Object.keys(localStorage).forEach(k => { if (/^(descubre|orbita)[:.]/.test(k) || k === 'known' || k === 'saved') localStorage.removeItem(k); });
  sessionStorage.removeItem('sp_auth');
  location.reload();
};

export function refreshCounts() {
  const n = Object.keys(db.artists).length;
  $('#tasteCount').textContent = n ? `(${n})` : '(vacío)';
}

/* ---------- routing ---------- */
export function route() {
  const h = location.hash.slice(1) || 'descubrir';
  const [view, id] = h.split('/');
  const name = ['descubrir', 'gustos', 'guardados', 'playlists', 'playlist', 'mapa'].includes(view) ? view : 'descubrir';
  $$('.view').forEach(v => v.hidden = v.dataset.view !== name);
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === h || (a.dataset.nav === 'playlists' && name === 'playlist')));
  if (name === 'gustos') renderGustos();
  if (name === 'guardados') renderSaved();
  if (name === 'playlists') renderPlaylists();
  name === 'mapa' ? MapView.open() : MapView.close();
  if (name === 'playlist') { $('#plSuggestBox').hidden = true; $('#plStatus').hidden = true; renderPlaylist(id); }
  closeMenu();
  if (name !== 'descubrir') scrollTo(0, 0);
}
export function renderAll() { renderSide(); refreshCounts(); route(); }
addEventListener('hashchange', route);

export const qp = new URLSearchParams(location.search);
if (qp.get('n')) nov.value = qp.get('n');
if (qp.get('f')) { const r = document.querySelector(`input[name=format][value="${qp.get('f')}"]`); if (r) r.checked = true; }
$('#useTaste').checked = db.prefs.useTaste !== false;
novLabel(); persist(); renderAll(); syncPlaying(); renderExamples(); renderSeeds();
if (qp.get('q') && (location.hash === '' || location.hash === '#descubrir')) { $('#prompt').value = qp.get('q'); discover(); }
Spotify.handleRedirect().then(pid => {
  if (pid === null) return;
  toast('Spotify conectado');
  if (pid === '#pick') { location.hash = '#gustos'; route(); renderSpotify(); pickSpotify(); return; }
  const p = db.playlists.find(x => x.id === pid);
  if (p) { location.hash = '#playlist/' + p.id; sendToSpotify(p); } else route();
}).catch(e => { toast(spError(e)); renderSpotify(); });

/* offline (PWA): assets come from sw.js; profile, saved songs and playlists live in localStorage */
export const offlineNote = () => { if (!navigator.onLine) toast('Sin conexión: puedes ver tus gustos, guardados y playlists. Descubrir necesita internet.'); };
addEventListener('offline', offlineNote); offlineNote();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.)/.test(location.hostname))) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
