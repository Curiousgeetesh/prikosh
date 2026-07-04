import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { getFund } from '../lib/api';
import { motion } from 'framer-motion';
import { ArrowRight, CalendarRange, Layers, Trophy } from 'lucide-react';
import { FundSearchBox } from '../components/FundSearchBox';
import { HeroBackdrop } from '../components/HeroBackdrop';
import { DeskBestWorst, MarketPulse, WatchlistPulse } from '../components/DeskWidgets';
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
    body: 'Top funds in small cap, mid cap, multi asset and 18 more — ranked by real returns, with costs and risk beside them.',
  },
  {
    to: '/calculators',
    icon: CalendarRange,
    title: 'What would that SIP have done?',
    body: 'Pick any two dates and backtest a SIP or SWP on actual NAV history — not an assumed return.',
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
    <div className="page" style={{ maxWidth: 980 }}>
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        style={{ padding: '48px 0 44px', textAlign: 'center', position: 'relative' }}
      >
        <HeroBackdrop />
        <div style={{ position: 'relative', zIndex: 1 }}>
        <div className="page-eyebrow">प्रियकोश · PriKosh — see clearly, invest calmly</div>
        <h1 style={{ fontSize: 'clamp(30px, 5vw, 46px)', fontWeight: 800, maxWidth: 640, margin: '0 auto' }}>
          Pick funds with your <span style={{ color: 'var(--indigo)', whiteSpace: 'nowrap' }}>eyes open</span>.
        </h1>
        <p className="page-sub" style={{ margin: '14px auto 26px', textAlign: 'center' }}>
          Real NAV history for 37,000+ Indian schemes — returns, risk, backtests and portfolio
          overlap. And when a ratio looks like jargon, Explain mode says what it means in one
          plain line.
        </p>
        <div style={{ maxWidth: 560, margin: '0 auto' }}>
          <FundSearchBox autoFocus onSelect={(code) => navigate(`/fund/${code}`)} />
        </div>
        <div
          style={{
            display: 'flex',
            gap: 8,
            justifyContent: 'center',
            flexWrap: 'wrap',
            marginTop: 14,
          }}
        >
          {SAMPLE_FUNDS.map((f) => (
            <Link
              key={f.code}
              to={`/fund/${f.code}`}
              className="badge"
              style={{ textDecoration: 'none' }}
              onMouseEnter={() => prefetch(f.code)}
            >
              {f.name}
            </Link>
          ))}
        </div>
        </div>
      </motion.section>

      <MarketPulse />
      <WatchlistPulse />
      <DeskBestWorst />

      <section className="grid-3" style={{ marginBottom: 28 }}>
        {DOORS.map(({ to, icon: Icon, title, body }, i) => (
          <motion.div
            key={to}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12 + i * 0.08, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <Link
              to={to}
              className="card card-pad card-lift"
              style={{ display: 'block', height: '100%', textDecoration: 'none', color: 'inherit' }}
            >
              <Icon size={20} style={{ color: 'var(--indigo)' }} />
              <h3 style={{ fontSize: 16, margin: '10px 0 6px' }}>{title}</h3>
              <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>{body}</p>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  marginTop: 12,
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--indigo)',
                }}
              >
                Open <ArrowRight size={14} />
              </span>
            </Link>
          </motion.div>
        ))}
      </section>

      {recent.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 14, color: 'var(--ink-muted)', fontWeight: 600, marginBottom: 8 }}>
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
