"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  catalogRpcErrorMessage,
  interpretCatalogRpcResult,
  parseArchiveGamepassInput,
  parseCreateGamepassInput,
  parseUpdateGamepassInput,
  type CatalogRpcOutcome,
} from "@/lib/catalog-admin-input.mjs";

// Every action re-runs requireAdmin() itself: a Server Action is an
// independently callable HTTP endpoint, so the (protected) layout guard is
// not authorization. Payloads are `unknown` and parsed with a strict key
// allowlist — cost, profit, robux_rate, owner and game ownership can never
// be supplied from the browser. The 0039 RPCs (service_role only) re-check
// the actor against admin_users, the game, the product's game, duplicates
// and concurrency inside one transaction, and audit the change.

export type CatalogActionResult =
  | CatalogRpcOutcome
  | { ok: false; code: "invalid" | "error"; error: string };

function revalidateCatalog(gameId: string) {
  // Same storefront paths as the existing catalog-layout actions; the
  // "/games" layout scope covers every /games/[slug] page. The Cloudflare
  // outer cache holds "/" and "/games" HTML for at most 30 seconds.
  revalidatePath("/");
  revalidatePath("/games", "layout");
  revalidatePath("/admin/catalog");
  revalidatePath(`/admin/catalog/${gameId}`);
}

export async function createGamepassAction(input: unknown): Promise<CatalogActionResult> {
  const admin = await requireAdmin();
  const parsed = parseCreateGamepassInput(input);
  if (!parsed.ok) return { ok: false, code: "invalid", error: parsed.error };
  const value = parsed.value;

  const { data, error } = await createAdminClient().rpc("store_admin_create_gamepass", {
    p_game_id: value.gameId,
    p_name: value.name,
    p_robux_amount: value.robuxAmount,
    p_price: value.price,
    p_display_name: value.displayName,
    p_admin_user_id: admin.id,
    p_admin_email: admin.email,
  });

  if (error) return { ok: false, code: "error", error: catalogRpcErrorMessage(error) };

  const outcome = interpretCatalogRpcResult(data);
  if (outcome.ok) revalidateCatalog(value.gameId);
  return outcome;
}

export async function updateGamepassAction(input: unknown): Promise<CatalogActionResult> {
  const admin = await requireAdmin();
  const parsed = parseUpdateGamepassInput(input);
  if (!parsed.ok) return { ok: false, code: "invalid", error: parsed.error };
  const value = parsed.value;

  const { data, error } = await createAdminClient().rpc("store_admin_update_gamepass", {
    p_game_id: value.gameId,
    p_gamepass_id: value.gamepassId,
    p_name: value.name,
    p_robux_amount: value.robuxAmount,
    p_price: value.price,
    p_display_name: value.displayName,
    p_expected: value.expected,
    p_admin_user_id: admin.id,
    p_admin_email: admin.email,
  });

  if (error) return { ok: false, code: "error", error: catalogRpcErrorMessage(error) };

  const outcome = interpretCatalogRpcResult(data);
  if (outcome.ok && outcome.changed) revalidateCatalog(value.gameId);
  return outcome;
}

export async function setGamepassArchivedAction(input: unknown): Promise<CatalogActionResult> {
  const admin = await requireAdmin();
  const parsed = parseArchiveGamepassInput(input);
  if (!parsed.ok) return { ok: false, code: "invalid", error: parsed.error };
  const value = parsed.value;

  const { data, error } = await createAdminClient().rpc("store_admin_set_gamepass_archived", {
    p_game_id: value.gameId,
    p_gamepass_id: value.gamepassId,
    p_archived: value.archived,
    p_admin_user_id: admin.id,
    p_admin_email: admin.email,
  });

  if (error) return { ok: false, code: "error", error: catalogRpcErrorMessage(error) };

  const outcome = interpretCatalogRpcResult(data);
  if (outcome.ok && outcome.changed) revalidateCatalog(value.gameId);
  return outcome;
}
