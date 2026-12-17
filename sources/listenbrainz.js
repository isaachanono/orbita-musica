// ListenBrainz (MetaBrainz): artists that people play in the same listening sessions. Keyed by MusicBrainz IDs.
const LB_ALGO = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';
async function lbSimilar(mbid, n = 30) {
  const q = `?artist_mbids=${encodeURIComponent(mbid)}&algorithm=${LB_ALGO}`;
  const r = await viaGateway('/lb/similar-artists' + q, 'https://labs.api.listenbrainz.org/similar-artists/json' + q);
  if (!r.ok) throw new Error('listenbrainz ' + r.status);
  const d = await r.json();
  return (Array.isArray(d) ? d : []).slice(0, n).map(x => x.name).filter(Boolean);
}

// ListenBrainz Radio: a playlist of real recordings for a prompt like "tag:(shoegaze)" or "artist:(Portishead)".
// mode easy/medium/hard goes from well-known recordings to deep cuts. Open API, no key; CORS enabled.
async function lbRadio(prompt, mode = 'medium') {
  const q = '?' + new URLSearchParams({ prompt, mode });
  const r = await viaGateway('/lb/radio' + q, 'https://api.listenbrainz.org/1/explore/lb-radio' + q, {}, { tries: 2, timeout: 20000 });
  if (r.status === 400 || r.status === 404) return []; // unknown tag or artist: not an outage
  if (!r.ok) throw new Error('listenbrainz ' + r.status);
  const d = await r.json();
  const list = d?.payload?.jspf?.playlist?.track || [];
  return list.map(x => ({ title: x.title, artist: String(x.creator || '').split(/\s+(?:feat\.?|ft\.?|&|x|,)\s+/i)[0].trim() })).filter(x => x.title && x.artist);
}
