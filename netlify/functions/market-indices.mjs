const NSE_ALL_INDICES = 'https://www.nseindia.com/api/allIndices';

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

function num(v) {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : Number(v);
  return Number.isFinite(n) ? n : null;
}

function cleanRow(row) {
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

  const res = await fetch(NSE_ALL_INDICES, {
    headers: {
      accept: 'application/json,text/plain,*/*',
      'accept-language': 'en-US,en;q=0.9',
      referer: 'https://www.nseindia.com/',
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
    },
  });

  if (!res.ok) {
    return Response.json(
      { error: `NSE allIndices returned HTTP ${res.status}`, indices: [] },
      { status: 502, headers: { ...headers, 'cache-control': 'no-store' } },
    );
  }

  const raw = await res.json();
  const byName = new Map((raw.data ?? []).map((row) => [row.index, row]));
  const indices = WANTED.map((name) => byName.get(name)).filter(Boolean).map(cleanRow);

  return Response.json(
    {
      source: 'NSE allIndices',
      timestamp: raw.timestamp ?? null,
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
