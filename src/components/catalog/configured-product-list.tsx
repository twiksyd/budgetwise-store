"use client";

import { useMemo, useState } from "react";
import { motion, type Variants } from "framer-motion";
import { Gamepad2 } from "lucide-react";
import { GamepassCard } from "@/components/catalog/gamepass-card";
import { newPassesFirst, prioritizeSections } from "@/lib/pass-priority";
import type { ProductBadgeValue } from "@/components/catalog/product-badge";
import {
  BackToCategoriesButton,
  ProductDiscoveryBar,
  ProductSearchEmptyState,
  useScrolledPast,
  useSectionScrollSpy,
} from "@/components/catalog/product-discovery-bar";
import type { ProductCardAccentSettings } from "@/lib/product-card-accent";
import type { ProductArtworkSource } from "@/lib/product-artwork-source";
import type { ConfiguredProductSection } from "@/lib/queries/product-layout";
import { getBestValueId, getConfiguredBadge } from "@/lib/merchandising";
import { getProductCategory } from "@/lib/product-category";
import {
  filterSectionsBySearch,
  normalizeSearchText,
  sectionAnchorId,
} from "@/lib/product-search";
import { cn } from "@/lib/utils";

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" } },
};

export function ConfiguredProductList({
  sections: originalSections,
  gameId,
  gameSlug,
  gameName,
  gameIconUrl = null,
  orderingDisabled = false,
  robloxIconUrls,
  productArtworkSources,
  cardBackgroundUrls,
  accentSettings,
}: {
  sections: ConfiguredProductSection[];
  gameId: string;
  gameSlug: string;
  gameName: string;
  gameIconUrl?: string | null;
  orderingDisabled?: boolean;
  robloxIconUrls?: Map<string, string>;
  productArtworkSources?: Map<string, ProductArtworkSource>;
  cardBackgroundUrls?: Map<string, string>;
  accentSettings?: ProductCardAccentSettings;
}) {
  const sections = useMemo(() => prioritizeSections(originalSections), [originalSections]);
  const [query, setQuery] = useState("");
  const normalizedQuery = normalizeSearchText(query);
  const totalItemCount = useMemo(
    () => sections.reduce((sum, s) => sum + s.items.length, 0),
    [sections],
  );

  const filteredSections = useMemo(
    () => filterSectionsBySearch(sections, normalizedQuery),
    [sections, normalizedQuery],
  );

  const sectionIds = useMemo(
    () => sections.map((s) => sectionAnchorId(gameSlug, s.id ?? "uncategorized")),
    [sections, gameSlug],
  );
  const activeId = useSectionScrollSpy(sectionIds);

  const categories = useMemo(
    () =>
      (normalizedQuery ? filteredSections : sections).map((s) => ({
        id: sectionAnchorId(gameSlug, s.id ?? "uncategorized"),
        label: s.name,
        count: s.items.length,
      })),
    [filteredSections, sections, normalizedQuery, gameSlug],
  );

  const showSearch = totalItemCount > 6;
  const discoveryBarId = `${gameSlug}-product-discovery`;
  const showBackToCategories =
    useScrolledPast(discoveryBarId) && sections.length > 2;

  return (
    <div className="mt-7">
      {(showSearch || sections.length > 1) && (
        <div id={discoveryBarId} className="mb-8 sm:mb-12">
          <ProductDiscoveryBar
            query={query}
            onQueryChange={setQuery}
            showSearch={showSearch}
            categories={categories}
            activeId={activeId}
            searchInputId={`${gameSlug}-product-search`}
          />
        </div>
      )}

      {filteredSections.length === 0 ? (
        <ProductSearchEmptyState onClear={() => setQuery("")} />
      ) : (
        <div className="flex flex-col gap-8 sm:gap-14">
          {filteredSections.map((section, index) => {
        const bestValueId = getBestValueId(
          section.items.filter(
            (i) =>
              i.availability_status !== "out_of_stock" &&
              i.availability_status !== "coming_soon",
          ),
        );

        return (
          <section
            key={section.id ?? "uncategorized"}
            id={sectionAnchorId(gameSlug, section.id ?? "uncategorized")}
            className={cn(
              "scroll-mt-24",
              index > 0 && "border-border/60 border-t pt-8 sm:pt-10",
            )}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="bg-primary/10 flex size-9 shrink-0 items-center justify-center rounded-2xl sm:size-10">
                  <Gamepad2 className="text-primary size-4.5 sm:size-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-heading text-xl font-semibold tracking-tight sm:text-3xl">
                    {section.name}
                  </h2>
                </div>
              </div>
              <p className="bg-muted text-muted-foreground shrink-0 rounded-full px-3 py-1 text-xs font-medium">
                {section.items.length} option
                {section.items.length === 1 ? "" : "s"}
              </p>
            </div>

            <motion.div
              variants={container}
              initial="hidden"
              animate="show"
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3"
            >
              {[...section.items].sort(newPassesFirst).map((gamepass) => {
                const category = getProductCategory(gamepass.name);
                const isBestValue = gamepass.id === bestValueId;
                const badge: ProductBadgeValue | null = isBestValue
                  ? "best-value"
                  : getConfiguredBadge(gamepass.id);

                return (
                  <motion.div key={gamepass.id} variants={item}>
                    <GamepassCard
                      gamepass={gamepass}
                      gameId={gameId}
                      gameSlug={gameSlug}
                      gameName={gameName}
                      gameIconUrl={gameIconUrl}
                      category={category}
                      badge={badge}
                      featured={isBestValue}
                      orderingDisabled={orderingDisabled}
                      robloxIconUrl={robloxIconUrls?.get(gamepass.id)}
                      hasProductSpecificArtwork={
                        productArtworkSources?.get(gamepass.id) === "manual" ||
                        productArtworkSources?.get(gamepass.id) === "roblox"
                      }
                      cardBackgroundUrl={cardBackgroundUrls?.get(gamepass.id)}
                      accentSettings={accentSettings}
                    />
                  </motion.div>
                );
              })}
            </motion.div>
          </section>
        );
          })}
        </div>
      )}

      <BackToCategoriesButton targetId={discoveryBarId} show={showBackToCategories} />
    </div>
  );
}
