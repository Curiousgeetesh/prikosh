const NSE_ALL_INDICES = 'https://www.nseindia.com/api/allIndices';
const YAHOO_CHART = 'https://query2.finance.yahoo.com/v8/finance/chart';
const YAHOO_SPARK = 'https://query2.finance.yahoo.com/v7/finance/spark';
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const historyCache = new Map();

const WANTED = [
  'NIFTY 50',
  'NIFTY NEXT 50',
  'NIFTY MIDCAP 150',
  'NIFTY 500',
  'NIFTY BANK',
  'NIFTY FINANCIAL SERVICES',
  'NIFTY AUTO',
  'NIFTY FMCG',
  'NIFTY IT',
  'NIFTY METAL',
  'NIFTY PHARMA',
  'NIFTY REALTY',
  'NIFTY HEALTHCARE INDEX',
  'NIFTY ENERGY',
  'NIFTY INFRASTRUCTURE',
];

const YAHOO_SYMBOLS = {
  'NIFTY 50': '^NSEI',
  'NIFTY NEXT 50': '^NSMIDCP',
  'NIFTY MIDCAP 150': 'NIFTYMIDCAP150.NS',
  'NIFTY 500': '^CRSLDX',
  'NIFTY BANK': '^NSEBANK',
  'NIFTY FINANCIAL SERVICES': 'NIFTY_FIN_SERVICE.NS',
  'NIFTY AUTO': '^CNXAUTO',
  'NIFTY FMCG': '^CNXFMCG',
  'NIFTY IT': '^CNXIT',
  'NIFTY METAL': '^CNXMETAL',
  'NIFTY PHARMA': '^CNXPHARMA',
  'NIFTY REALTY': '^CNXREALTY',
  'NIFTY ENERGY': '^CNXENERGY',
  'NIFTY INFRASTRUCTURE': '^CNXINFRA',
};

function num(v) {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v);
  return Number.isFinite(n) ? n : null;
}

function ymd(date) {
  return date.toISOString().slice(0, 10);
}

function addMonths(date, months) {
  const next = new Date(date);
  const wantedDate = next.getDate();
  next.setMonth(next.getMonth() + months);
  if (next.getDate() !== wantedDate) next.setDate(0);
  return next;
}

function anchorOnOrBefore(points, target) {
  const targetTime = target.getTime();
  let picked = null;
  for (const point of points) {
    if (point.t <= targetTime) picked = point;
    else break;
  }
  return picked;
}

function pointsFromChart(result) {
  const timestamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  return timestamps
    .map((t, i) => ({ t: t * 1000, value: num(closes[i]) }))
    .filter((point) => point.value !== null)
    .sort((a, b) => a.t - b.t);
}

function rangeAnchors(symbol, points) {
  if (points.length === 0) return { yahooSymbol: symbol };
  const latest = new Date(points.at(-1).t);
  const yearStart = new Date(Date.UTC(latest.getUTCFullYear(), 0, 1));
  const sixMonth = anchorOnOrBefore(points, addMonths(latest, -6));
  const ytd = anchorOnOrBefore(points, yearStart);
  const fiveYear = anchorOnOrBefore(points, addMonths(latest, -60));
  return {
    yahooSymbol: symbol,
    sixMonthAgo: sixMonth ? ymd(new Date(sixMonth.t)) : null,
    sixMonthAgoVal: sixMonth?.value ?? null,
    ytdStart: ytd ? ymd(new Date(ytd.t)) : null,
    ytdStartVal: ytd?.value ?? null,
    fiveYearAgo: fiveYear ? ymd(new Date(fiveYear.t)) : null,
    fiveYearAgoVal: fiveYear?.value ?? null,
  };
}

/** Rows keyed by index name, plus the raw daily series for the NSE-down fallback. */
async function getYahooRangeAnchors(names) {
  const { anchors } = await getYahooSpark(names);
  return anchors;
}

async function getYahooSpark(names) {
  const symbolToName = new Map(names.map((name) => [YAHOO_SYMBOLS[name], name]).filter(([symbol]) => symbol));
  const symbols = [...symbolToName.keys()];
  const empty = { anchors: new Map(), series: new Map() };
  if (symbols.length === 0) return empty;
  try {
    const res = await fetch(`${YAHOO_SPARK}?symbols=${symbols.map(encodeURIComponent).join(',')}&range=5y&interval=1d`, {
      headers: {
        accept: 'application/json,text/plain,*/*',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
      },
    });
    if (!res.ok) return empty;
    const raw = await res.json();
    const anchors = new Map();
    const series = new Map();
    for (const item of raw.spark?.result ?? []) {
      const name = symbolToName.get(item.symbol);
      const result = item.response?.[0];
      if (!name || !result) continue;
      const points = pointsFromChart(result);
      anchors.set(name, rangeAnchors(item.symbol, points));
      series.set(name, { meta: result.meta ?? {}, points });
    }
    return { anchors, series };
  } catch {
    return empty;
  }
}

// NSE's own date style, e.g. "03-Dec-2026", so labels read the same either way.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function istDay(ms) {
  const d = new Date(ms + 5.5 * 60 * 60 * 1000);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/**
 * NSE refuses data-centre IPs at times (HTTP 403 from Netlify). Rebuild the
 * same row shape from Yahoo daily closes so the desk keeps working; breadth,
 * valuation and intraday open/high/low are simply absent.
 */
function rowFromYahoo(name, { meta, points }) {
  if (points.length < 2) return null;
  const latest = points.at(-1);
  const last = num(meta.regularMarketPrice) ?? latest.value;
  const today = istDay(num(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : latest.t);
  // the previous session is the last close dated before today's session
  const prior = points.filter((p) => istDay(p.t) !== today);
  const prev = prior.at(-1) ?? null;
  const back = (n) => prior.at(-n) ?? null;
  const latestDate = new Date(latest.t);
  const month = anchorOnOrBefore(points, addMonths(latestDate, -1));
  const year = anchorOnOrBefore(points, addMonths(latestDate, -12));
  const week = back(5);
  const change = prev ? last - prev.value : null;
  return {
    index: name,
    indexSymbol: name,
    last,
    variation: change,
    percentChange: prev && change !== null ? (change / prev.value) * 100 : null,
    open: null,
    high: num(meta.regularMarketDayHigh),
    low: num(meta.regularMarketDayLow),
    previousClose: prev?.value ?? null,
    previousDay: prev ? istDay(prev.t) : null,
    oneWeekAgo: week ? istDay(week.t) : null,
    date30dAgo: month ? istDay(month.t) : null,
    date365dAgo: year ? istDay(year.t) : null,
    previousDayVal: prev?.value ?? null,
    oneWeekAgoVal: week?.value ?? null,
    oneMonthAgoVal: month?.value ?? null,
    oneYearAgoVal: year?.value ?? null,
  };
}

const BROWSER_HEADERS = {
  accept: 'application/json,text/plain,*/*',
  'accept-language': 'en-US,en;q=0.9',
  referer: 'https://www.nseindia.com/',
  'user-agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
};

/** NSE allIndices; on a refusal, pick up session cookies from the home page and retry once. */
async function fetchNse() {
  const opts = (extra = {}) => ({ headers: { ...BROWSER_HEADERS, ...extra }, signal: AbortSignal.timeout(8000) });
  try {
    let res = await fetch(NSE_ALL_INDICES, opts());
    if (res.status === 401 || res.status === 403) {
      const home = await fetch('https://www.nseindia.com/', opts({ accept: 'text/html' }));
      const cookie = (home.headers.getSetCookie?.() ?? [])
        .map((c) => c.split(';')[0])
        .join('; ');
      if (cookie) res = await fetch(NSE_ALL_INDICES, opts({ cookie }));
    }
    if (!res.ok) return { error: `NSE allIndices returned HTTP ${res.status}` };
    return { raw: await res.json() };
  } catch (err) {
    return { error: `NSE allIndices unreachable: ${err?.name ?? 'error'}` };
  }
}

async function getYahooMaxAnchor(indexName) {
  const symbol = YAHOO_SYMBOLS[indexName];
  if (!symbol) return {};
  const cached = historyCache.get(symbol);
  if (cached && Date.now() - cached.storedAt < HISTORY_TTL_MS) return cached.value;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  const period2 = Math.floor(Date.now() / 1000);
  try {
    const res = await fetch(`${YAHOO_CHART}/${encodeURIComponent(symbol)}?period1=0&period2=${period2}&interval=1d`, {
      signal: controller.signal,
      headers: {
        accept: 'application/json,text/plain,*/*',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
      },
    });
    if (!res.ok) return { yahooSymbol: symbol };
    const raw = await res.json();
    const result = raw.chart?.result?.[0];
    const points = pointsFromChart(result);
    if (points.length === 0) return { yahooSymbol: symbol };
    const max = points[0];
    const value = {
      yahooSymbol: symbol,
      maxDate: max ? ymd(new Date(max.t)) : null,
      maxVal: max?.value ?? null,
    };
    historyCache.set(symbol, { storedAt: Date.now(), value });
    return value;
  } catch {
    return { yahooSymbol: symbol };
  } finally {
    clearTimeout(timeout);
  }
}

async function getHistoryAnchors(names, prefetched) {
  const ranges = prefetched ?? (await getYahooRangeAnchors(names));
  const entries = [];
  const concurrency = 1;
  for (let i = 0; i < names.length; i += concurrency) {
    const batch = names.slice(i, i + concurrency);
    const results = await Promise.all(batch.map(async (name) => [
      name,
      { ...(ranges.get(name) ?? {}), ...(await getYahooMaxAnchor(name)) },
    ]));
    entries.push(...results);
  }
  return new Map(entries);
}

function cleanRow(row, anchors = {}) {
  return {
    index: row.index,
    symbol: row.indexSymbol,
    last: num(row.last),
    change: num(row.variation),
    changePct: num(row.percentChange),
    open: num(row.open),
    high: num(row.high),
    low: num(row.low),
    previousClose: num(row.previousClose),
    previousDay: row.previousDay ?? null,
    oneWeekAgo: row.oneWeekAgo ?? null,
    date30dAgo: row.date30dAgo ?? null,
    date365dAgo: row.date365dAgo ?? null,
    previousDayVal: num(row.previousDayVal),
    oneWeekAgoVal: num(row.oneWeekAgoVal),
    oneMonthAgoVal: num(row.oneMonthAgoVal),
    oneYearAgoVal: num(row.oneYearAgoVal),
    advances: num(row.advances),
    declines: num(row.declines),
    unchanged: num(row.unchanged),
    pe: num(row.pe),
    pb: num(row.pb),
    dy: num(row.dy),
    yahooSymbol: anchors.yahooSymbol ?? null,
    sixMonthAgo: anchors.sixMonthAgo ?? null,
    sixMonthAgoVal: anchors.sixMonthAgoVal ?? null,
    ytdStart: anchors.ytdStart ?? null,
    ytdStartVal: anchors.ytdStartVal ?? null,
    fiveYearAgo: anchors.fiveYearAgo ?? null,
    fiveYearAgoVal: anchors.fiveYearAgoVal ?? null,
    maxDate: anchors.maxDate ?? null,
    maxVal: anchors.maxVal ?? null,
    chartTodayPath: row.chartTodayPath ?? null,
    chart30dPath: row.chart30dPath ?? null,
    chart365dPath: row.chart365dPath ?? null,
  };
}

const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export default async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  const [nse, spark] = await Promise.all([fetchNse(), getYahooSpark(WANTED)]);
  const anchors = await getHistoryAnchors(WANTED, spark.anchors);

  let rows;
  let source;
  if (nse.raw) {
    const byName = new Map((nse.raw.data ?? []).map((row) => [row.index, row]));
    rows = WANTED.map((name) => byName.get(name)).filter(Boolean);
    source = 'NSE allIndices';
  } else {
    rows = WANTED.map((name) => spark.series.get(name) && rowFromYahoo(name, spark.series.get(name))).filter(Boolean);
    source = 'Yahoo Finance daily closes (NSE unavailable)';
  }

  if (rows.length === 0) {
    return Response.json(
      { error: nse.error ?? 'No index data', indices: [] },
      { status: 502, headers: { ...headers, 'cache-control': 'no-store' } },
    );
  }

  const indices = rows.map((row) => cleanRow(row, anchors.get(row.index)));

  return Response.json(
    {
      source,
      historySource: 'Yahoo Finance chart API where available',
      ...(nse.error ? { nseError: nse.error } : {}),
      timestamp: nse.raw?.timestamp ?? null,
      fetchedAt: new Date().toISOString(),
      indices,
    },
    {
      headers: {
        ...headers,
        'cache-control': 'public, max-age=30, stale-while-revalidate=90',
      },
    },
  );
};
