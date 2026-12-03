import "server-only";
import { withGameArtwork } from "@/lib/game-artwork";

import { createAdminClient } from "@/lib/supabase/admin";
import type { ProductArtworkSource } from "@/lib/product-artwork-source";
import {
  DEFAULT_PRODUCT_CARD_ACCENT_SETTINGS,
  type ProductCardAccentSettingsWithMeta,
} from "@/lib/product-card-accent";
import { getDefaultProductCardAccentSettings } from "@/lib/queries/product-card-accent-settings";
import { getRobloxIdentity } from "@/lib/queries/roblox-identity";
import type { GameAvailabilityStatus } from "@/types/store-operations";
import type { ProductAvailabilityStatus } from "@/types/store-operations";

export interface CatalogLayoutGame {
  id: string;
  name: string;
  category: string | null;
  iconUrl: string | null;
  sortOrder: number;
  sourceSortOrder: number | null;
  isFeatured: boolean;
  featuredOrder: number | null;
  availabilityStatus: GameAvailabilityStatus;
}

export interface CatalogLayoutData {
  games: CatalogLayoutGame[];
  featuredGameLimit: number;
  productLayout: CatalogProductLayoutData;
}

export interface CatalogProductLayoutSection {
  id: string;
  gameId: string;
  name: string;
  sortOrder: number;
}

export interface CatalogProductLayoutProduct {
  id: string;
  gameId: string;
  name: string;
  highlight?: import("@/types/pass-highlight").PassHighlight;
  displayName: string | null;
  robuxAmount: number;
  price: number;
  availabilityStatus: ProductAvailabilityStatus;
  sectionId: string | null;
  sortOrder: number;
  artworkUrl: string | null;
  artworkSource: ProductArtworkSource | null;
  cardBackgroundUrl: string | null;
}

export interface CatalogProductLayoutGame {
  gameId: string;
  sections: CatalogProductLayoutSection[];
  products: CatalogProductLayoutProduct[];
  hasCustomLayout: boolean;
  accentSettings: ProductCardAccentSettingsWithMeta;
}

export interface CatalogProductLayoutData {
  games: CatalogProductLayoutGame[];
}

type PresentationRow = {
  game_id: string;
  sort_order: number;
  is_featured: boolean;
  featured_order: number | null;
};

const DEFAULT_FEATURED_GAME_LIMIT = 6;

function availabilityBucket(status: GameAvailabilityStatus) {
  return status === "available" ? 0 : 1;
}

function isMissingProductLayoutTableError(error: {
  code?: string;
  message?: string;
}) {
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.message?.includes("store_product_sections") === true ||
    error.message?.includes("store_product_presentation") === true ||
    error.message?.includes("store_product_display_names") === true
  );
}

function isMissingOptionalTableError(
  error: { code?: string; message?: string },
  tableName: string,
) {
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.message?.includes(tableName) === true
  );
}

function normalizeRobloxProductName(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*(pass|gamepass)$/i, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
}

export async function getCatalogLayoutData(): Promise<CatalogLayoutData> {
  const supabase = createAdminClient();

  // Fetch all catalog layout tables in a single parallel batch (1 round-trip
  // instead of a 5-stage sequential waterfall and 750-UUID `.in()` filters).
  const [
    gamesResult,
    gamePresentationResult,
    settingsResult,
    productsResult,
    sectionsResult,
    productPresentationResult,
    displayNamesResult,
    highlightsResult,
    overridesResult,
    robloxCacheResult,
    cardBackgroundsResult,
    accentSettingsResult,
    identity,
  ] = await Promise.all([
    supabase
      .from("games")
      .select("id, name, category, icon_url, sort_order, availability_status")
      .order("sort_order", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true }),
    supabase
      .from("store_game_presentation")
      .select("game_id, sort_order, is_featured, featured_order"),
    supabase
      .from("storefront_presentation_settings")
      .select("featured_game_limit")
      .eq("id", true)
      .maybeSingle(),
    supabase
      .from("store_gamepasses")
      .select("id, game_id, name, robux_amount, price, availability_status")
      .order("robux_amount", { ascending: true }),
    supabase
      .from("store_product_sections")
      .select("id, game_id, name, sort_order")
      .order("sort_order", { ascending: true }),
    supabase
      .from("store_product_presentation")
      .select("gamepass_id, game_id, section_id, sort_order"),
    supabase
      .from("store_product_display_names")
      .select("gamepass_id, display_name"),
    supabase.from("store_pass_highlights").select("gamepass_id,mode"),
    supabase
      .from("product_artwork_overrides")
      .select("gamepass_id, source, icon_url"),
    supabase
      .from("roblox_gamepass_icon_cache")
      .select(
        "gamepass_id, roblox_universe_id, roblox_gamepass_id, status, icon_url, matched_name, last_verified_at",
      )
      .eq("status", "matched"),
    supabase
      .from("store_product_card_backgrounds")
      .select("gamepass_id, image_url"),
    supabase
      .from("store_game_card_accent_settings")
      .select(
        "game_id, enabled, blur_px, offset_x_percent, offset_y_px, scale_percent, opacity_percent, fade_start_percent, fade_width_percent",
      ),
    getRobloxIdentity(),
  ]);

  if (gamesResult.error) throw gamesResult.error;
  if (gamePresentationResult.error) throw gamePresentationResult.error;
  if (settingsResult.error) throw settingsResult.error;
  if (productsResult.error) throw productsResult.error;
  if (sectionsResult.error || productPresentationResult.error) {
    const error = sectionsResult.error ?? productPresentationResult.error;
    if (!error || !isMissingProductLayoutTableError(error)) {
      throw error;
    }
  }
  if (
    displayNamesResult.error &&
    !isMissingProductLayoutTableError(displayNamesResult.error)
  ) {
    throw displayNamesResult.error;
  }
  if (highlightsResult.error) throw highlightsResult.error;
  if (
    overridesResult.error &&
    !isMissingOptionalTableError(overridesResult.error, "product_artwork_overrides")
  ) {
    throw overridesResult.error;
  }
  if (robloxCacheResult.error) throw robloxCacheResult.error;
  if (
    cardBackgroundsResult.error &&
    !isMissingOptionalTableError(
      cardBackgroundsResult.error,
      "store_product_card_backgrounds",
    )
  ) {
    throw cardBackgroundsResult.error;
  }
  if (
    accentSettingsResult.error &&
    !isMissingOptionalTableError(
      accentSettingsResult.error,
      "store_game_card_accent_settings",
    )
  ) {
    throw accentSettingsResult.error;
  }

  const presentationByGameId = new Map(
    ((gamePresentationResult.data ?? []) as PresentationRow[]).map((row) => [
      row.game_id,
      row,
    ]),
  );

  const maxManualOrder = Math.max(
    -1,
    ...Array.from(presentationByGameId.values()).map((row) => row.sort_order),
  );

  const games = (gamesResult.data ?? []).map((game, index) => {
    const presentation = presentationByGameId.get(game.id);
    return {
      id: game.id,
      name: game.name,
      category: game.category,
      iconUrl: withGameArtwork(game).icon_url,
      sortOrder:
        presentation?.sort_order ??
        maxManualOrder + 1 + (game.sort_order ?? index),
      sourceSortOrder: game.sort_order,
      isFeatured: presentation?.is_featured ?? false,
      featuredOrder: presentation?.featured_order ?? null,
      availabilityStatus: game.availability_status,
    };
  });

  games.sort((a, b) => {
    const availabilityDelta =
      availabilityBucket(a.availabilityStatus) -
      availabilityBucket(b.availabilityStatus);
    if (availabilityDelta !== 0) return availabilityDelta;
    return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
  });

  const gameIds = games.map((game) => game.id);
  const gameIdSet = new Set(gameIds);
  const productRows = (productsResult.data ?? []).filter((product) =>
    gameIdSet.has(product.game_id),
  );

  const modes = new Map(
    (highlightsResult.data ?? []).map((row) => [row.gamepass_id, row.mode]),
  );
  const displayNameByProductId = new Map(
    (displayNamesResult.error ? [] : (displayNamesResult.data ?? [])).map(
      (row) => [row.gamepass_id, row.display_name],
    ),
  );

  // Resolve product artwork in memory from the already-fetched tables.
  const productArtwork = new Map<
    string,
    { url: string | null; source: ProductArtworkSource }
  >();
  for (const override of overridesResult.error ? [] : (overridesResult.data ?? [])) {
    if (override.source === "manual" && override.icon_url) {
      productArtwork.set(override.gamepass_id, {
        source: "manual",
        url: override.icon_url,
      });
    } else if (override.source === "placeholder") {
      productArtwork.set(override.gamepass_id, {
        source: "placeholder",
        url: null,
      });
    }
  }

  const robloxRows = robloxCacheResult.data ?? [];
  const rowsByUniverseAndName = new Map<string, typeof robloxRows>();
  for (const row of robloxRows) {
    if (row.icon_url && !productArtwork.has(row.gamepass_id)) {
      productArtwork.set(row.gamepass_id, {
        source: "roblox",
        url: row.icon_url,
      });
    }
    if (row.icon_url && row.matched_name && row.roblox_gamepass_id !== null) {
      const normalizedName = normalizeRobloxProductName(row.matched_name);
      if (normalizedName) {
        const key = `${row.roblox_universe_id}:${normalizedName}`;
        const existing = rowsByUniverseAndName.get(key) ?? [];
        existing.push(row);
        rowsByUniverseAndName.set(key, existing);
      }
    }
  }

  for (const product of productRows) {
    if (productArtwork.has(product.id)) continue;
    if (!identity.isVerified(product.game_id)) continue;
    const universeId = identity.getVerifiedUniverseId(product.game_id);
    if (!universeId) continue;
    const normalizedName = normalizeRobloxProductName(product.name);
    const candidates =
      rowsByUniverseAndName.get(`${universeId}:${normalizedName}`) ?? [];
    const distinctRobloxPassIds = new Set(
      candidates.map((candidate) => candidate.roblox_gamepass_id),
    );
    if (distinctRobloxPassIds.size !== 1) continue;
    const newestCandidate = [...candidates].sort((a, b) =>
      (b.last_verified_at ?? "").localeCompare(a.last_verified_at ?? ""),
    )[0];
    if (newestCandidate?.icon_url) {
      productArtwork.set(product.id, {
        source: "roblox",
        url: newestCandidate.icon_url,
      });
    }
  }

  const cardBackgroundUrls = new Map(
    (cardBackgroundsResult.error ? [] : (cardBackgroundsResult.data ?? [])).map(
      (row) => [row.gamepass_id, row.image_url],
    ),
  );

  const accentSettings = new Map<string, ProductCardAccentSettingsWithMeta>();
  for (const row of accentSettingsResult.error ? [] : (accentSettingsResult.data ?? [])) {
    accentSettings.set(row.game_id, {
      enabled: row.enabled,
      blurPx: row.blur_px,
      offsetXPercent: row.offset_x_percent,
      offsetYPx: row.offset_y_px,
      scalePercent: row.scale_percent,
      opacityPercent: row.opacity_percent,
      fadeStartPercent:
        row.fade_start_percent ??
        DEFAULT_PRODUCT_CARD_ACCENT_SETTINGS.fadeStartPercent,
      fadeWidthPercent:
        row.fade_width_percent ??
        DEFAULT_PRODUCT_CARD_ACCENT_SETTINGS.fadeWidthPercent,
      hasCustomSettings: true,
    });
  }

  const sectionsByGameId = new Map<string, CatalogProductLayoutSection[]>();
  for (const section of sectionsResult.error ? [] : (sectionsResult.data ?? [])) {
    if (!gameIdSet.has(section.game_id)) continue;
    const list = sectionsByGameId.get(section.game_id) ?? [];
    list.push({
      id: section.id,
      gameId: section.game_id,
      name: section.name,
      sortOrder: section.sort_order,
    });
    sectionsByGameId.set(section.game_id, list);
  }

  const productPresentationRows = productPresentationResult.error
    ? []
    : (productPresentationResult.data ?? []);
  const presentationByProductId = new Map(
    productPresentationRows.map((row) => [row.gamepass_id, row]),
  );

  const maxSortOrderByGameId = new Map<string, number>();
  for (const row of productPresentationRows) {
    maxSortOrderByGameId.set(
      row.game_id,
      Math.max(maxSortOrderByGameId.get(row.game_id) ?? -1, row.sort_order),
    );
  }

  const productsByGameId = new Map<string, CatalogProductLayoutProduct[]>();
  for (const [fallbackIndex, product] of productRows.entries()) {
    const presentation = presentationByProductId.get(product.id);
    const list = productsByGameId.get(product.game_id) ?? [];
    list.push({
      id: product.id,
      gameId: product.game_id,
      name: product.name,
      highlight: modes.get(product.id),
      displayName: displayNameByProductId.get(product.id) ?? null,
      robuxAmount: product.robux_amount,
      price: product.price,
      availabilityStatus: product.availability_status,
      sectionId: presentation?.section_id ?? null,
      sortOrder:
        presentation?.sort_order ??
        (maxSortOrderByGameId.get(product.game_id) ?? -1) + fallbackIndex + 1,
      artworkUrl: productArtwork.get(product.id)?.url ?? null,
      artworkSource: productArtwork.get(product.id)?.source ?? null,
      cardBackgroundUrl: cardBackgroundUrls.get(product.id) ?? null,
    });
    productsByGameId.set(product.game_id, list);
  }

  const productLayout: CatalogProductLayoutData = {
    games: gameIds.map((gameId) => {
      const sections = sectionsByGameId.get(gameId) ?? [];
      const products = productsByGameId.get(gameId) ?? [];
      return {
        gameId,
        sections: sections.sort((a, b) => a.sortOrder - b.sortOrder),
        products: products.sort(
          (a, b) =>
            a.sortOrder - b.sortOrder ||
            a.robuxAmount - b.robuxAmount ||
            a.name.localeCompare(b.name),
        ),
        hasCustomLayout:
          sections.length > 0 ||
          products.some((product) => presentationByProductId.has(product.id)),
        accentSettings:
          accentSettings.get(gameId) ?? getDefaultProductCardAccentSettings(),
      };
    }),
  };

  return {
    games,
    featuredGameLimit:
      settingsResult.data?.featured_game_limit ?? DEFAULT_FEATURED_GAME_LIMIT,
    productLayout,
  };
}
