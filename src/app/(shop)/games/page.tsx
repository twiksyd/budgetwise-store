import type { Metadata } from "next";
import { FeaturedCatalog } from "@/components/catalog/featured-catalog";
import { featuredArtwork } from "@/config/featured-art";
import { Gamepad2 } from "lucide-react";
import { getFeaturedStoreGames, getGameProductCounts, getGamesAndPresentation } from "@/lib/queries/catalog";
import { GamesExplorer } from "@/components/catalog/games-explorer";
import { EmptyState } from "@/components/shared/empty-state";
import { OrderingProgress } from "@/components/ordering/ordering-progress";
import { SupportHelpLink } from "@/components/ordering/support-help-link";
import { isRobuxViaLinkEnabled } from "@/lib/store-status";

export const metadata: Metadata = {
  title: "Browse games",
  description: "Browse every game BudgetWise supports.",
};

export const dynamic = "force-dynamic";

export default async function GamesPage() {
  const [{ games, presentation }, productCounts, robuxViaLinkEnabled] = await Promise.all([
    getGamesAndPresentation(),
    getGameProductCounts(),
    isRobuxViaLinkEnabled(),
  ]);

  const slides = getFeaturedStoreGames(
    games.filter((game) => productCounts[game.id] > 0),
    presentation,
  ).map((game) => ({
    slug: game.slug,
    name: game.name,
    icon: game.icon_url,
    art: featuredArtwork[game.slug] ?? game.icon_url,
  }));
  return (
    <div className="bw-catalog mx-auto max-w-6xl px-4 pb-12 sm:px-6">
      <FeaturedCatalog slides={slides} />
      <OrderingProgress currentStep={1} className="sm:max-w-sm" />

      <h1 className="font-heading mt-4 text-2xl font-semibold tracking-tight sm:mt-6 sm:text-4xl">
        Pumili ng Game
      </h1>

      {games.length === 0 ? (
        <div className="mt-16">
          <EmptyState
            icon={Gamepad2}
            title="No games yet"
            description="We're setting up the catalog. Check back shortly."
          />
        </div>
      ) : (
        <div className="mt-2 sm:mt-5">
          <GamesExplorer
            games={games}
            productCounts={productCounts}
            robuxViaLinkEnabled={robuxViaLinkEnabled}
          />
        </div>
      )}

      <div className="mt-4">
        <SupportHelpLink />
      </div>
    </div>
  );
}
