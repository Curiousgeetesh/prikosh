import { motion } from 'framer-motion';
import { Explain, PageHeader, Section } from '../components/ui';
import { useTitle } from '../hooks/useTitle';

/**
 * Rates reflect the regime in force since the Finance (No. 2) Act 2024
 * (post 23 July 2024 transactions), as applicable for FY 2025-26.
 * Content is a reckoner, not advice - the page says so.
 */

const EQUITY_ROWS = [
  ['Held 12 months or less (STCG)', '20% flat', 'Plus surcharge and 4% cess'],
  ['Held more than 12 months (LTCG)', '12.5% above ₹1.25 lakh/yr', 'First ₹1.25 lakh of LTCG each year is tax-free (all equity + equity MF combined)'],
  ['Securities Transaction Tax (STT)', '0.001% on redemption', 'Deducted automatically, you’ll barely notice it'],
];

const DEBT_ROWS = [
  ['Bought on/after 1 Apr 2023', 'Your income-tax slab', 'Whatever the holding period. No indexation, no special rate'],
  ['Bought before 1 Apr 2023, held > 24 months', '12.5% without indexation', 'For sales on/after 23 Jul 2024'],
  ['Bought before 1 Apr 2023, held ≤ 24 months', 'Your income-tax slab', ''],
];

const OTHER_ROWS = [
  ['Hybrid: 65%+ in equity (aggressive hybrid, arbitrage)', 'Taxed like an equity fund', '12-month clock, 20% / 12.5% rates'],
  ['Hybrid: 35-65% equity (many balanced advantage / multi asset)', 'Slab if held ≤ 24 months; 12.5% beyond', 'The 24-month clock matters here'],
  ['Gold funds / international FoFs (bought after Apr 2023)', 'Slab ≤ 24 months; 12.5% beyond', 'Rules eased from 1 Apr 2025 onward'],
  ['ELSS (tax-saver)', 'Equity rates + ₹1.5 lakh 80C deduction', '3-year lock-in per instalment; 80C only in the old regime'],
];

const FLOWS = [
  ['IDCW (dividend) payouts', 'Added to your income, taxed at slab', '10% TDS if payouts cross ₹10,000 in a year. Growth plans avoid the drag'],
  ['SIP redemptions', 'Each instalment has its own holding period', 'Units redeem first-in-first-out; a 3-year-old SIP has both long and short lots'],
  ['SWP withdrawals', 'Only the gain portion in each withdrawal is taxed', 'Often far gentler than FD interest, which is fully taxed at slab'],
  ['Switching between funds (or regular → direct)', 'Counts as a sale, so capital gains apply', 'Even though no money reached your bank account'],
];

function TaxTable({ rows }: { rows: string[][] }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th style={{ width: '38%' }}>Situation</th>
            <th style={{ width: '24%' }}>Tax</th>
            <th>Worth knowing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              <td style={{ fontWeight: 600 }}>{r[0]}</td>
              <td>{r[1]}</td>
              <td className="muted" style={{ fontSize: 13 }}>
                {r[2]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Tax() {
  useTitle('Tax reckoner');
  return (
    <div className="page" style={{ maxWidth: 900 }}>
      <PageHeader
        eyebrow="Tax reckoner · FY 2025-26"
        title="What the taxman takes, and when"
        sub="The rules that actually change your returns, category by category. Current for rates in force since July 2024. A reckoner to orient you, not a substitute for your CA."
      />

      <Section title="Equity funds" sub="Schemes holding 65% or more in Indian stocks, including index funds and most flexi/large/mid/small cap funds.">
        <TaxTable rows={EQUITY_ROWS} />
      </Section>

      <Section title="Debt funds" sub="Liquid, gilt, corporate bond, duration funds. The purchase date decides everything.">
        <TaxTable rows={DEBT_ROWS} />
        <div style={{ marginTop: 10 }}>
          <Explain text="Since April 2023, new debt-fund money is taxed exactly like FD interest, and the old indexation advantage is gone. The remaining edge: tax falls due only when you redeem, not every year." />
        </div>
      </Section>

      <Section title="Hybrid, gold, international and ELSS" sub="The in-between cases. Check your fund’s actual equity allocation in its factsheet.">
        <TaxTable rows={OTHER_ROWS} />
      </Section>

      <Section title="Dividends, SIPs, SWPs and switches" sub="How money moving in and out gets treated.">
        <TaxTable rows={FLOWS} />
      </Section>

      <motion.div
        className="card card-pad"
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        style={{ borderLeft: '3px solid var(--marigold)', fontSize: 13.5, color: 'var(--ink-secondary)' }}
      >
        <strong style={{ color: 'var(--ink)' }}>Before you act on this:</strong> surcharge and cess
        sit on top of every rate here, NRI taxation adds TDS at source, and Finance Acts rewrite
        these rules almost every year. Confirm current rates on incometax.gov.in or with a
        chartered accountant before filing.
      </motion.div>
    </div>
  );
}
