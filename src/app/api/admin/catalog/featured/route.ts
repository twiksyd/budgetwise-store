import { revalidatePath } from "next/cache";
import { getAdminUser } from "@/lib/auth/admin";
import { chatError, chatJson, isSameOriginRequest, readSmallJson, routeErrorResponse } from "@/lib/order-chat-http";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return chatError("Not allowed.", 403);
  try {
    const admin = await getAdminUser();
    if (!admin) return chatError("Sign in to Store Operations again to save your edits.", 401);

    const input = (await readSmallJson(request, 24 * 1024)) as {
      featuredGameIds?: unknown;
      featuredGameLimit?: unknown;
    } | null;
    const ids = input?.featuredGameIds;
    const limit = input?.featuredGameLimit;
    if (
      !Array.isArray(ids) || ids.length > 500 ||
      ids.some((id) => typeof id !== "string" || !UUID_RE.test(id)) ||
      new Set(ids.map((id) => id.toLowerCase())).size !== ids.length
    ) {
      return chatError("Select valid, distinct games to feature.", 400);
    }
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 12) {
      return chatError("Featured game count must be between 1 and 12.", 400);
    }

    const { error } = await createAdminClient().rpc("apply_featured_games", {
      p_featured_game_ids: ids,
      p_featured_game_limit: limit,
      p_admin_user_id: admin.id,
      p_admin_email: admin.email,
    });
    if (error) {
      console.error("Featured games database save failed", error.code, error.message);
      return chatError(error.code === "P0001" ? error.message : "Featured games could not be saved. Please try again.", error.code === "P0001" ? 400 : 500);
    }

    try {
      revalidatePath("/");
    } catch (error) {
      // The write has committed and /games reads it on the next request.
      console.error("Featured games homepage revalidation failed", error);
    }
    return chatJson({ success: true });
  } catch (error) {
    return routeErrorResponse(error, "Save featured games");
  }
}
