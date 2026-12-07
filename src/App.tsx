import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import {
  BookOpenText,
  CalendarRange,
  Layers,
  Moon,
  ReceiptIndianRupee,
  Scale,
  Sparkles,
  Sun,
  Trophy,
  Wallet,
} from 'lucide-react';
import { FundSearchBox } from './components/FundSearchBox';
import { LiveStatus } from './components/LiveStatus';
import { useAppState } from './hooks/useAppState';
import { UI_HI } from './lib/explain.hi';

const NAV = [
  { to: '/', label: 'My desk', icon: Sparkles, end: true },
  { to: '/portfolio', label: 'My portfolio', icon: Wallet },
  { to: '/leaders', label: 'Category leaders', icon: Trophy },
  { to: '/compare', label: 'Compare funds', icon: Scale },
  { to: '/overlap', label: 'Portfolio overlap', icon: Layers },
  { to: '/calculators', label: 'SIP & SWP lab', icon: CalendarRange },
  { to: '/tax', label: 'Tax reckoner', icon: ReceiptIndianRupee },
  { to: '/guide', label: 'Plain-words guide', icon: BookOpenText },
];

const MOBILE_NAV = [NAV[0], NAV[1], NAV[2], NAV[4], NAV[5]];

/** the active highlight glides to the page you picked */
const NAV_SLIDE = { type: 'spring', stiffness: 520, damping: 42, mass: 0.8 } as const;

/** a UI word in the visitor's language */
function useT() {
  const { lang } = useAppState();
  return (en: string) => (lang === 'hi' ? (UI_HI[en] ?? en) : en);
}

function SideLink({ to, label, icon: Icon, end }: { to: string; label: string; icon: LucideIcon; end?: boolean }) {
  const t = useT();
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
      {({ isActive }) => (
        <>
          {isActive && <motion.span layoutId="side-nav-active" className="nav-active-bg" transition={NAV_SLIDE} />}
          <Icon size={17} strokeWidth={2} />
          <span className="nav-text">{t(label)}</span>
        </>
      )}
    </NavLink>
  );
}
const MOBILE_LABELS = ['Desk', 'Portfolio', 'Leaders', 'Overlap', 'SIP lab'];

export default function App() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme, explainMode, toggleExplainMode, lang, toggleLang } = useAppState();
  const t = useT();
  const refreshHome = () => {
    navigate('/');
    queryClient.invalidateQueries({ queryKey: ['market-indices'] });
    queryClient.invalidateQueries({ queryKey: ['fund'] });
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <button className="brand" onClick={refreshHome} aria-label="Go to PriKosh home and refresh dashboard">
          <img src="/prikosh.svg" alt="" />
          <div>
            <span className="brand-name">PriKosh</span>
            <span className="brand-hindi" lang="hi">प्रियकोश</span>
          </div>
        </button>

        <div className="nav-section">{t('Analyse')}</div>
        {NAV.slice(0, 5).map((item) => (
          <SideLink key={item.to} {...item} />
        ))}

        <div className="nav-section">{t('Plan & learn')}</div>
        {NAV.slice(5).map((item) => (
          <SideLink key={item.to} {...item} />
        ))}

      </aside>

      <div>
        <header className="topbar">
          <button className="topbar-mark" onClick={refreshHome} aria-label="PriKosh home">
            <img src="/prikosh.svg" alt="" />
          </button>
          <div className="topbar-search">
            <FundSearchBox
              compact
              onSelect={(code) => navigate(`/fund/${code}`)}
              placeholder="Search any of 37,000+ schemes…"
            />
          </div>
          <LiveStatus />
          <button
            className={`explain-pill${explainMode ? ' on' : ''}`}
            onClick={toggleExplainMode}
            title="Explain mode adds a one-line meaning under every ratio and return"
            aria-pressed={explainMode}
          >
            <span className="explain-dot" />
            {t('Explain')}
            <span className="explain-state"> {lang === 'hi' ? (explainMode ? 'चालू' : 'बंद') : explainMode ? 'on' : 'off'}</span>
          </button>
          <button
            className="icon-btn lang-btn"
            onClick={toggleLang}
            aria-label={lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें'}
            title={lang === 'hi' ? 'Switch to English' : 'हिंदी में देखें (Explain mode and menu)'}
          >
            {lang === 'hi' ? 'EN' : 'हिं'}
          </button>
          <button className="icon-btn" onClick={toggleTheme} aria-label="Switch theme">
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </header>

        <main id="main">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav">
        {MOBILE_NAV.map(({ to, icon: Icon, end }, i) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
          >
            {({ isActive }) => (
              <>
                {isActive && <motion.span layoutId="bottom-nav-active" className="nav-active-bar" transition={NAV_SLIDE} />}
                <Icon size={18} strokeWidth={2} />
                {t(MOBILE_LABELS[i])}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
