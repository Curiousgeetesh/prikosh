/**
 * The answer first: one plain sentence about the whole portfolio and three
 * cards (doing well / look at this / this year), each pointing to the
 * section below that has the detail. Built for someone seeing their
 * portfolio laid out for the first time.
 */
import { CalendarClock, Eye, ThumbsUp } from 'lucide-react';
import type { PortfolioLive } from '../../hooks/usePortfolioLive';
import { formatDate, formatINRCompact, formatNumber, tidySchemeName } from '../../lib/format';
import { useCommission } from './CommissionCheck';
import { useReportCard } from './ReportCard';
import { taxSummary } from './TaxPlanner';

const FD_RATE = 7;

const short = (name: string) =>
  tidySchemeName(name)
    .replace(/\s*-\s*(Direct|Regular)( Plan)?.*$/i, '')
    .replace(/\s+Fund$/i, '');

function Card({ tone, icon, title, children, href }: { tone: 'good' | 'look' | 'plan'; icon: React.ReactNode; title: string; children: React.ReactNode; href?: string }) {
  return (
    <div className={`pv-card is-${tone}`}>
      <span className="pv-title">
        {icon} {title}
      </span>
      <p>{children}</p>
      {href && (
        <a className="pv-more" href={href}>
          See the details
        </a>
      )}
    </div>
  );
}

export function PortfolioVerdict({ live }: { live: PortfolioLive }) {
  const commission = useCommission(live);
  const grades = useReportCard(live);
  const tax = taxSummary(live);

  // the sentence
  const xirrKnown = Number.isFinite(live.xirr);
  const pace = xirrKnown
    ? `growing about ${formatNumber(live.xirr, 1)}% a year, ${live.xirr >= FD_RATE ? 'faster' : 'slower'} than a fixed deposit (about ${FD_RATE}%)`
    : live.gain !== null && live.invested
      ? `up ${formatNumber((live.gain / live.invested) * 100, 0)}% on what you put in`
      : 'valued at today’s prices';

  // doing well: a fund ahead of its category, else the best gain
  const ahead = grades.find((g) => g.mark5 === 'good' || (g.mark5 === 'info' && g.mark3 === 'good'));
  const best = [...live.positions]
    .filter((p) => p.gain !== null && p.invested)
    .sort((a, b) => b.gain! / b.invested! - a.gain! / a.invested!)[0];

  // look at this: commission, then a fund behind on both counts, then one fund too big
  const lagging = grades.find((g) => g.mark3 === 'poor' && g.mark5 === 'poor');
  const biggest = [...live.positions].sort((a, b) => b.value - a.value)[0];
  const tooBig = biggest && live.total > 0 && biggest.value / live.total > 0.5 && live.positions.length > 1;

  // this year
  const harvest = tax.plan.reduce((a, p) => a + p.gain, 0);
  const unlock = tax.elss.find((e) => e.next)?.next ?? null;

  return (
    <section className="pv" aria-label="Your portfolio in brief">
      <p className="pv-sentence">
        Your <strong>{formatINRCompact(live.total)}</strong> is {pace}.
      </p>
      <div className="pv-cards">
        <Card tone="good" icon={<ThumbsUp size={15} />} title="Doing well" href="#pf-report">
          {ahead && ahead.y5 !== null && ahead.avg5 !== null
            ? `${short(ahead.x.fund.name)} has grown ${formatNumber(ahead.y5, 1)}% a year over 5 years, ahead of similar funds (${formatNumber(ahead.avg5, 1)}%).`
            : ahead && ahead.y3 !== null && ahead.avg3 !== null
              ? `${short(ahead.x.fund.name)} has grown ${formatNumber(ahead.y3, 1)}% a year over 3 years, ahead of similar funds (${formatNumber(ahead.avg3, 1)}%).`
              : best
                ? `${short(best.fund.name)} is your best performer, up ${formatNumber((best.gain! / best.invested!) * 100, 0)}% on what you put in.`
                : 'Your funds are valued at today’s NAV below.'}
        </Card>

        {commission.yearly > 0 ? (
          <Card tone="look" icon={<Eye size={15} />} title="Look at this" href="#pf-commission">
            {commission.regular.length === 1 ? 'A regular plan is' : `${commission.regular.length} regular plans are`} costing you about{' '}
            <strong>{formatINRCompact(commission.yearly)} a year</strong> in commission. The same fund’s direct plan doesn’t
            charge it.
          </Card>
        ) : lagging ? (
          <Card tone="look" icon={<Eye size={15} />} title="Look at this" href="#pf-report">
            {short(lagging.x.fund.name)} has trailed similar funds over both 3 and 5 years.
          </Card>
        ) : tooBig ? (
          <Card tone="look" icon={<Eye size={15} />} title="Look at this">
            {formatNumber((biggest.value / live.total) * 100, 0)}% of your money is in one fund, {short(biggest.fund.name)}.
          </Card>
        ) : (
          <Card tone="good" icon={<Eye size={15} />} title="Nothing stands out">
            No regular-plan commission and no fund far behind its category.
          </Card>
        )}

        {harvest > 1000 && tax.room > 0 ? (
          <Card tone="plan" icon={<CalendarClock size={15} />} title="This year" href="#pf-tax">
            You can book about <strong>{formatINRCompact(harvest)}</strong> of long-term gains with no tax before 31 March{' '}
            {tax.fy.end.getFullYear()}.
          </Card>
        ) : unlock ? (
          <Card tone="plan" icon={<CalendarClock size={15} />} title="Coming up" href="#pf-tax">
            More of your tax-saving (ELSS) units become free to sell on {formatDate(unlock)}.
          </Card>
        ) : (
          <Card tone="plan" icon={<CalendarClock size={15} />} title="This year">
            No tax deadlines need your attention right now.
          </Card>
        )}
      </div>
    </section>
  );
}
