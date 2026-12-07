/**
 * Tax this financial year, for equity-oriented funds (12-month clock, first
 * ₹1.25 lakh of long-term gains a year tax-free, 12.5% above it, 20% on
 * short-term). Built from the statement's purchase lots, first in first out,
 * valued at the latest NAV. Other fund types are listed, not computed.
 */
import { formatDate, formatINRCompact, formatNumber, tidySchemeName } from '../../lib/format';
import {
  LTCG_EXEMPTION,
  LTCG_RATE,
  STCG_RATE,
  addYears,
  financialYear,
  isElss,
  isEquityOriented,
  isLongTerm,
  lotsFromTransactions,
  lotsMatch,
} from '../../lib/portfolio';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { Explain, MetricTile } from '../ui';

const SOON_DAYS = 60;

/** This year's tax picture, shared by this section and the page's summary. */
export function taxSummary(live: PortfolioLive) {
  const today = new Date();
  const fy = financialYear(today);
  const inFy = (iso: string) => {
    const d = new Date(iso);
    return d >= fy.start && d <= fy.end;
  };

  let bookedLT = 0;
  let bookedST = 0;
  let heldLT = 0;
  let lossLT = 0;
  let lossST = 0;
  const harvestable: { name: string; lots: { units: number; gain: number }[]; nav: number }[] = [];
  const soon: { name: string; date: Date; gain: number }[] = [];
  const elss: { name: string; locked: number; unlocked: number; next: Date | null }[] = [];
  const skipped: string[] = [];

  for (const x of live.positions) {
    const name = tidySchemeName(x.fund.name);
    if (!x.category || !isEquityOriented(x.category)) {
      skipped.push(name);
      continue;
    }
    const { open, realised } = lotsFromTransactions(x.fund.transactions);
    if (!x.fund.transactions.length || !lotsMatch(x.fund, open)) {
      skipped.push(name);
      continue;
    }
    const nav = x.value / x.fund.units;
    for (const r of realised.filter((r) => inFy(r.saleDate))) {
      if (isLongTerm(r.buyDate, new Date(r.saleDate))) bookedLT += r.gain;
      else bookedST += r.gain;
    }
    const ltLots: { units: number; gain: number }[] = [];
    for (const lot of open) {
      const gain = lot.units * (nav - lot.nav);
      const lt = isLongTerm(lot.date, today);
      if (gain < 0) {
        if (lt) lossLT += gain;
        else lossST += gain;
      } else if (lt) {
        heldLT += gain;
      } else {
        const turns = addYears(lot.date, 1);
        turns.setDate(turns.getDate() + 1);
        if (turns.getTime() - today.getTime() < SOON_DAYS * 86_400_000) soon.push({ name, date: turns, gain });
      }
      // FIFO: only the unbroken run of oldest long-term lots can be sold first,
      // and ELSS units still inside their 3-year lock can't be sold at all
      const locked = isElss(x.category) && addYears(lot.date, 3) > today;
      if (lt && !locked && ltLots.length === open.indexOf(lot)) ltLots.push({ units: lot.units, gain });
    }
    if (ltLots.some((l) => l.gain > 0)) harvestable.push({ name, lots: ltLots, nav });
    if (isElss(x.category)) {
      const unlockDates = open.map((l) => addYears(l.date, 3));
      const locked = open.filter((_, k) => unlockDates[k] > today).reduce((a, l) => a + l.units, 0);
      const future = unlockDates.filter((d) => d > today).sort((a, b) => a.getTime() - b.getTime());
      elss.push({ name, locked, unlocked: x.fund.units - locked, next: future[0] ?? null });
    }
  }

  const room = Math.max(0, LTCG_EXEMPTION - Math.max(0, bookedLT));
  // fill the room fund by fund, largest long-term gain first, oldest lots first
  let left = room;
  const plan = harvestable
    .map((h) => ({ ...h, total: h.lots.reduce((a, l) => a + Math.max(0, l.gain), 0) }))
    .sort((a, b) => b.total - a.total)
    .map((h) => {
      let units = 0;
      let gain = 0;
      for (const lot of h.lots) {
        if (left <= 0) break;
        if (lot.gain <= 0) {
          units += lot.units; // a losing old lot is sold first anyway, and offsets
          gain += lot.gain;
          left -= lot.gain;
          continue;
        }
        const take = Math.min(1, left / lot.gain);
        units += lot.units * take;
        gain += lot.gain * take;
        left -= lot.gain * take;
      }
      return { name: h.name, units, gain, amount: units * h.nav };
    })
    .filter((p) => p.gain > 1);
  return { fy, room, bookedLT, bookedST, heldLT, lossLT, lossST, plan, soon, elss, skipped };
}

export function TaxPlanner({ live }: { live: PortfolioLive }) {
  const { fy, room, bookedLT, bookedST, heldLT, lossLT, lossST, plan, soon, elss, skipped } = taxSummary(live);

  return (
    <section id="pf-tax" className="card card-pad" style={{ marginBottom: 20 }}>
      <h2 style={{ fontSize: 19 }}>Tax this year ({fy.label})</h2>
      <p style={{ marginTop: 6, color: 'var(--ink-secondary)', maxWidth: '72ch', fontSize: 14 }}>
        For equity funds, the first {formatINRCompact(LTCG_EXEMPTION)} of long-term gains (units held over a year) is
        tax-free every financial year; above that it’s {LTCG_RATE}%, and short-term gains are {STCG_RATE}%. Unused room
        doesn’t carry over.
      </p>

      <div className="grid-3" style={{ margin: '14px 0' }}>
        <MetricTile label="Tax-free room left" value={formatINRCompact(room)} tone={room > 0 ? 'gain' : null} sub={`until 31 March ${fy.end.getFullYear()}`} />
        <MetricTile label="Long-term gains you hold" value={formatINRCompact(heldLT)} sub="on units held over a year" />
        <MetricTile
          label="Booked this year"
          value={formatINRCompact(bookedLT + bookedST)}
          sub={`${formatINRCompact(bookedLT)} long-term, ${formatINRCompact(bookedST)} short-term`}
        />
      </div>

      {plan.length > 0 && room > 0 && (
        <>
          <h3 className="pf-h3">Using this year’s tax-free room</h3>
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 8 }}>
            Selling these units books about {formatINRCompact(plan.reduce((a, p) => a + p.gain, 0))} of long-term gain
            with no tax. Buying back afterwards resets your cost higher, so less is taxed when you finally sell.
          </p>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Fund</th>
                  <th className="r">Units</th>
                  <th className="r">About</th>
                  <th className="r">Gain booked</th>
                </tr>
              </thead>
              <tbody>
                {plan.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td className="r mono">{formatNumber(p.units, 3)}</td>
                    <td className="r mono">{formatINRCompact(p.amount)}</td>
                    <td className="r mono gain">{formatINRCompact(p.gain)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {soon.length > 0 && (
        <>
          <h3 className="pf-h3">Turning long-term soon</h3>
          <ul className="pf-list">
            {soon
              .sort((a, b) => a.date.getTime() - b.date.getTime())
              .map((s, k) => (
                <li key={k}>
                  {s.name}: {formatINRCompact(s.gain)} of gain becomes long-term on <strong>{formatDate(s.date)}</strong>{' '}
                  (taxed {LTCG_RATE}% instead of {STCG_RATE}% if sold after).
                </li>
              ))}
          </ul>
        </>
      )}

      {(lossST < -1 || lossLT < -1) && (
        <>
          <h3 className="pf-h3">Losses you could use</h3>
          <p className="muted" style={{ fontSize: 13.5 }}>
            Unrealised short-term losses {formatINRCompact(lossST)} can be set off against short- or long-term gains;
            long-term losses {formatINRCompact(lossLT)} only against long-term gains. Booked losses can be carried
            forward for 8 years if you file your return on time.
          </p>
        </>
      )}

      {elss.length > 0 && (
        <>
          <h3 className="pf-h3">ELSS lock-in</h3>
          <ul className="pf-list">
            {elss.map((e) => (
              <li key={e.name}>
                {e.name}: {formatNumber(e.unlocked, 3)} units free to sell, {formatNumber(e.locked, 3)} locked
                {e.next ? `; next units unlock on ${formatDate(e.next)}` : ''}.
              </li>
            ))}
          </ul>
        </>
      )}

      {skipped.length > 0 && (
        <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
          Not included: {skipped.join(', ')} (debt, gold, international or hybrid funds follow different rules, or the
          statement lacks their full history).
        </p>
      )}
      <Explain text="Figures use the latest NAV and first-in-first-out, the way capital gains are worked out for mutual funds. Exit loads and any gains outside these funds (shares, other folios) aren’t counted." />
    </section>
  );
}
