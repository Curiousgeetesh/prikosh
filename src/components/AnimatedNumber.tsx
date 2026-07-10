/** A number that springs to its new value - the dashboard reacting, visibly. */
import { useEffect, useRef, useState } from 'react';
import { useSpring } from 'framer-motion';

export function AnimatedNumber({
  value,
  format,
}: {
  value: number;
  format: (n: number) => string;
}) {
  const spring = useSpring(value, { stiffness: 120, damping: 26 });
  const formatRef = useRef(format);
  formatRef.current = format;
  const [text, setText] = useState(() => format(value));

  useEffect(() => {
    spring.set(value);
  }, [value, spring]);

  useEffect(
    () => spring.on('change', (v) => setText(formatRef.current(v))),
    [spring],
  );

  return <span className="num">{text}</span>;
}
