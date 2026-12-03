"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Slide = { slug: string; name: string; icon: string | null; art: string | null };
export function FeaturedCatalog({slides}: {slides: Slide[]}) {
  const [active, setActive] = useState(0);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || slides.length < 2) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    function schedule() {
      clearInterval(timer);
      if (visible && !document.hidden && !reduced.matches && !el?.matches(":focus-within"))
        timer = setInterval(() => setActive(i => (i + 1) % slides.length), 6500);
    }
    const observer = new IntersectionObserver(([entry]) => {visible = entry.isIntersecting; schedule()});
    observer.observe(el);
    document.addEventListener("visibilitychange",schedule);
    reduced.addEventListener("change",schedule);
    el.addEventListener("focusin",schedule);
    el.addEventListener("focusout",schedule);
    return () => {clearInterval(timer); observer.disconnect(); document.removeEventListener("visibilitychange",schedule); reduced.removeEventListener("change",schedule); el.removeEventListener("focusin",schedule); el.removeEventListener("focusout",schedule)};
  },[slides.length]);
  useEffect(() => {
    const key = "bw-games-return";
    try {
      const saved = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      const path = sessionStorage.getItem(key + "-path");
      sessionStorage.removeItem(key + "-path");
      if (saved) requestAnimationFrame(() => {
        window.scrollTo(0, Number(saved) || 0);
        if (!path || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const catalog = root.current?.closest(".bw-catalog");
        const link = Array.from(catalog?.querySelectorAll<HTMLAnchorElement>("a:not(.catalog-slide)") ?? [])
          .find(anchor => anchor.pathname === path);
        if (link) link.animate([
          { transform: "scale(.94)", boxShadow: "0 0 0 2px #ab83d3" },
          { transform: "scale(1)", boxShadow: "0 0 0 6px transparent" },
        ], { duration: 570, easing: "cubic-bezier(.2,.85,.3,1)" });
      });
    } catch { /* Storage can be disabled in a private browsing context. */ }
    function remember(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href^='/games/']") : null;
      if (anchor && !event.ctrlKey && !event.metaKey) {
        try { sessionStorage.setItem(key, String(window.scrollY)); sessionStorage.setItem(key + "-path", anchor.pathname); } catch {}
      }
    }
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, []);
  if (!slides.length) return null;
  return <section ref={root} className="game-masthead catalog-feature" aria-label="Featured games">
    {slides.map((slide,i) => <Link href={`/games/${slide.slug}`} key={slide.slug} className="catalog-slide" data-active={active===i} inert={active!==i} aria-hidden={active!==i}>
      {slide.art && <img alt="" className="mast-art" src={slide.art} fetchPriority={i===0?"high":"low"}/>}
      <div className="mast-content"><div className="feature-label">{slide.icon && <img alt="" src={slide.icon}/>} Featured game</div><strong>{slide.name}</strong></div>
    </Link>)}
  </section>;
}
