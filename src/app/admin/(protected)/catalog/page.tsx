import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/admin";
import { CatalogGamePicker } from "@/components/admin/catalog-game-picker";
import { getCatalogGamesForAdmin } from "@/lib/queries/admin-game-catalog";

export const metadata: Metadata = {
  title: "Catalog",
  robots: { index: false, follow: false },
};

export default async function CatalogGamesPage() {
  // Must run before any privileged read: the layout guard renders in
  // parallel with this page and cannot stop its data from streaming.
  await requireAdmin();
  const games = await getCatalogGamesForAdmin();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Catalog
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Choose a game to add, edit, remove or restore its gamepasses.
        </p>
      </div>

      <CatalogGamePicker games={games} />
    </div>
  );
}
