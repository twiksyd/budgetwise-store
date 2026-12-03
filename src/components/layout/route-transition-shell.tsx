"use client";

import { useEffect, useMemo, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";

type RouteMotionKind = "general" | "catalog-return" | "catalog" | "forward" | "back" | "cart";

function getRouteDepth(pathname: string) {
  if (pathname === "/") return 0;
  if (pathname === "/games") return 1;
  if (pathname.startsWith("/games/")) return 2;
  if (pathname === "/cart") return 3;
  if (pathname === "/checkout") return 4;
  if (pathname.startsWith("/checkout/")) return 5;
  return 1;
}

function getRouteMotionKind(
  previousPathname: string | null,
  pathname: string,
): RouteMotionKind {
  if (pathname === "/cart") return "cart";
  if (!previousPathname) return "general";
  if (previousPathname === "/" && pathname === "/games") return "catalog";

  if (previousPathname.startsWith("/games/") && pathname === "/games") return "catalog-return";

  const previousDepth = getRouteDepth(previousPathname);
  const nextDepth = getRouteDepth(pathname);

  if (nextDepth < previousDepth) return "back";
  if (nextDepth > previousDepth) return "forward";
  return "general";
}

function getInitialState(kind: RouteMotionKind, reduceMotion: boolean) {
  if (reduceMotion) return { opacity: 0 };

  if (kind === "cart") {
    return { opacity: 0, x: 18, y: 0, scale: 1 };
  }

  if (kind === "catalog") {
    return { opacity: 0, x: 0, y: 14, scale: 0.996 };
  }

  if (kind === "forward") {
    return { opacity: 0, x: 12, y: 0, scale: 0.995 };
  }

  if (kind === "back") {
    return { opacity: 0, x: -10, y: 0, scale: 0.998 };
  }

  return { opacity: 0, x: 0, y: 12, scale: 0.995 };
}

function getExitState(kind: RouteMotionKind, reduceMotion: boolean) {
  if (reduceMotion) return { opacity: 0 };

  if (kind === "cart" || kind === "forward") {
    return { opacity: 0, x: -8, y: 0, scale: 0.995 };
  }

  if (kind === "catalog") {
    return { opacity: 0, x: 0, y: -8, scale: 0.99 };
  }

  if (kind === "back") {
    return { opacity: 0, x: 12, y: 0, scale: 0.998 };
  }

  return { opacity: 0, x: 0, y: -8, scale: 0.992 };
}

export function RouteTransitionShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  const previousPathnameRef = useRef<string | null>(null);
  const reduceMotion = Boolean(useReducedMotion());
  const kind = useMemo(
    () => getRouteMotionKind(previousPathnameRef.current, pathname),
    [pathname],
  );

  useEffect(() => {
    previousPathnameRef.current = pathname;
  }, [pathname]);

  // The cart sits on a barely-there neutral tone so its white item surfaces
  // read as surfaces. It lives here (not on the page) so it fills down to
  // the footer on short carts without a viewport-height spacer.
  const pageTone =
    pathname === "/cart"
      ? "bg-[color-mix(in_oklch,var(--muted)_55%,var(--background))]"
      : "bg-background";

  return (
    <main className={`relative flex-1 overflow-x-clip ${pageTone}`}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={pathname}
          data-route-entry={kind}
          initial={reduceMotion || kind === "catalog" || kind === "catalog-return" ? false : pathname.startsWith("/games") ? { opacity: 0 } : getInitialState(kind, false)}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          exit={pathname.startsWith("/games") ? { opacity: 1 } : getExitState(kind, reduceMotion)}
          transition={{
            duration: reduceMotion ? 0 : kind === "cart" ? 0.24 : 0.2,
            ease: [0.22, 1, 0.36, 1],
          }}
          // No viewport-height spacer: <main> is flex-1 in the body's
          // min-h-screen column, so short pages push the footer to the
          // bottom of the viewport on their own.
          className={`${pageTone} will-change-transform`}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </main>
  );
}
