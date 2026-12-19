import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { requireAdmin } from "@/lib/auth/admin";
import { GameProductCatalog } from "@/components/admin/game-product-catalog";
import { getGameCatalogForAdmin } from "@/lib/queries/admin-game-catalog";
import { GAME_AVAILABILITY_LABELS } from "@/types/store-operations";

export const metadata: Metadata = {
  title: "Game Catalog",
  robots: { index: false, follow: false },
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function GameCatalogPage({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  // Must run before any privileged read (see catalog/page.tsx).
  await requireAdmin();
  const { gameId } = await params;
  if (!UUID_RE.test(gameId)) notFound();

  const catalog = await getGameCatalogForAdmin(gameId.toLowerCase());
  if (!catalog) notFound();
  const { game, products } = catalog;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/admin/catalog"
          prefetch={false}
          className="text-muted-foreground hover:text-foreground -ml-1 inline-flex w-fit items-center gap-1 rounded-lg px-1 py-1 text-sm"
        >
          <ChevronLeft className="size-4" />
          All games
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="font-heading text-2xl font-semibold tracking-tight break-words">
              {game.name}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              {game.category ? `${game.category} · ` : ""}
              Game status: {GAME_AVAILABILITY_LABELS[game.availabilityStatus]}
            </p>
          </div>
          {game.availabilityStatus !== "hidden" && (
            <Link
              href={`/games/${game.slug}`}
              target="_blank"
              prefetch={false}
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
            >
              View on store
              <ExternalLink className="size-3.5" />
            </Link>
          )}
        </div>
      </div>

      <GameProductCatalog game={game} initialProducts={products} />
    </div>
  );
}
