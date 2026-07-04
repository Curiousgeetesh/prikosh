import { useEffect } from 'react';

/** Per-page document titles — the tab, history and share previews read right. */
export function useTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · PriKosh`;
    return () => {
      document.title = 'PriKosh · See clearly. Invest calmly.';
    };
  }, [title]);
}
