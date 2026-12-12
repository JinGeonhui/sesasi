import { useLayoutEffect, useRef, type ReactNode } from 'react';

export default function NoteMasonry({ children }: { children: ReactNode }) {
  const host = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = host.current;
    if (!list) return;
    let frame = 0;
    function layout() {
      if (!list) return;
      const gap = 18, width = list.clientWidth;
      const columns = Math.max(1, Math.min(3, Math.floor((width + gap) / (300 + gap))));
      const cardWidth = (width - gap * (columns - 1)) / columns;
      const heights = Array<number>(columns).fill(0);
      const cards = Array.from(list.children) as HTMLElement[];
      for (const card of cards) card.style.width = `${cardWidth}px`;
      for (const card of cards) {
        const column = heights.indexOf(Math.min(...heights));
        card.style.position = 'absolute';
        card.style.left = `${column * (cardWidth + gap)}px`;
        card.style.top = `${heights[column]}px`;
        heights[column] += card.getBoundingClientRect().height + gap;
      }
      list.style.height = `${Math.max(0, ...heights) - (cards.length ? gap : 0)}px`;
    }
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(layout); });
    observer.observe(list); Array.from(list.children).forEach(child => observer.observe(child));
    layout();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [children]);
  return <ul ref={host} className="wn-grid">{children}</ul>;
}
