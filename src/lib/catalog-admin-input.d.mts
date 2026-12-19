import type { ProductAvailabilityStatus } from "../types/store-operations";

export const CATALOG_LIMITS: Readonly<{
  nameMax: number;
  displayNameMax: number;
  robuxMin: number;
  robuxMax: number;
  priceMax: number;
}>;

export interface CatalogProductSnapshot {
  name: string;
  robuxAmount: number;
  price: number;
  displayName: string | null;
  availabilityStatus: ProductAvailabilityStatus;
  isActive: boolean;
}

export interface CatalogProduct extends CatalogProductSnapshot {
  id: string;
  gameId: string;
}

export interface CreateGamepassInput {
  gameId: string;
  name: string;
  robuxAmount: number;
  price: number;
  displayName: string | null;
}

export interface UpdateGamepassInput extends CreateGamepassInput {
  gamepassId: string;
  expected: CatalogProductSnapshot;
}

export interface ArchiveGamepassInput {
  gameId: string;
  gamepassId: string;
  archived: boolean;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function cleanCatalogName(value: unknown): string;
export function catalogNameKey(value: unknown): string;
export function parseCreateGamepassInput(input: unknown): Parsed<CreateGamepassInput>;
export function parseUpdateGamepassInput(input: unknown): Parsed<UpdateGamepassInput>;
export function parseArchiveGamepassInput(input: unknown): Parsed<ArchiveGamepassInput>;
export function toCatalogProduct(raw: unknown): CatalogProduct | null;

export type CatalogRpcOutcome =
  | { ok: true; changed: boolean; product: CatalogProduct | null }
  | {
      ok: false;
      code: "conflict";
      error: string;
      conflict: { id: string; name: string; archived: boolean } | null;
    }
  | { ok: false; code: "stale"; error: string; product: CatalogProduct | null }
  | { ok: false; code: "unknown"; error: string };

export function interpretCatalogRpcResult(data: unknown): CatalogRpcOutcome;
export function catalogRpcErrorMessage(error: unknown): string;
