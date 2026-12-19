"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Archive, Pencil, Plus, RotateCcw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createGamepassAction,
  setGamepassArchivedAction,
  updateGamepassAction,
  type CatalogActionResult,
} from "@/app/admin/(protected)/catalog/actions";
import {
  CATALOG_LIMITS,
  catalogNameKey,
  parseCreateGamepassInput,
  type CatalogProduct,
  type CatalogProductSnapshot,
} from "@/lib/catalog-admin-input.mjs";
import type {
  CatalogAdminGame,
  CatalogAdminProduct,
  CatalogArtworkState,
} from "@/lib/queries/admin-game-catalog";
import { formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const ARTWORK_LABELS: Record<CatalogArtworkState, string> = {
  manual: "Custom art",
  roblox: "Roblox art",
  placeholder: "Placeholder art",
  fallback: "Game art",
};

const STATUS_LABELS = {
  available: "On sale",
  out_of_stock: "Out of stock",
  coming_soon: "Coming soon",
  hidden: "Archived",
} as const;

function isArchived(product: Pick<CatalogAdminProduct, "isActive" | "availabilityStatus">) {
  return !product.isActive || product.availabilityStatus === "hidden";
}

function storefrontName(product: Pick<CatalogAdminProduct, "name" | "displayName">) {
  return product.displayName ?? product.name;
}

function snapshotOf(product: CatalogAdminProduct | CatalogProduct): CatalogProductSnapshot {
  return {
    name: product.name,
    robuxAmount: product.robuxAmount,
    price: product.price,
    displayName: product.displayName,
    availabilityStatus: product.availabilityStatus,
    isActive: product.isActive,
  };
}

function mergeProduct(
  products: CatalogAdminProduct[],
  next: CatalogProduct,
): CatalogAdminProduct[] {
  const existing = products.find((product) => product.id === next.id);
  if (!existing) {
    return [...products, { ...next, artwork: "fallback" }];
  }
  return products.map((product) =>
    product.id === next.id ? { ...product, ...next } : product,
  );
}

type FormState =
  | { mode: "create" }
  | { mode: "edit"; productId: string }
  | null;

export function GameProductCatalog({
  game,
  initialProducts,
}: {
  game: CatalogAdminGame;
  initialProducts: CatalogAdminProduct[];
}) {
  const router = useRouter();
  const [products, setProducts] = useState(initialProducts);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<FormState>(null);
  const [archiveTarget, setArchiveTarget] = useState<CatalogAdminProduct | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // A server refresh (after any mutation, here or by another admin) is the
  // source of truth; local merges only bridge the gap until it lands.
  useEffect(() => setProducts(initialProducts), [initialProducts]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return products;
    return products.filter(
      (product) =>
        product.name.toLowerCase().includes(needle) ||
        (product.displayName?.toLowerCase().includes(needle) ?? false),
    );
  }, [products, query]);

  const active = filtered.filter((product) => !isArchived(product));
  const archived = filtered.filter(isArchived);
  const editing =
    form?.mode === "edit"
      ? (products.find((product) => product.id === form.productId) ?? null)
      : null;

  function applyResult(result: CatalogActionResult) {
    if ((result.ok || result.code === "stale") && result.product) {
      const next = result.product;
      setProducts((current) => mergeProduct(current, next));
    }
    router.refresh();
  }

  function setArchived(product: CatalogAdminProduct, archivedNext: boolean) {
    setPendingId(product.id);
    startTransition(async () => {
      try {
        const result = await setGamepassArchivedAction({
          gameId: game.id,
          gamepassId: product.id,
          archived: archivedNext,
        });
        applyResult(result);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        if (archivedNext) {
          toast.success(`Removed “${storefrontName(product)}”`, {
            description: "It’s under Archived. Customers can no longer buy it.",
            action: { label: "Undo", onClick: () => setArchived(product, false) },
          });
        } else {
          toast.success(`Restored “${storefrontName(product)}”`, {
            description: "It’s back on sale on the game page.",
          });
        }
      } catch {
        toast.error("Couldn’t reach the server. Check your connection and try again.");
      } finally {
        setPendingId(null);
      }
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {products.length > 8 ? (
          <label className="relative block flex-1">
            <span className="sr-only">Search gamepasses</span>
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${products.length} gamepasses`}
              className="h-11 pl-9 text-base sm:h-10 sm:text-sm"
              autoComplete="off"
            />
          </label>
        ) : (
          <div className="flex-1" />
        )}
        <Button
          type="button"
          onClick={() => setForm({ mode: "create" })}
          className="h-11 gap-1.5 px-4 sm:h-10"
        >
          <Plus className="size-4" />
          Add Gamepass
        </Button>
      </div>

      <section aria-labelledby="active-heading" className="flex flex-col gap-3">
        <h2 id="active-heading" className="font-heading text-base font-semibold">
          Active gamepasses
          <span className="text-muted-foreground ml-2 text-sm font-normal tabular-nums">
            {active.length}
          </span>
        </h2>
        {active.length === 0 ? (
          <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
            {query.trim()
              ? "No active gamepasses match your search."
              : "Nothing on sale in this game yet. Add the first gamepass."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {active.map((product) => (
              <ProductRow key={product.id} product={product}>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1 gap-1.5 sm:flex-none"
                  onClick={() => setForm({ mode: "edit", productId: product.id })}
                  disabled={pendingId === product.id}
                >
                  <Pencil />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive flex-1 gap-1.5 sm:flex-none"
                  onClick={() => setArchiveTarget(product)}
                  disabled={pendingId === product.id}
                >
                  <Archive />
                  Remove
                </Button>
              </ProductRow>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="archived-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="archived-heading" className="font-heading text-base font-semibold">
            Archived gamepasses
            <span className="text-muted-foreground ml-2 text-sm font-normal tabular-nums">
              {archived.length}
            </span>
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Hidden from customers. Order history is kept, and restoring brings back
            the same product.
          </p>
        </div>
        {archived.length === 0 ? (
          <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-6 text-center text-sm">
            {query.trim() ? "No archived gamepasses match your search." : "Nothing archived."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {archived.map((product) => (
              <ProductRow key={product.id} product={product} muted>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1 gap-1.5 sm:flex-none"
                  onClick={() => setForm({ mode: "edit", productId: product.id })}
                  disabled={pendingId === product.id}
                >
                  <Pencil />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1 gap-1.5 sm:flex-none"
                  onClick={() => setArchived(product, false)}
                  disabled={pendingId === product.id}
                >
                  <RotateCcw />
                  {pendingId === product.id ? "Restoring…" : "Restore"}
                </Button>
              </ProductRow>
            ))}
          </ul>
        )}
      </section>

      <p className="text-muted-foreground text-xs">
        Artwork is managed in{" "}
        <Link href="/admin/product-assets" prefetch={false} className="underline underline-offset-4">
          Product Assets
        </Link>
        ; sections and order in{" "}
        <Link href="/admin/catalog-layout" prefetch={false} className="underline underline-offset-4">
          Catalog Layout
        </Link>
        ; out-of-stock and coming-soon in{" "}
        <Link href="/admin/store-operations" prefetch={false} className="underline underline-offset-4">
          Operations
        </Link>
        .
      </p>

      <ProductFormDialog
        key={form ? (form.mode === "edit" ? form.productId : "create") : "closed"}
        open={form !== null}
        game={game}
        product={editing}
        products={products}
        onClose={() => setForm(null)}
        onResult={applyResult}
        onEditExisting={(productId) => setForm({ mode: "edit", productId })}
        onRestoreExisting={(productId) => {
          const target = products.find((product) => product.id === productId);
          setForm(null);
          if (target) setArchived(target, false);
        }}
      />

      <ArchiveDialog
        game={game}
        product={archiveTarget}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={(product) => {
          setArchiveTarget(null);
          setArchived(product, true);
        }}
      />
    </div>
  );
}

function ProductRow({
  product,
  muted = false,
  children,
}: {
  product: CatalogAdminProduct;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "border-border/70 flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center",
        muted && "bg-muted/30",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium break-words", muted && "text-muted-foreground")}>
          {storefrontName(product)}
        </p>
        {product.displayName && (
          <p className="text-muted-foreground mt-0.5 text-xs break-words">
            Gamepass name: {product.name}
          </p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
          <span className="font-medium tabular-nums">
            {product.robuxAmount.toLocaleString("en-PH")} Robux
          </span>
          <span className="text-muted-foreground" aria-hidden>
            ·
          </span>
          <span className="font-medium tabular-nums">{formatPrice(product.price)}</span>
          {isArchived(product) ? (
            <>
              <Badge variant="outline">Archived</Badge>
              {!product.isActive && <Badge variant="outline">Inactive in XOB</Badge>}
            </>
          ) : (
            <Badge variant={product.availabilityStatus === "available" ? "secondary" : "outline"}>
              {STATUS_LABELS[product.availabilityStatus]}
            </Badge>
          )}
          <Badge variant="ghost" className="text-muted-foreground px-0">
            {ARTWORK_LABELS[product.artwork]}
          </Badge>
        </div>
      </div>
      <div className="flex gap-2 sm:shrink-0">{children}</div>
    </li>
  );
}

function DialogShell({
  open,
  onOpenChange,
  title,
  description,
  children,
  keepOpenOnOutsideTap = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
  /** Forms: a stray tap outside must not throw away what was typed. */
  keepOpenOnOutsideTap?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          onInteractOutside={keepOpenOnOutsideTap ? (event) => event.preventDefault() : undefined}
          className="bg-background fixed top-3 left-1/2 z-50 max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 overflow-y-auto overscroll-contain rounded-2xl p-5 shadow-2xl sm:top-1/2 sm:-translate-y-1/2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-heading text-lg font-semibold break-words">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-muted-foreground mt-1 text-sm">
                {description}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="hover:bg-muted -mt-1 -mr-1 shrink-0 rounded-lg p-2"
              aria-label="Close"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ProductFormDialog({
  open,
  game,
  product,
  products,
  onClose,
  onResult,
  onEditExisting,
  onRestoreExisting,
}: {
  open: boolean;
  game: CatalogAdminGame;
  product: CatalogAdminProduct | null;
  products: CatalogAdminProduct[];
  onClose: () => void;
  onResult: (result: CatalogActionResult) => void;
  onEditExisting: (productId: string) => void;
  onRestoreExisting: (productId: string) => void;
}) {
  const isEdit = product !== null;
  const [expected, setExpected] = useState(() => (product ? snapshotOf(product) : null));
  const [name, setName] = useState(product?.name ?? "");
  const [robux, setRobux] = useState(product ? String(product.robuxAmount) : "");
  const [price, setPrice] = useState(product ? String(product.price) : "");
  const [displayName, setDisplayName] = useState(product?.displayName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ id: string; name: string; archived: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  // Live duplicate hint against what's already loaded; the database makes
  // the final decision inside the transaction.
  const duplicate = useMemo(() => {
    const keys = [catalogNameKey(name), catalogNameKey(displayName)].filter(Boolean);
    if (keys.length === 0) return null;
    return (
      products.find(
        (candidate) =>
          candidate.id !== product?.id &&
          (keys.includes(catalogNameKey(candidate.name)) ||
            (candidate.displayName !== null && keys.includes(catalogNameKey(candidate.displayName)))),
      ) ?? null
    );
  }, [name, displayName, products, product?.id]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setConflict(null);

    const draft = {
      gameId: game.id,
      name,
      robuxAmount: robux,
      price,
      displayName: displayName.trim() ? displayName : null,
    };
    const check = parseCreateGamepassInput(draft);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    startTransition(async () => {
      try {
        const result =
          isEdit && product && expected
            ? await updateGamepassAction({ ...check.value, gamepassId: product.id, expected })
            : await createGamepassAction(check.value);

        onResult(result);

        if (result.ok) {
          const label = check.value.displayName ?? check.value.name;
          if (!isEdit) {
            toast.success(`Added “${label}” to ${game.name}`, {
              description: "It’s on sale now on the game page.",
            });
          } else {
            toast.success(result.changed ? `Saved “${label}”` : "No changes to save");
          }
          onClose();
          return;
        }

        setError(result.error);
        if (result.code === "conflict") setConflict(result.conflict);
        if (result.code === "stale" && result.product) {
          const latest = result.product;
          setExpected(snapshotOf(latest));
          setName(latest.name);
          setRobux(String(latest.robuxAmount));
          setPrice(String(latest.price));
          setDisplayName(latest.displayName ?? "");
        }
      } catch {
        setError("Couldn’t reach the server. Check your connection and try again.");
      }
    });
  }

  const title = isEdit ? `Edit ${storefrontName(product)}` : "Add gamepass";
  const description = isEdit
    ? `Changes apply to this same product in ${game.name}. Order history is not changed.`
    : `Adds a new gamepass to ${game.name}. It goes on sale as soon as you save.`;

  return (
    <DialogShell
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
      title={title}
      description={description}
      keepOpenOnOutsideTap
    >
      <form onSubmit={submit} className="mt-5 flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gamepass-name">Gamepass name</Label>
          <Input
            id="gamepass-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={CATALOG_LIMITS.nameMax}
            autoComplete="off"
            required
            className="h-11 text-base sm:h-9 sm:text-sm"
          />
          {duplicate && !conflict && (
            <p className="text-amber-700 text-xs dark:text-amber-400" role="status">
              “{storefrontName(duplicate)}” already exists in this game
              {isArchived(duplicate) ? " (archived)" : ""}. Saving will be refused —{" "}
              {isArchived(duplicate) ? "restore" : "edit"} that one instead.
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gamepass-robux">Robux amount</Label>
            <Input
              id="gamepass-robux"
              value={robux}
              onChange={(event) => setRobux(event.target.value)}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              placeholder="e.g. 149"
              required
              className="h-11 text-base tabular-nums sm:h-9 sm:text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gamepass-price">Selling price</Label>
            <div className="relative">
              <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm">
                ₱
              </span>
              <Input
                id="gamepass-price"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="e.g. 59"
                required
                className="h-11 pl-7 text-base tabular-nums sm:h-9 sm:text-sm"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gamepass-display-name">
            Storefront display name{" "}
            <span className="text-muted-foreground font-normal">(optional)</span>
          </Label>
          <Input
            id="gamepass-display-name"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={CATALOG_LIMITS.displayNameMax}
            autoComplete="off"
            className="h-11 text-base sm:h-9 sm:text-sm"
          />
          <p className="text-muted-foreground text-xs">
            Leave blank to show the gamepass name to customers.
          </p>
        </div>

        {!isEdit && (
          <p className="text-muted-foreground bg-muted/50 rounded-lg px-3 py-2 text-xs">
            New gamepasses appear at the end of the game page. Artwork can be added
            later in Product Assets.
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="border-destructive/30 bg-destructive/5 text-destructive flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm"
          >
            <p>{error}</p>
            {conflict && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() =>
                  conflict.archived
                    ? onRestoreExisting(conflict.id)
                    : onEditExisting(conflict.id)
                }
              >
                {conflict.archived ? "Restore" : "Edit"} “{conflict.name}”
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={pending}
            className="h-11 sm:h-9"
          >
            Cancel
          </Button>
          <Button type="submit" disabled={pending} className="h-11 px-4 sm:h-9">
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add gamepass"}
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}

function ArchiveDialog({
  game,
  product,
  onCancel,
  onConfirm,
}: {
  game: CatalogAdminGame;
  product: CatalogAdminProduct | null;
  onCancel: () => void;
  onConfirm: (product: CatalogAdminProduct) => void;
}) {
  const label = product ? storefrontName(product) : "";

  return (
    <DialogShell
      open={product !== null}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={`Remove ${label} from ${game.name}?`}
      description="Customers will no longer be able to purchase this item. Existing order history will remain unchanged."
    >
      <p className="text-muted-foreground mt-3 text-sm">
        It moves to Archived, where you can restore the same product at any time.
      </p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onCancel} className="h-11 sm:h-9">
          Keep on sale
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={() => product && onConfirm(product)}
          className="h-11 px-4 sm:h-9"
        >
          Remove gamepass
        </Button>
      </div>
    </DialogShell>
  );
}
