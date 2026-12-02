"use client";
import { useEffect, useRef } from "react";
export function HighlightEdge() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const tile = ref.current?.closest<HTMLElement>("[data-product-tile]");
    if (!tile) return;
    const observer = new IntersectionObserver(([e]) => {
      tile.dataset.visible = String(e.isIntersecting);
    });
    observer.observe(tile);
    return () => observer.disconnect();
  }, []);
  return <svg ref={ref} aria-hidden="true" className="highlight-edge"><rect x="2" y="2" rx="14" pathLength="100" /></svg>;
}
