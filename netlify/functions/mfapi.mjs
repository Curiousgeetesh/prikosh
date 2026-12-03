/**
 * Same-origin relay for api.mfapi.in.
 *
 * MFAPI sometimes stops sending Access-Control-Allow-Origin (seen from
 * 2026-12-01), which blocks every browser read of NAV history. Server-side
 * fetches are not subject to CORS, so the site reads through here when the
 * direct call fails. Only scheme reads and search are relayed; nothing else
 * on MFAPI is reachable through this function.
 *
 *   /.netlify/functions/mfapi?code=122639
 *   /.netlify/functions/mfapi?q=parag
 */
const MFAPI = 'https://api.mfapi.in';

const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

function fail(status, error) {
  return Response.json({ error }, { status, headers: { ...headers, 'cache-control': 'no-store' } });
}

export default async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return fail(405, 'GET only');

  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const q = params.get('q');

  let target;
  if (code && /^\d{1,7}$/.test(code)) target = `${MFAPI}/mf/${code}`;
  else if (q && q.trim().length >= 2 && q.length <= 80) target = `${MFAPI}/mf/search?q=${encodeURIComponent(q.trim())}`;
  else return fail(400, 'Pass ?code=<scheme code> or ?q=<search text>');

  let res;
  try {
    res = await fetch(target, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return fail(504, `MFAPI unreachable: ${err?.name ?? 'error'}`);
  }
  if (!res.ok) return fail(502, `MFAPI returned HTTP ${res.status}`);

  // NAVs publish once a day, so a CDN copy for an hour is plenty fresh.
  return new Response(await res.text(), {
    headers: {
      ...headers,
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=900',
      'netlify-cdn-cache-control': 'public, durable, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
