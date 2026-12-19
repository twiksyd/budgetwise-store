"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { CatalogAdminGame } from "@/lib/queries/admin-game-catalog";
import { GAME_AVAILABILITY_LABELS } from "@/types/store-operations";

export function CatalogGamePicker({ games }: { games: CatalogAdminGame[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return games;
    return games.filter(
      (game) =>
        game.name.toLowerCase().includes(needle) ||
        (game.category?.toLowerCase().includes(needle) ?? false),
    );
  }, [games, query]);

  return (
    <div className="flex flex-col gap-4">
      <label className="relative block">
        <span className="sr-only">Search games</span>
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search games"
          className="h-11 pl-9 text-base sm:h-10 sm:text-sm"
          autoComplete="off"
        />
      </label>

      {filtered.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
          No games match “{query.trim()}”.
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {filtered.map((game) => (
            <li key={game.id}>
              <Link
                href={`/admin/catalog/${game.id}`}
                prefetch={false}
                className="border-border/70 hover:bg-muted/60 focus-visible:ring-ring/50 flex min-h-16 items-center gap-3 rounded-xl border px-4 py-3 transition-colors outline-none focus-visible:ring-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{game.name}</p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {game.activeCount} active
                    {game.archivedCount > 0 && ` · ${game.archivedCount} archived`}
                    {game.availabilityStatus !== "available" &&
                      ` · ${GAME_AVAILABILITY_LABELS[game.availabilityStatus]}`}
                  </p>
                </div>
                <ChevronRight className="text-muted-foreground size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
