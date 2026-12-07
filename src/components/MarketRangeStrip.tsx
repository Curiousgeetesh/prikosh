import { useId } from 'react';
import { motion } from 'framer-motion';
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
  const id = useId(); // one sliding marker per strip on the page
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
            {range === option.label && (
              <motion.span
                layoutId={`range-${id}`}
                className="market-range-active"
                transition={{ type: 'spring', stiffness: 560, damping: 44, mass: 0.7 }}
              />
            )}
            <span className="market-range-text">{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
