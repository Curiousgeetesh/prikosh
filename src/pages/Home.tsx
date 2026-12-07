import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { getFund } from '../lib/api';
import { CalendarRange, Layers, Trophy } from 'lucide-react';
import { FundSearchBox } from '../components/FundSearchBox';
import { FundXray } from '../components/FundXray';
import { MarketTicker } from '../components/MarketTicker';
import { DeskBestWorst, MarketPulse, SectorHeatmap, WatchlistPulse } from '../components/DeskWidgets';
import { storage } from '../lib/storage';
import { tidySchemeName } from '../lib/format';

const SAMPLE_FUNDS = [
  { code: 122639, name: 'Parag Parikh Flexi Cap' },
  { code: 120828, name: 'Quant Small Cap' },
  { code: 118989, name: 'HDFC Mid Cap' },
  { code: 120586, name: 'ICICI Pru Large Cap' },
];

const DOORS = [
  {
    to: '/leaders',
    icon: Trophy,
    title: 'Who leads each category?',
    body: 'Top funds in small cap, mid cap, multi asset and 18 more, ranked by real returns with costs and risk beside them.',
  },
  {
    to: '/calculators',
    icon: CalendarRange,
    title: 'What would that SIP have done?',
    body: 'Pick any two dates and backtest a SIP or SWP on actual NAV history, not an assumed return.',
  },
  {
    to: '/overlap',
    icon: Layers,
    title: 'Do my funds own the same stocks?',
    body: 'Check how much two funds overlap, stock by stock and sector by sector, before you double up.',
  },
];

export default function Home() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const recent = storage.getRecent();
  const prefetch = (code: number) =>
    queryClient.prefetchQuery({
      queryKey: ['fund', code],
      queryFn: () => getFund(code),
      staleTime: 30 * 60 * 1000,
    });

  return (
    <div className="page" style={{ maxWidth: 1160 }}>
      <MarketTicker />
      <section className="home-hero">
        <div className="home-hero-text">
        <h1 className="home-title">Look inside a mutual fund before you put money in it.</h1>
        <p className="home-sub">
          Returns, risk, SIP backtests and portfolio overlap for 37,000+ Indian schemes, worked out from their
          real daily NAVs. Turn on Explain and every number gets one plain line about what it means.
        </p>
        <div className="home-search">
          <FundSearchBox autoFocus placeholder="Search any fund by name" onSelect={(code) => navigate(`/fund/${code}`)} />
        </div>
        <p className="home-try">
          <span>Try</span>
          {SAMPLE_FUNDS.map((f) => (
            <Link key={f.code} to={`/fund/${f.code}`} onMouseEnter={() => prefetch(f.code)}>
              {f.name}
            </Link>
          ))}
        </p>
        </div>
        <FundXray />
      </section>

      <MarketPulse />
      <SectorHeatmap />
      <WatchlistPulse />
      <DeskBestWorst />

      <section className="grid-3 home-doors">
        {DOORS.map(({ to, icon: Icon, title, body }) => (
          <Link key={to} to={to} className="card card-pad card-lift home-door">
            <Icon size={18} aria-hidden />
            <h3>{title}</h3>
            <p>{body}</p>
          </Link>
        ))}
      </section>

      {recent.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>
            Recently viewed
          </h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {recent.map((r) => (
              <Link
                key={r.schemeCode}
                to={`/fund/${r.schemeCode}`}
                className="badge"
                style={{ textDecoration: 'none' }}
              >
                {tidySchemeName(r.schemeName).slice(0, 44)}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
