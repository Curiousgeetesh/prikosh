/**
 * A fund's latest disclosed portfolio, for funds outside the bundled set.
 *
 * Groww's fund pages carry the portfolio but send no CORS headers, so the
 * browser can't read them; the build pipeline (scripts/pipeline/build-data)
 * reads them for ~170 funds, and this reads any other one on demand.
 *
 *   /.netlify/functions/fund-holdings?code=135781&name=Mirae Asset ELSS Tax Saver Fund
 *
 * Responses are CDN-cached for a day: portfolios are disclosed monthly.
 */
const SEARCH = (q) => `https://groww.in/v1/api/search/v3/query/global/st_query?query=${encodeURIComponent(q)}`;
const PAGE = (id) => `https://groww.in/mutual-funds/${id}`;
const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
  'accept-language': 'en-US,en;q=0.9',
};
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
};

const fail = (status, error) =>
  Response.json({ error }, { status, headers: { ...headers, 'cache-control': 'no-store' } });

function deepFindSchemes(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const v of obj) deepFindSchemes(v, out);
    return out;
  }
  if (obj.entity_type === 'Scheme' && obj.search_id) out.push(obj);
  for (const v of Object.values(obj)) deepFindSchemes(v, out);
  return out;
}

export default async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const name = (params.get('name') ?? '').trim();
  if (!/^\d{1,7}$/.test(code ?? '') || name.length < 4 || name.length > 160) {
    return fail(400, 'Pass ?code=<scheme code>&name=<scheme name>');
  }
  const query = name.replace(/\b(direct|regular|growth|plan|option|idcw)\b/gi, ' ').replace(/[-()]/g, ' ').replace(/\s+/g, ' ').trim();

  try {
    const search = await (await fetch(SEARCH(query), { headers: UA, signal: AbortSignal.timeout(8000) })).json();
    const schemes = deepFindSchemes(search);
    const match =
      schemes.find((s) => String(s.scheme_code) === code) ??
      schemes.find((s) => /direct/i.test(s.search_id ?? '')) ??
      schemes[0];
    if (!match) return fail(404, 'Fund not found');

    const html = await (await fetch(PAGE(match.search_id), { headers: UA, signal: AbortSignal.timeout(10000) })).text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json"[^>]*>(.*?)<\/script>/s);
    const rows = m ? (JSON.parse(m[1])?.props?.pageProps?.mfServerSideData?.holdings ?? []) : [];
    const holdings = rows
      .map((h) => ({
        name: h.company_name,
        weight: Number(h.corpus_per),
        sector: h.sector_name ?? null,
        nature: h.nature_name ?? null,
      }))
      .filter((h) => h.name && Number.isFinite(h.weight) && h.weight > 0);
    if (holdings.length < 3) return fail(404, 'No portfolio published for this fund');

    return Response.json(
      { source: match.search_id, asOf: rows[0]?.portfolio_date ?? null, holdings },
      {
        headers: {
          ...headers,
          'cache-control': 'public, max-age=3600',
          'netlify-cdn-cache-control': 'public, durable, s-maxage=86400, stale-while-revalidate=604800',
        },
      },
    );
  } catch (err) {
    return fail(502, `Portfolio source unreachable: ${err?.name ?? 'error'}`);
  }
};
