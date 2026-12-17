// Motion layer: scroll reveals, the cover carousel, the jukebox and the turntable on Descubrir.
// Everything here is decoration on top of the app: it reads the DOM and S, never changes data.
import { S } from './session.js';
import { playTrack } from './player.js';
import { $, $$, cssUrl, esc, icon } from './util.js';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 1. reveal on scroll: things settle in as they enter the viewport, in a short stagger ---------- */
const REVEAL = '.big, .lede, .prompt, .seeds, .intent, .tile, .trow, .panel, .ptile, .pl-head, .flow, .stat, .src';
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
  let k = 0;
  for (const e of es) if (e.isIntersecting) { e.target.style.setProperty('--d', `${Math.min(k++, 8) * 55}ms`); e.target.classList.add('in'); io.unobserve(e.target); }
}, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }) : null;
function watch(root = document) {
  if (!io || calm()) return;
  for (const el of (root.matches?.(REVEAL) ? [root] : []).concat([...root.querySelectorAll?.(REVEAL) || []])) {
    if (el.classList.contains('rv')) continue;
    el.classList.add('rv'); io.observe(el);
  }
}
new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(n => n.nodeType === 1 && watch(n)); }).observe($('#main'), { childList: true, subtree: true });
watch();
// A view that comes back from hidden plays its reveal again.
addEventListener('hashchange', () => requestAnimationFrame(() => { $$('.view:not([hidden]) .rv.in').forEach(el => { el.classList.remove('in'); io?.observe(el); }); }));
// Scroll progress for parallax bits (headings drift and fade as you go down).
const onScroll = () => document.documentElement.style.setProperty('--sy', Math.min(1, scrollY / 600).toFixed(3));
addEventListener('scroll', onScroll, { passive: true }); onScroll();

/* ---------- 2. the little cube the search status tumbles ---------- */
export const cubeSvg = (s = 18) => `<svg class="cube" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path d="M12 2 21 7 12 12 3 7z" class="ct"/><path d="M3 7 12 12v10L3 17z" class="cl"/><path d="M21 7 12 12v10l9-5z" class="cr"/></svg>`;

/* ---------- 3. cover carousel: albums of your library in a curved, draggable row ---------- */
export function coverflow(box, items, onPick) {
  box.classList.add('flow');
  box.innerHTML = `<div class="flow-track">${items.map((it, i) => `<button type="button" class="flow-card" data-i="${i}" title="${esc(it.title)} — ${esc(it.sub)}"><i style="background-image:url('${cssUrl(it.cover)}')">${it.cover ? '' : icon('note')}</i><b>${esc(it.title)}</b><small>${esc(it.sub)}</small></button>`).join('')}</div>
    <div class="flow-nav"><button type="button" class="icon-btn" data-dir="-1" title="Anterior">←</button><span class="flow-count"></span><button type="button" class="icon-btn" data-dir="1" title="Siguiente">→</button></div>`;
  const track = box.querySelector('.flow-track'), cards = [...track.children], count = box.querySelector('.flow-count');
  const center = () => { const m = track.scrollLeft + track.clientWidth / 2; let best = 0, bd = Infinity; cards.forEach((c, i) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - m); if (d < bd) { bd = d; best = i; } }); return best; };
  const paint = () => {
    const m = track.scrollLeft + track.clientWidth / 2;
    for (const c of cards) {
      const off = (c.offsetLeft + c.offsetWidth / 2 - m) / c.offsetWidth; // -2 … 2 around the centre
      const o = Math.max(-2.5, Math.min(2.5, off));
      c.style.setProperty('--o', o.toFixed(3)); const a = Math.abs(o);
      c.style.setProperty('--sc', (1 - Math.min(0.28, a * 0.14)).toFixed(3)); c.style.setProperty('--op', (1 - Math.min(0.55, a * 0.22)).toFixed(3)); c.style.zIndex = 10 - Math.round(a * 2);
      c.classList.toggle('on', Math.abs(off) < 0.5);
    }
    count.textContent = `${center() + 1} / ${cards.length}`;
  };
  const go = i => { const c = cards[Math.max(0, Math.min(cards.length - 1, i))]; track.scrollTo({ left: c.offsetLeft + c.offsetWidth / 2 - track.clientWidth / 2, behavior: calm() ? 'auto' : 'smooth' }); };
  track.addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
  box.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => go(center() + +b.dataset.dir));
  track.onkeydown = e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(center() + (e.key === 'ArrowRight' ? 1 : -1)); } };
  // Drag with the mouse (touch already scrolls natively). A drag is not a click.
  let drag = null;
  track.onpointerdown = e => { if (e.pointerType !== 'mouse') return; drag = { x: e.clientX, l: track.scrollLeft, moved: false }; track.classList.add('dragging'); };
  addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 4) drag.moved = true; track.scrollLeft = drag.l - dx; });
  addEventListener('pointerup', () => { if (!drag) return; const was = drag.moved; drag = null; track.classList.remove('dragging'); if (was) { go(center()); track.dataset.justDragged = '1'; setTimeout(() => delete track.dataset.justDragged, 50); } });
  track.onclick = e => {
    const c = e.target.closest('.flow-card'); if (!c || track.dataset.justDragged) return;
    const i = +c.dataset.i; c.classList.contains('on') ? onPick(items[i], i) : go(i);
  };
  requestAnimationFrame(() => { paint(); go(0); });
  return { go };
}

/* ---------- 4. jukebox: the song that's playing, as a spinning record with a tonearm, and the queue as records in a rack ---------- */
const jb = $('#jukebox');
export function openJukebox() { if (!S.now) return; renderJukebox(); jb.showModal(); }
export function renderJukebox() {
  const t = S.now; if (!t) return;
  $('#jbLabel').style.backgroundImage = t.coverBig || t.cover ? `url('${cssUrl(t.coverBig || t.cover)}')` : '';
  $('#jbTitle').textContent = t.title; $('#jbArtist').textContent = t.artist;
  $('#jbWhy').textContent = t.why || '';
  const q = S.queue || [], up = q.slice(S.qi + 1, S.qi + 9);
  $('#jbRack').innerHTML = up.length ? up.map((x, k) => `<button type="button" class="rec" data-k="${k}" style="--k:${k}" title="${esc(x.artist)} — ${esc(x.title)}"><span class="rec-disc"><i style="background-image:url('${cssUrl(x.cover)}')"></i></span><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></button>`).join('')
    : '<p class="empty">Ponle play a una lista para llenar la rocola.</p>';
  $('#jbRack').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const x = up[+b.dataset.k]; playTrack(x, q); });
}
if (jb) {
  jb.addEventListener('click', e => { if (e.target === jb || e.target.closest('[data-jbx]')) jb.close(); });
  $('#jbPlay').onclick = () => $('#pPlay').click();
  $('#jbNext').onclick = () => $('#pNext').click();
  $('#pArt').title = 'Abrir la rocola'; $('#pArt').onclick = openJukebox;
  $('#pArt').setAttribute('role', 'button'); $('#pArt').tabIndex = 0; $('#pArt').onkeydown = e => { if (e.key === 'Enter') openJukebox(); };
  $('#player').addEventListener('play', () => jb.open && renderJukebox());
  $('#player').addEventListener('timeupdate', () => { const p = $('#player'); if (jb.open && p.duration) $('#jbProg').style.width = (p.currentTime / p.duration * 100) + '%'; });
}

/* ---------- 5. the turntable on Descubrir: shows what's playing, or waits for a song ---------- */
export function renderDeck() {
  const deck = $('#deck'); if (!deck) return;
  const t = S.now;
  deck.classList.toggle('has-track', !!t);
  $('#deckLabel').style.backgroundImage = t && (t.coverBig || t.cover) ? `url('${cssUrl(t.coverBig || t.cover)}')` : '';
  $('#deckKick').textContent = t ? 'Sonando ahora' : 'Aquí gira lo que suena';
  $('#deckTitle').textContent = t ? t.title : 'Todavía nada';
  $('#deckArtist').textContent = t ? t.artist : 'Dale play a cualquier recomendación.';
  $('#deckWhy').textContent = t?.why || '';
  $('#deckWhy').hidden = !t?.why;
}
if ($('#deck')) {
  $('#player').addEventListener('play', renderDeck);
  $('#deckSpin').onclick = () => S.now ? openJukebox() : $('#prompt').focus();
  renderDeck();
}
