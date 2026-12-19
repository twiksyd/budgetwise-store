import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { selectInChunks } from "@/lib/supabase/in-chunks";
import type {
  GameAvailabilityStatus,
  ProductAvailabilityStatus,
} from "@/types/store-operations";

// Reads for /admin/catalog. Every select names its columns explicitly and
// never includes your_cost, profit, robux_rate, competitor_price or other
// XOB-only financial data — these shapes are serialized to the browser.

export interface CatalogAdminGame {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  availabilityStatus: GameAvailabilityStatus;
  activeCount: number;
  archivedCount: number;
}

export type CatalogArtworkState = "manual" | "placeholder" | "roblox" | "fallback";

export interface CatalogAdminProduct {
  id: string;
  gameId: string;
  name: string;
  displayName: string | null;
  robuxAmount: number;
  price: number;
  availabilityStatus: ProductAvailabilityStatus;
  isActive: boolean;
  artwork: CatalogArtworkState;
}

const PAGE_SIZE = 1000;

// Same slug rule as the store_games view.
export function storefrontSlug(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function isArchivedProduct(product: {
  isActive: boolean;
  availabilityStatus: ProductAvailabilityStatus;
}) {
  return !product.isActive || product.availabilityStatus === "hidden";
}

async function fetchAllProductStates() {
  const supabase = createAdminClient();
  const rows: {
    game_id: string;
    is_active: boolean;
    availability_status: ProductAvailabilityStatus;
  }[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("gamepasses")
      .select("game_id, is_active, availability_status")
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  return rows;
}

export async function getCatalogGamesForAdmin(): Promise<CatalogAdminGame[]> {
  const supabase = createAdminClient();
  const [{ data: games, error }, products] = await Promise.all([
    supabase
      .from("games")
      .select("id, name, category, availability_status")
      .order("name", { ascending: true }),
    fetchAllProductStates(),
  ]);

  if (error) throw error;

  const counts = new Map<string, { active: number; archived: number }>();
  for (const product of products) {
    const entry = counts.get(product.game_id) ?? { active: 0, archived: 0 };
    if (
      isArchivedProduct({
        isActive: product.is_active,
        availabilityStatus: product.availability_status,
      })
    ) {
      entry.archived += 1;
    } else {
      entry.active += 1;
    }
    counts.set(product.game_id, entry);
  }

  return (games ?? []).map((game) => ({
    id: game.id,
    name: game.name,
    slug: storefrontSlug(game.name),
    category: game.category,
    availabilityStatus: game.availability_status,
    activeCount: counts.get(game.id)?.active ?? 0,
    archivedCount: counts.get(game.id)?.archived ?? 0,
  }));
}

export async function getGameCatalogForAdmin(gameId: string): Promise<{
  game: CatalogAdminGame;
  products: CatalogAdminProduct[];
} | null> {
  const supabase = createAdminClient();

  const [{ data: game, error: gameError }, { data: rows, error: productError }] =
    await Promise.all([
      supabase
        .from("games")
        .select("id, name, category, availability_status")
        .eq("id", gameId)
        .maybeSingle(),
      supabase
        .from("gamepasses")
        .select("id, game_id, name, robux_amount, your_price, is_active, availability_status")
        .eq("game_id", gameId)
        .order("robux_amount", { ascending: true })
        .order("name", { ascending: true }),
    ]);

  if (gameError) throw gameError;
  if (productError) throw productError;
  if (!game) return null;

  const products = rows ?? [];
  const ids = products.map((product) => product.id);

  const [displayNames, overrides, iconCache] = await Promise.all([
    selectInChunks(ids, (chunk) =>
      supabase
        .from("store_product_display_names")
        .select("gamepass_id, display_name")
        .in("gamepass_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("product_artwork_overrides")
        .select("gamepass_id, source")
        .in("gamepass_id", chunk),
    ),
    selectInChunks(ids, (chunk) =>
      supabase
        .from("roblox_gamepass_icon_cache")
        .select("gamepass_id, status")
        .in("gamepass_id", chunk),
    ),
  ]);

  if (displayNames.error) throw displayNames.error;
  // Artwork state is informational here; a failure must not block catalog
  // management (the artwork itself is managed on Product Assets).
  const displayNameById = new Map(
    displayNames.data.map((row) => [row.gamepass_id, row.display_name]),
  );
  const overrideById = new Map(
    (overrides.error ? [] : overrides.data).map((row) => [row.gamepass_id, row.source]),
  );
  const iconStatusById = new Map(
    (iconCache.error ? [] : iconCache.data).map((row) => [row.gamepass_id, row.status]),
  );

  const catalogProducts: CatalogAdminProduct[] = products.map((product) => {
    const override = overrideById.get(product.id);
    const artwork: CatalogArtworkState =
      override === "manual"
        ? "manual"
        : override === "placeholder"
          ? "placeholder"
          : iconStatusById.get(product.id) === "matched"
            ? "roblox"
            : "fallback";

    return {
      id: product.id,
      gameId: product.game_id,
      name: product.name,
      displayName: displayNameById.get(product.id) ?? null,
      robuxAmount: product.robux_amount,
      price: Number(product.your_price),
      availabilityStatus: product.availability_status,
      isActive: product.is_active,
      artwork,
    };
  });

  const archivedCount = catalogProducts.filter(isArchivedProduct).length;

  return {
    game: {
      id: game.id,
      name: game.name,
      slug: storefrontSlug(game.name),
      category: game.category,
      availabilityStatus: game.availability_status,
      activeCount: catalogProducts.length - archivedCount,
      archivedCount,
    },
    products: catalogProducts,
  };
}
