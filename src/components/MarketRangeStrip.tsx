import { MARKET_RANGE_OPTIONS, type MarketRange } from '../lib/market';

const MONTHS: Record<string, string> = {
  Jan: 'Jan',
  Feb: 'Feb',
  Mar: 'Mar',
  Apr: 'Apr',
  May: 'May',
  Jun: 'Jun',
  Jul: 'Jul',
  Aug: 'Aug',
  Sep: 'Sep',
  Oct: 'Oct',
  Nov: 'Nov',
  Dec: 'Dec',
};

function formatMarketTimestamp(value: string | null | undefined): string {
  if (!value) return 'NSE source';
  const match = value.match(/^(\d{1,2})-([A-Za-z]{3})-\d{4}\s+(\d{1,2}):(\d{2})$/);
  if (!match) return `${value} IST`;
  const [, day, rawMonth, hourText, minute] = match;
  const hour24 = Number(hourText);
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 || 12;
  return `${Number(day)} ${MONTHS[rawMonth] ?? rawMonth}, ${hour12}:${minute} ${suffix} IST`;
}

export function MarketRangeStrip({
  timestamp,
  range,
  onRangeChange,
  ariaLabel,
}: {
  timestamp?: string | null;
  range: MarketRange;
  onRangeChange: (range: MarketRange) => void;
  ariaLabel: string;
}) {
  return (
    <div className="market-range-strip">
      <div className="market-range-meta">
        <span>{formatMarketTimestamp(timestamp)}</span>
        <span aria-hidden="true">·</span>
        <span
          className="market-disclaimer"
          title="Source: NSE allIndices. Values can be delayed or temporarily unavailable. PriKosh shows blanks instead of estimating unsupported ranges."
        >
          Disclaimer
        </span>
      </div>
      <div className="market-range-tabs" role="tablist" aria-label={ariaLabel}>
        {MARKET_RANGE_OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            className={`market-range-tab${range === option.label ? ' active' : ''}`}
            disabled={!option.available}
            aria-selected={range === option.label}
            role="tab"
            title={
              option.available
                ? `${option.label} change`
                : `${option.label} is not available from the current NSE feed, so PriKosh does not estimate it.`
            }
            onClick={() => option.available && onRangeChange(option.label)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
