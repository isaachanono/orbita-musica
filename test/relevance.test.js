import { describe, it, expect } from 'vitest';
import { loadClassic } from './load.js';

const { parseIntent, pickScenes, radioPrompts, tempoRange, tempoFits, orderPlaylist, artistCap } =
  loadClassic(['sources/everynoise.js', 'engine.js'], ['parseIntent', 'pickScenes', 'radioPrompts', 'tempoRange', 'tempoFits', 'orderPlaylist', 'artistCap']);
const { suggestPrompts } = loadClassic(['prompts.js'], ['suggestPrompts']);

describe('varios artistas en un prompt (issue #23)', () => {
  it('"canciones de X, Y y Z" lee los tres y mezcla con el mood', () => {
    const i = parseIntent('playlist para correr con canciones de Daft Punk, Justice y Kavinsky');
    expect(i.deep).toEqual(['Daft Punk', 'Justice', 'Kavinsky']);
    expect(i.moods.map(m => m.label)).toContain('ejercicio');
    expect(i.mix).toBe(true);
    expect(i.format).toBe('playlist');
  });
  it('"con X, Y y Z" deja los nombres para verificar en el catálogo', () => {
    const i = parseIntent('playlist para correr con Bad Bunny, Feid y Young Miko');
    expect(i.maybe).toEqual(['Bad Bunny', 'Feid', 'Young Miko']);
    expect(i.mix).toBe(true);
  });
  it('"como X y Y" usa las dos semillas', () => {
    expect(parseIntent('algo como Khruangbin y Bonobo para cocinar').artists).toEqual(['Khruangbin', 'Bonobo']);
    expect(parseIntent('like Portishead or Massive Attack').artists).toEqual(['Portishead', 'Massive Attack']);
  });
  it('"con varios artistas" no es un nombre; pide no repetir y respeta "playlist"', () => {
    const i = parseIntent('playlist para correr con varios artistas');
    expect(i.maybe).toEqual([]);
    expect(i.noRepeat).toBe(true);
    expect(i.format).toBe('playlist');
  });
  it('una cualidad en minúsculas tras "con" no es un artista', () => {
    expect(parseIntent('algo melancólico con groove para manejar de noche').maybe).toEqual([]);
    expect(parseIntent('canciones con mucha energía').maybe).toEqual([]);
  });
  it('un solo "más de X" sigue siendo una búsqueda profunda, sin mezcla', () => {
    expect(parseIntent('más de Pop Smoke')).toMatchObject({ deep: ['Pop Smoke'], mix: false });
  });
});

describe('negaciones', () => {
  it('"que no sea lofi" evita lofi en vez de buscarlo, y "sin letra" es instrumental', () => {
    const i = parseIntent('para estudiar sin letra pero que no sea lofi típico');
    expect(i.genres).not.toContain('lofi');
    expect(i.avoid.genres).toContain('lofi');
    expect(i.instrumental).toBe(true);
    for (let k = 0; k < 30; k++) for (const sc of pickScenes(i, 100)) expect(sc.term.replace(/\W/g, '')).not.toMatch(/lofi/);
  });
  it('"sin reggaeton ni trap"', () => {
    const i = parseIntent('cumbia sin reggaeton ni trap');
    expect(i.genres).toEqual(['cumbia']);
    expect(i.avoid.genres).toEqual(expect.arrayContaining(['reggaeton', 'trap']));
  });
  it('evita un artista nombrado', () => expect(parseIntent('reggaeton sin Bad Bunny').avoid.artists).toEqual(['Bad Bunny']));
  it('"Sin Bandera" sigue siendo un artista', () => {
    const i = parseIntent('canciones de Sin Bandera');
    expect(i.deep).toEqual(['Sin Bandera']);
    expect(i.avoid.artists).toEqual([]);
  });
  it('"sin repetir artistas"', () => expect(parseIntent('playlist como Bonobo pero sin repetir artistas').noRepeat).toBe(true));
});

describe('modificadores', () => {
  it.each([
    ['parecido a Rosalía pero menos conocido', 'obscure'],
    ['joyas escondidas de jazz', 'obscure'],
    ['los clásicos del funk', 'popular'],
  ])('%s → %s', (p, k) => expect(parseIntent(p)[k]).toBe(true));
  it('voz femenina', () => expect(parseIntent('shoegaze con voz femenina').vocals).toBe('female'));
  it('palabras con ñ (mañana, sueño) cuentan como mood', () => {
    expect(parseIntent('una mañana con café').moods.map(m => m.label)).toContain('mañana / café');
  });
  it('"en casa" ya no es cocinar', () => expect(parseIntent('fiesta en casa').moods.map(m => m.label)).toEqual(['fiesta']));
});

describe('escenas con contexto', () => {
  it('las escenas de un mood llevan la actividad para buscar playlists hechas para eso', () => {
    const sc = pickScenes(parseIntent('para correr'), 0, () => 0.9);
    expect(sc.length).toBeGreaterThan(0);
    expect(sc.every(s => s.ctx === 'running')).toBe(true);
  });
  it('región sin género sigue buscando algo', () => {
    expect(pickScenes(parseIntent('canciones de México'), 50).map(s => s.term)).toEqual(['mexico']);
  });
});

describe('ListenBrainz Radio', () => {
  it('etiquetas de género y mood, y artistas semilla; modo según novedad', () => {
    const r = radioPrompts(parseIntent('shoegaze con voz femenina para la noche'), 90);
    expect(r[0]).toEqual({ prompt: 'tag:(shoegaze, female vocalists)', mode: 'hard' });
    expect(r.some(x => x.prompt.startsWith('tag:(night'))).toBe(true);
    expect(radioPrompts(parseIntent('como Portishead'), 10)).toEqual([{ prompt: 'artist:(Portishead)', mode: 'easy' }]);
  });
  it('"menos conocido" fuerza modo difícil', () => expect(radioPrompts(parseIntent('como Bonobo pero menos conocido'), 10)[0].mode).toBe('hard'));
});

describe('tempo', () => {
  it('rango por actividad', () => {
    expect(tempoRange(parseIntent('para correr'))).toEqual([118, 190]);
    expect(tempoRange(parseIntent('jazz'))).toBeNull();
  });
  it('acepta medio tiempo y doble tiempo al correr, no en calma', () => {
    expect(tempoFits(170, [118, 190])).toBe(true);
    expect(tempoFits(85, [118, 190])).toBe(true);
    expect(tempoFits(100, [118, 190])).toBe(false);
    expect(tempoFits(0, [118, 190])).toBe(true);
    expect(tempoFits(170, [0, 100])).toBe(false);
    expect(tempoFits(70, [0, 100])).toBe(true);
  });
});

describe('orden y variedad de la playlist', () => {
  it('nunca dos seguidas del mismo artista si se puede evitar', () => {
    const t = ['A', 'A', 'A', 'B', 'B', 'C', 'C', 'D'].map((artist, i) => ({ artist, id: i }));
    const o = orderPlaylist(t);
    expect(o).toHaveLength(8);
    for (let k = 1; k < o.length; k++) expect(o[k].artist).not.toBe(o[k - 1].artist);
  });
  it('tope por artista', () => {
    expect(artistCap({ named: 0, fmt: 'playlist', want: 25 })).toBe(1);
    expect(artistCap({ named: 1, mix: false, fmt: 'playlist', want: 25 })).toBe(25);
    expect(artistCap({ named: 3, mix: false, fmt: 'playlist', want: 25 })).toBe(9);
    expect(artistCap({ named: 3, mix: true, fmt: 'playlist', want: 25 })).toBe(3);
    expect(artistCap({ named: 3, mix: true, fmt: 'playlist', noRepeat: true, want: 25 })).toBe(1);
  });
});

describe('sugerencias', () => {
  it('rellena todos los {artist} de una plantilla', () => {
    for (let k = 0; k < 30; k++) for (const p of suggestPrompts('playlist', { artists: ['A1', 'A2', 'A3'], genres: ['g'] }, 12)) expect(p).not.toMatch(/\{/);
  });
});
