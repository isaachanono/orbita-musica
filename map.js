// "Mapa": your personal music map. Nodes are your artists and their genres. Edges mean something:
// artist → genre (MusicBrainz), genre ↔ genre (Every Noise "sounds similar" or shared artists),
// artist ↔ artist (Deezer related, or "discovered via"). New artists/genres appear as you discover them.
const MapView = (() => {
  const REL_KEY = 'descubre:rel';
  let svg, gAll, gLinks, gNodes, zoom, sim, nodes = [], links = [], mode = 'both', selId = null, open_ = false, enriching = false, seenAt = 0;
    // Color means something: your favourites, the rest of your taste, and what you discovered with Órbita.
  let coreSet = new Set();
  const isNew = e => !!e.via || (e.first > Date.now() - 30 * 864e5 && (e.srcs.includes('liked') || e.srcs.includes('manual')));
  const tierOf = e => isNew(e) ? 'new' : coreSet.has(e.name) ? 'core' : 'mid';
  const ago = t => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'hoy' : `${d} d`; };
  const agoLong = t => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'hoy' : d === 1 ? 'hace 1 día' : `hace ${d} días`; };
  const genresOf = e => (e.genres?.length ? e.genres : MB.peek(e.name)?.genres || []).slice(0, 3);
  const radius = n => n.type === 'genre' ? 12 + Math.sqrt(n.w) * 2.2 : 5 + Math.min(9, Math.sqrt(n.w) * 1.5);
  const labeled = n => n.type === 'genre' || n.tier === 'new' || radius(n) > 9;
  // Your top artists plus what you discovered lately (saved, liked or "via"), so new finds always show up.
  const mapArtists = () => {
    const all = tasteList(), since = Date.now() - 30 * 864e5;
    const recent = all.filter(e => e.first > since && (e.via || e.srcs.includes('liked') || e.srcs.includes('manual'))).sort((a, b) => b.first - a.first).slice(0, 30);
    return [...new Set([...all.slice(0, 70), ...recent])];
  };
  // Links are drawn as slack threads (a gentle curve) rather than straight lines.
  const thread = d => { const a = d.source, b = d.target, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, k = 0.12; return `M${a.x},${a.y} Q${mx - dy * k},${my + dx * k} ${b.x},${b.y}`; };
  const linkKey = l => [l.source.id || l.source, l.target.id || l.target].sort().join('|');

  function build() {
    coreSet = new Set(tasteList().slice(0, 12).map(e => e.name));
    let arts = mapArtists();
    if (mode === 'new') {
      // Only what you discovered with Órbita, plus the artists that led you there.
      const keep = new Set();
      for (const e of arts.filter(isNew)) for (let x = e, i = 0; x && !keep.has(x) && i < 20; i++) { keep.add(x); x = x.via && db.artists[K(x.via)]; }
      arts = [...keep];
    }
    const N = new Map(), L = new Map();
    const add = (id, o) => N.get(id) || N.set(id, { id, ...o }).get(id);
    const link = (a, b, kind, why) => { if (a === b || !N.has(a) || !N.has(b)) return; const k = [a, b].sort().join('|'); if (!L.has(k) || kind === 'via') L.set(k, { source: a, target: b, kind, why }); };
    const gw = {}, members = {};
    for (const e of arts) genresOf(e).forEach((g, i) => { gw[g] = (gw[g] || 0) + Math.min(8, e.n) * (i ? 0.5 : 1); (members[g] = members[g] || []).push(e.name); });
    const genres = [...new Set([...Object.keys(gw).sort((a, b) => gw[b] - gw[a]).slice(0, mode === 'genres' ? 60 : 30), ...arts.slice(70).map(e => genresOf(e)[0]).filter(Boolean)])];
    const gset = new Set(genres);
    const fresh = e => e.first && Date.now() - e.first < 7 * 864e5;
    if (mode !== 'genres') for (const e of arts) {
      const g0 = genresOf(e).find(g => gset.has(g)) || genresOf(e)[0];
      add('a:' + K(e.name), { type: 'artist', label: e.name, w: e.n, e, g0, tier: tierOf(e), fresh: fresh(e), born: seenAt && e.first > seenAt });
    }
    if (mode !== 'artists') for (const g of genres) {
      const firstSeen = Math.min(...arts.filter(e => genresOf(e).includes(g)).map(e => e.first || 0));
      add('g:' + g, { type: 'genre', label: g, w: gw[g], members: members[g], born: seenAt && firstSeen > seenAt });
    }
    if (mode === 'both' || mode === 'new') for (const e of arts) genresOf(e).filter(g => gset.has(g)).slice(0, 2).forEach(g => link('a:' + K(e.name), 'g:' + g, 'genre', `${e.name} se clasifica como ${g}`));
    if (mode !== 'artists') {
      for (const g of genres) (EN_SIMILAR[enFind(g)?.g] || []).forEach(h => gset.has(h) && link('g:' + g, 'g:' + h, 'en', `Every Noise: ${g} suena parecido a ${h}`));
      for (let i = 0; i < genres.length; i++) for (let j = i + 1; j < genres.length; j++) {
        const a = genres[i], b = genres[j], shared = members[a].filter(x => members[b].includes(x));
        if (shared.length >= 2) link('g:' + a, 'g:' + b, 'share', `${shared.length} de tus artistas son ${a} y ${b} (${shared.slice(0, 3).join(', ')})`);
      }
    }
    if (mode !== 'genres') {
      const R = store.get(REL_KEY, {}), byId = new Map(arts.filter(e => e.id > 0).map(e => [String(e.id), e]));
      for (const e of arts) {
        (R[e.id] || []).forEach(id => { const o = byId.get(String(id)); if (o) link('a:' + K(e.name), 'a:' + K(o.name), 'rel', `Deezer: ${e.name} y ${o.name} son artistas relacionados`); });
        if (e.via) link('a:' + K(e.name), 'a:' + K(e.via), 'via', `Descubriste a ${e.name} a partir de ${e.via}`);
      }
      if (mode === 'artists') {
        const hub = {};
        for (const n of [...N.values()].filter(n => n.g0).sort((a, b) => b.w - a.w)) hub[n.g0] ? link(n.id, hub[n.g0], 'share', `Ambos son ${n.g0}`) : (hub[n.g0] = n.id);
      }
    }
    return { nodes: [...N.values()], links: [...L.values()] };
  }

  function setup() {
    svg = d3.select('#mapSvg'); wrap = $('#mapWrap');
    gAll = svg.append('g'); gLinks = gAll.append('g'); gNodes = gAll.append('g');
    // Names keep a readable size when the map is zoomed out to fit.
    zoom = d3.zoom().scaleExtent([0.25, 4]).on('zoom', ev => { gAll.attr('transform', ev.transform); gNodes.style('--lk', 1 / Math.max(0.8, Math.min(1, ev.transform.k))); svg.classed('far', ev.transform.k < 0.9); });
    svg.call(zoom).on('dblclick.zoom', null);
    svg.on('click', ev => { if (ev.target === svg.node()) select(null); });
    sim = d3.forceSimulation()
      .force('link', d3.forceLink().id(d => d.id).distance(l => l.kind === 'genre' ? 64 : l.kind === 'via' ? 70 : l.kind === 'rel' ? 80 : 130).strength(l => l.kind === 'genre' ? 0.8 : l.kind === 'share' ? 0.12 : 0.45))
      .force('charge', d3.forceManyBody().strength(n => n.type === 'genre' ? -420 : -110))
      // Room for the name too, so labels do not sit on top of each other.
      .force('collide', d3.forceCollide().radius(n => Math.max(radius(n) + 10, labeled(n) ? n.label.length * 3.6 : 0)).iterations(3))
      .force('x', d3.forceX().strength(0.04)).force('y', d3.forceY().strength(0.06))
      .velocityDecay(0.5)
      .on('tick', draw);
    $$('input[name=mapMode]').forEach(r => r.onchange = () => { mode = r.value; select(null); render(true); });
    $('#mapFit').onclick = fit;
    $('#mapZoomIn').onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1.35);
    $('#mapZoomOut').onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.35);
    $('#mapFull').onclick = () => {
      if (document.fullscreenElement) return document.exitFullscreen();
      if (wrap.classList.contains('full')) return setFull(false);
      wrap.requestFullscreen ? wrap.requestFullscreen().then(() => setFull(true), () => setFull(true)) : setFull(true);
    };
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && wrap.classList.contains('full')) setFull(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && wrap.classList.contains('full') && !document.fullscreenElement && !$('#detail').open) setFull(false); });
    const grip = $('#mapGrip'), saved = +localStorage.getItem(H_KEY);
    if (saved) wrap.style.setProperty('--map-h', saved + 'px');
    grip.onpointerdown = e => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId);
      const y0 = e.clientY, h0 = $('#mapSvg').getBoundingClientRect().height;
      grip.onpointermove = ev => wrap.style.setProperty('--map-h', Math.round(Math.max(320, Math.min(innerHeight * 2, h0 + ev.clientY - y0))) + 'px');
      grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; const h = parseInt(wrap.style.getPropertyValue('--map-h')); h && localStorage.setItem(H_KEY, h); };
    };
    grip.ondblclick = () => { wrap.style.removeProperty('--map-h'); localStorage.removeItem(H_KEY); };
    new ResizeObserver(() => open_ && size()).observe($('#mapSvg'));
  }
  const H_KEY = 'descubre:mapH';
  let wrap;
  function setFull(on) {
    wrap.classList.toggle('full', on);
    $('#mapFull').title = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    $('#mapFull').innerHTML = on ? icon('x') : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    document.body.style.overflow = on ? 'hidden' : '';
    setTimeout(fit, 300);
  }
  function draw() {
    gLinks.selectAll('path').attr('d', thread);
    gNodes.selectAll('g.mn').attr('transform', d => `translate(${d.x},${d.y})`);
  }
  // The map takes the shape of its box: wide on a desktop, tall on a phone.
  function shape() {
    const r = $('#mapSvg').getBoundingClientRect();
    if (!r.width || !r.height) return;
    const a = r.height / r.width;
    sim.force('x').strength(0.06 * Math.min(2.5, a)); sim.force('y').strength(0.06 * Math.min(2.5, 1 / a));
  }
  const size = () => { const r = $('#mapSvg').getBoundingClientRect(); svg.attr('viewBox', [-r.width / 2, -r.height / 2, r.width, r.height]); };

  function render(reset = false) {
    const g = build(), old = new Map(nodes.map(n => [n.id, n]));
    $('#mapEmpty').hidden = g.nodes.length > 0;
    let added = 0;
    nodes = g.nodes.map(n => { const o = old.get(n.id); if (o && !reset) Object.assign(n, { x: o.x, y: o.y, vx: o.vx, vy: o.vy }); else if (old.size && !reset) { added++; n.born = true; const nb = g.links.find(l => l.source === n.id || l.target === n.id); const p = nb && old.get(nb.source === n.id ? nb.target : nb.source); if (p) Object.assign(n, { x: p.x + (Math.random() - 0.5) * 30, y: p.y + (Math.random() - 0.5) * 30 }); } return n; });
    links = g.links;
    gLinks.selectAll('path').data(links, linkKey).join('path').attr('class', d => 'ml ' + d.kind).selectAll('title').data(d => [d]).join('title').text(d => d.why);
    const sel = gNodes.selectAll('g.mn').data(nodes, d => d.id).join(enter => {
      const el = enter.append('g');
      el.append('circle').attr('class', 'ring');
      el.append('circle').attr('class', 'core');
      el.append('text').attr('text-anchor', 'middle');
      el.call(d3.drag().on('start', (ev, d) => { if (!ev.active) sim.alphaTarget(0.25).restart(); d.fx = d.x; d.fy = d.y; })
        .on('drag', (ev, d) => { d.fx = ev.x; d.fy = ev.y; }).on('end', (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = d.fy = null; }));
      el.on('click', (ev, d) => { ev.stopPropagation(); select(d.id); });
      return el;
    });
    sel.attr('class', d => `mn ${d.type}${d.tier ? ' t-' + d.tier : ''}${d.born ? ' born' : ''}${d.type === 'artist' && labeled(d) ? ' lab' : ''}`)
      .attr('tabindex', 0).attr('role', 'button').attr('aria-label', d => `${d.type === 'genre' ? 'Género' : 'Artista'}: ${d.label}`)
      .on('keydown', (ev, d) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(d.id); } });
    sel.select('circle.core').attr('r', radius);
    sel.select('circle.ring').attr('r', d => d.tier === 'new' ? radius(d) + 5 : 0);
    sel.select('text').attr('dominant-baseline', 'hanging').attr('dy', d => radius(d) + 5).text(d => d.label);
    sim.nodes(nodes); sim.force('link').links(links); shape();
    if (reset || !old.size) {
      // Lay the map out before showing it, so it opens already in place instead of shuffling for seconds.
      sim.stop().alpha(1);
      for (let i = 0; i < 300; i++) sim.tick();
      draw(); fit(true);
      sim.alpha(0.05).restart();
    } else sim.alpha(added ? 0.3 : 0.08).restart();
    const nG = nodes.filter(n => n.type === 'genre').length, nA = nodes.length - nG;
    $('#mapStatus').innerHTML = `<b>${nG}</b> géneros · <b>${nA}</b> artistas · <b>${links.length}</b> conexiones`;
    selId ? select(selId) : overview();
  }

  function select(id) {
    selId = id && nodes.some(n => n.id === id) ? id : null;
    const nb = new Set(), hl = new Set();
    if (selId) links.forEach(l => { const a = l.source.id, b = l.target.id; if (a === selId || b === selId) { nb.add(a); nb.add(b); hl.add(l); } });
    $('#mapSvg').classList.toggle('dim', !!selId);
    gNodes.selectAll('g.mn').classed('sel', d => d.id === selId).classed('nb', d => nb.has(d.id) && d.id !== selId);
    gLinks.selectAll('path').classed('hl', d => hl.has(d));
    info(selId ? nodes.find(n => n.id === selId) : null, [...hl]);
  }

  function info(n, ls) {
    const box = $('#mapInfo');
    $('#mapOverview').hidden = !!n;
    if (!n) { box.hidden = true; overview(); return; }
    const other = l => (l.source.id === n.id ? l.target : l.source);
    const list = (kind, label) => { const xs = ls.filter(l => kind.includes(l.kind)).map(other); return xs.length ? `<p><b>${label}:</b> ${xs.slice(0, 8).map(o => `<a href="#mapa" data-go="${esc(o.id)}">${esc(o.label)}</a>`).join(', ')}</p>` : ''; };
    if (n.type === 'artist') {
      const e = n.e, mb = MB.peek(e.name) || {};
      const chain = [];
      for (let x = e, i = 0; x && i < 12; i++) { chain.unshift(x.name); x = x.via ? db.artists[K(x.via)] || { name: x.via } : null; }
      box.innerHTML = `<button class="icon-btn x" data-x title="Cerrar" aria-label="Cerrar">${icon('x')}</button><div class="kind">Artista${n.tier === 'new' && e.first ? ` · descubierto ${agoLong(e.first)}` : ''}</div><h3>${esc(e.name)}</h3>
        <div class="facts">${genresOf(e).map(g => `<span class="chip g">${esc(g)}</span>`).join('')}${mb.country ? `<span class="chip">${flag(mb.country)} ${esc(mb.area || mb.country)}</span>` : ''}${mb.begin ? `<span class="chip">desde ${esc(mb.begin)}</span>` : ''}</div>
        <p><b>Peso en tus gustos:</b> ${Math.round(e.n)} · <b>fuentes:</b> ${e.srcs.length}${e.first ? ` · <b>agregado:</b> ${new Date(e.first).toLocaleDateString()}` : ''}</p>
        ${chain.length > 1 ? `<h5>Cómo llegaste aquí</h5><div class="path">${chain.map(c => `<span>${esc(c)}</span>`).join('<i aria-hidden="true">→</i>')}</div>` : ''}${list(['rel'], 'Relacionado con')}${list(['genre'], 'Géneros')}
        <div class="actions"><button class="btn primary" data-q="más de ${esc(e.name)}">Canciones que no conozco</button><button class="btn" data-q="artistas nuevos como ${esc(e.name)}">Artistas parecidos</button><button class="btn" data-pl="como ${esc(e.name)}">Playlist desde aquí</button><button class="btn" data-seed="artist" data-name="${esc(e.name)}">＋ Constelación</button><button class="btn" data-detail>Ver canciones y álbumes</button></div>`;
    } else {
      box.innerHTML = `<button class="icon-btn x" data-x title="Cerrar" aria-label="Cerrar">${icon('x')}</button><div class="kind">Género</div><h3>${esc(n.label)}</h3>
        <p><b>${n.members.length} de tus artistas:</b> ${n.members.slice(0, 10).map(esc).join(', ')}${n.members.length > 10 ? '…' : ''}</p>
        ${list(['en'], 'Suena parecido a (Every Noise)')}${list(['share'], 'Comparte artistas con')}
        ${(() => { const near = (EN_SIMILAR[enFind(n.label)?.g] || []).filter(h => !nodes.some(o => o.id === 'g:' + h)).slice(0, 5); return near.length ? `<p><b>Vecinos por descubrir:</b> ${near.map(h => `<a href="#descubrir" data-q="${esc(h)}">${esc(h)}</a>`).join(', ')}</p>` : ''; })()}
        <div class="actions"><button class="btn primary" data-q="${esc(n.label)}">Explorar ${esc(n.label)}</button><button class="btn" data-pl="${esc(n.label)}">Playlist desde aquí</button><button class="btn" data-seed="genre" data-name="${esc(n.label)}">＋ Constelación</button></div>`;
    }
    box.hidden = false;
    box.querySelector('[data-x]').onclick = () => select(null);
    box.querySelectorAll('[data-go]').forEach(a => a.onclick = ev => { ev.preventDefault(); select(a.dataset.go); });
    box.querySelectorAll('[data-q]').forEach(b => b.onclick = ev => { ev.preventDefault(); if (wrap.classList.contains('full')) document.fullscreenElement ? document.exitFullscreen() : setFull(false); deepSearch(b.dataset.q); });
    box.querySelectorAll('[data-seed]').forEach(b => b.onclick = ev => { ev.preventDefault(); addSeed(b.dataset.seed, b.dataset.name); });
    box.querySelectorAll('[data-pl]').forEach(b => b.onclick = ev => { ev.preventDefault(); if (wrap.classList.contains('full')) document.fullscreenElement ? document.exitFullscreen() : setFull(false); playlistFromSeed(b.dataset.pl); });
    const det = box.querySelector('[data-detail]');
    if (det) det.onclick = async () => { det.disabled = true; const id = await resolveArtistId(n.e).catch(() => -1); det.disabled = false; id > 0 ? openDetail({ type: 'artist', id }) : toast('No encontré a este artista en Deezer'); };
  }

  function overview() {
    const ov = $('#mapOverview');
    const recent = nodes.filter(n => n.tier === 'new').sort((a, b) => (b.e.first || 0) - (a.e.first || 0)).slice(0, 8);
    ov.innerHTML = `<h5>Qué significan los colores</h5><ul class="map-key">
      <li><i class="k-core"></i>Tus favoritos</li><li><i class="k-mid"></i>También te gustan</li><li><i class="k-new"></i>Descubiertos con Órbita</li><li><i class="k-genre"></i>Género</li>
      <li><b class="ln via"></b>Lo descubriste por</li><li><b class="ln rel"></b>Artistas relacionados</li><li><b class="ln en"></b>Géneros que suenan parecido</li><li><b class="ln"></b>Pertenece a</li></ul>
      <h5>Descubiertos hace poco</h5>${recent.length
        ? `<div class="map-recent">${recent.map(n => `<a href="#mapa" data-go="${esc(n.id)}"><i class="k-new"></i>${esc(n.label)}${n.e.first ? `<small>${ago(n.e.first)}</small>` : ''}</a>`).join('')}</div>`
        : '<p class="mut">Cuando descubras artistas con Órbita aparecen aquí, con el camino que te llevó a ellos.</p>'}`;
    ov.querySelectorAll('[data-go]').forEach(a => a.onclick = ev => { ev.preventDefault(); select(a.dataset.go); });
  }

  function fit(instant) {
    const r = $('#mapSvg').getBoundingClientRect();
    if (!nodes.length || !r.width) return;
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const w = Math.max(...xs) - Math.min(...xs) + 160, h = Math.max(...ys) - Math.min(...ys) + 160;
    // On a phone, keep names readable and let people drag around instead of shrinking everything.
    const k = Math.min(1.6, Math.max(r.width < 600 ? 0.85 : 0.3, Math.min(r.width / w, r.height / h)));
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const t = d3.zoomIdentity.scale(k).translate(-cx, -cy);
    instant === true ? svg.call(zoom.transform, t) : svg.transition().duration(400).call(zoom.transform, t);
  }
  const fitSoon = () => setTimeout(() => open_ && fit(), 60);

  // Fill in genres (MusicBrainz) and related artists (Deezer) in the background; the map grows as data arrives.
  async function enrich() {
    if (enriching) return; enriching = true;
    try {
      const todo = mapArtists().filter(e => !e.genres && MB.peek(e.name) === undefined);
      let i = 0;
      for (const e of todo) {
        if (!open_) break;
        $('#mapStatus').textContent = `Clasificando artistas con MusicBrainz… ${++i}/${todo.length}`;
        const mb = await MB.artist(e.name).catch(() => undefined);
        if (mb === undefined) continue;
        e.genres = mb?.genres || [];
        if (i % 3 === 0 || i === todo.length) { persist(); render(); }
      }
      const R = store.get(REL_KEY, {});
      for (const e of mapArtists()) {
        if (!open_) break;
        if (!(e.id > 0)) await soft('deezer', resolveArtistId(e), null);
        if (!(e.id > 0) || R[e.id]) continue;
        const d = await soft('deezer', dz(`/artist/${e.id}/related`, { limit: 30 }), null);
        if (!d) continue;
        R[e.id] = (d.data || []).map(a => a.id);
        try { store.set(REL_KEY, R); } catch {}
      }
      persist(); if (open_) render();
    } finally { enriching = false; }
  }

  return {
    open() {
      if (!svg) setup();
      open_ = true; size();
      seenAt = db.prefs.mapSeen || 0;
      render(!nodes.length); fitSoon();
      db.prefs.mapSeen = Date.now(); persist();
      enrich();
    },
    close() { open_ = false; if (wrap?.classList.contains('full')) document.fullscreenElement ? document.exitFullscreen() : setFull(false); },
    refresh() { if (open_) render(); },
  };
})();
