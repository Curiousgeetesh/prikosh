import { MARKET_RANGE_OPTIONS, type MarketRange } from '../lib/market';

export function MarketRangeStrip({
  range,
  onRangeChange,
  ariaLabel,
}: {
  range: MarketRange;
  onRangeChange: (range: MarketRange) => void;
  ariaLabel: string;
}) {
  return (
    <div className="market-range-strip">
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
                : `${option.label} is not available from the verified market feeds.`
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
