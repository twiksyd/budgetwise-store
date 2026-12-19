// Input/result handling for admin catalog management (/admin/catalog).
//
// Server Actions are public HTTP endpoints, so every payload is treated as
// untrusted: only the exact keys listed here are accepted (anything else —
// cost, profit, robux_rate, user_id, a different game_id, status — is
// rejected, never silently dropped), and values are normalized the same way
// the 0039 RPCs normalize them. The database re-validates everything.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_RE = /[\x00-\x1f\x7f]/;
const PRICE_TEXT_RE = /^\d{1,7}(\.\d{1,2})?$/;
const INTEGER_TEXT_RE = /^\d{1,7}$/;

export const CATALOG_LIMITS = Object.freeze({
  nameMax: 120,
  displayNameMax: 80,
  robuxMin: 1,
  robuxMax: 1_000_000,
  priceMax: 1_000_000,
});

const PRODUCT_STATUSES = new Set(["available", "out_of_stock", "coming_soon", "hidden"]);

const CREATE_KEYS = new Set(["gameId", "name", "robuxAmount", "price", "displayName"]);
const UPDATE_KEYS = new Set(["gameId", "gamepassId", "name", "robuxAmount", "price", "displayName", "expected"]);
const EXPECTED_KEYS = new Set(["name", "robuxAmount", "price", "displayName", "availabilityStatus", "isActive"]);
const ARCHIVE_KEYS = new Set(["gameId", "gamepassId", "archived"]);

/** Trim and collapse internal whitespace (matches store_catalog_clean_name). */
export function cleanCatalogName(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

/** Duplicate-detection key (matches store_catalog_name_key). */
export function catalogNameKey(value) {
  return cleanCatalogName(value).toLowerCase();
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unexpectedKey(input, allowed) {
  return Object.keys(input).find((key) => !allowed.has(key)) ?? null;
}

function parseUuid(value, label) {
  if (typeof value !== "string" || !UUID_RE.test(value)) return { error: `Invalid ${label}.` };
  return { value: value.toLowerCase() };
}

function parseName(value) {
  if (typeof value !== "string") return { error: "Product name is required." };
  const name = cleanCatalogName(value);
  if (!name) return { error: "Product name is required." };
  if (name.length > CATALOG_LIMITS.nameMax) {
    return { error: `Product name must be ${CATALOG_LIMITS.nameMax} characters or less.` };
  }
  if (CONTROL_RE.test(name)) return { error: "Product name contains invalid characters." };
  return { value: name };
}

function parseDisplayName(value) {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== "string") return { error: "Invalid display name." };
  const displayName = cleanCatalogName(value);
  if (!displayName) return { value: null };
  if (displayName.length > CATALOG_LIMITS.displayNameMax) {
    return { error: `Display name must be ${CATALOG_LIMITS.displayNameMax} characters or less.` };
  }
  if (CONTROL_RE.test(displayName)) return { error: "Display name contains invalid characters." };
  return { value: displayName };
}

function parseRobux(value) {
  let amount = value;
  if (typeof value === "string") {
    const text = value.trim().replace(/,/g, "");
    if (!INTEGER_TEXT_RE.test(text)) return { error: "Robux amount must be a whole number." };
    amount = Number(text);
  }
  if (typeof amount !== "number" || !Number.isInteger(amount)) {
    return { error: "Robux amount must be a whole number." };
  }
  if (amount < CATALOG_LIMITS.robuxMin || amount > CATALOG_LIMITS.robuxMax) {
    return { error: "Robux amount must be at least 1." };
  }
  return { value: amount };
}

function parsePrice(value) {
  let price = value;
  if (typeof value === "string") {
    const text = value.trim().replace(/,/g, "").replace(/^₱/, "");
    if (!PRICE_TEXT_RE.test(text)) return { error: "Selling price must be a number with at most 2 decimals." };
    price = Number(text);
  }
  if (typeof price !== "number" || !Number.isFinite(price)) {
    return { error: "Selling price must be a number." };
  }
  if (price <= 0) return { error: "Selling price must be greater than 0." };
  if (price > CATALOG_LIMITS.priceMax) return { error: "Selling price is too large." };
  if (Math.round(price * 100) / 100 !== price) {
    return { error: "Selling price can have at most 2 decimal places." };
  }
  return { value: price };
}

function parseExpected(value) {
  if (!isPlainObject(value)) return { error: "This form is out of date. Refresh and try again." };
  const extra = unexpectedKey(value, EXPECTED_KEYS);
  if (extra) return { error: `Unexpected field: ${extra}` };
  if (typeof value.name !== "string") return { error: "This form is out of date. Refresh and try again." };
  if (!Number.isInteger(value.robuxAmount)) return { error: "This form is out of date. Refresh and try again." };
  if (typeof value.price !== "number" || !Number.isFinite(value.price)) {
    return { error: "This form is out of date. Refresh and try again." };
  }
  if (value.displayName !== null && typeof value.displayName !== "string") {
    return { error: "This form is out of date. Refresh and try again." };
  }
  if (!PRODUCT_STATUSES.has(value.availabilityStatus) || typeof value.isActive !== "boolean") {
    return { error: "This form is out of date. Refresh and try again." };
  }
  return {
    value: {
      name: value.name,
      robuxAmount: value.robuxAmount,
      price: value.price,
      displayName: value.displayName,
      availabilityStatus: value.availabilityStatus,
      isActive: value.isActive,
    },
  };
}

function collect(fields) {
  const out = {};
  for (const [key, result] of Object.entries(fields)) {
    if (result.error) return { ok: false, error: result.error };
    out[key] = result.value;
  }
  return { ok: true, value: out };
}

export function parseCreateGamepassInput(input) {
  if (!isPlainObject(input)) return { ok: false, error: "Invalid request." };
  const extra = unexpectedKey(input, CREATE_KEYS);
  if (extra) return { ok: false, error: `Unexpected field: ${extra}` };
  return collect({
    gameId: parseUuid(input.gameId, "game"),
    name: parseName(input.name),
    robuxAmount: parseRobux(input.robuxAmount),
    price: parsePrice(input.price),
    displayName: parseDisplayName(input.displayName),
  });
}

export function parseUpdateGamepassInput(input) {
  if (!isPlainObject(input)) return { ok: false, error: "Invalid request." };
  const extra = unexpectedKey(input, UPDATE_KEYS);
  if (extra) return { ok: false, error: `Unexpected field: ${extra}` };
  return collect({
    gameId: parseUuid(input.gameId, "game"),
    gamepassId: parseUuid(input.gamepassId, "product"),
    name: parseName(input.name),
    robuxAmount: parseRobux(input.robuxAmount),
    price: parsePrice(input.price),
    displayName: parseDisplayName(input.displayName),
    expected: parseExpected(input.expected),
  });
}

export function parseArchiveGamepassInput(input) {
  if (!isPlainObject(input)) return { ok: false, error: "Invalid request." };
  const extra = unexpectedKey(input, ARCHIVE_KEYS);
  if (extra) return { ok: false, error: `Unexpected field: ${extra}` };
  if (typeof input.archived !== "boolean") return { ok: false, error: "Invalid request." };
  const ids = collect({
    gameId: parseUuid(input.gameId, "game"),
    gamepassId: parseUuid(input.gamepassId, "product"),
  });
  if (!ids.ok) return ids;
  return { ok: true, value: { ...ids.value, archived: input.archived } };
}

/** Storefront-safe product shape returned by the 0039 RPCs. */
export function toCatalogProduct(raw) {
  if (!isPlainObject(raw) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    gameId: String(raw.gameId ?? ""),
    name: String(raw.name ?? ""),
    displayName: typeof raw.displayName === "string" ? raw.displayName : null,
    robuxAmount: Number(raw.robuxAmount),
    price: Number(raw.price),
    availabilityStatus: PRODUCT_STATUSES.has(raw.availabilityStatus) ? raw.availabilityStatus : "hidden",
    isActive: raw.isActive === true,
  };
}

const CONFLICT_HINT = (conflict) =>
  conflict?.archived
    ? `"${conflict.name}" already exists in this game as an archived product. Restore it instead of adding a duplicate.`
    : `"${conflict?.name ?? "A product"}" already exists in this game. Edit that product instead of adding a duplicate.`;

/** Turns an RPC jsonb result into a UI-ready outcome. */
export function interpretCatalogRpcResult(data) {
  if (!isPlainObject(data) || typeof data.status !== "string") {
    return { ok: false, code: "unknown", error: "Unexpected response from the catalog. Refresh and check the product." };
  }
  switch (data.status) {
    case "ok":
      return { ok: true, changed: data.changed !== false, product: toCatalogProduct(data.product) };
    case "conflict":
      return {
        ok: false,
        code: "conflict",
        error: CONFLICT_HINT(data.conflict),
        conflict: isPlainObject(data.conflict)
          ? { id: String(data.conflict.id), name: String(data.conflict.name), archived: data.conflict.archived === true }
          : null,
      };
    case "stale":
      return {
        ok: false,
        code: "stale",
        error: "Another admin changed this product while you were editing. Review the latest values and try again.",
        product: toCatalogProduct(data.product),
      };
    default:
      return { ok: false, code: "unknown", error: "Unexpected response from the catalog. Refresh and check the product." };
  }
}

/** Maps a raised Postgres/PostgREST error to a message safe to show admins. */
export function catalogRpcErrorMessage(error) {
  const code = error?.code;
  const message = String(error?.message ?? "");
  if (code === "PGRST202" || code === "42883" || /could not find the function/i.test(message)) {
    return "Catalog management isn't enabled yet: database migration 0039 hasn't been applied.";
  }
  // 0039 raises only fixed, human-readable validation messages with 22023.
  if (code === "22023") return message ? `${message}.` : "Invalid product details.";
  if (code === "P0002") return "This game or product no longer exists. Refresh the page.";
  if (code === "42501") {
    return /does not belong/.test(message)
      ? "This product doesn't belong to the selected game."
      : "You're not allowed to change the catalog.";
  }
  return "Couldn't save the change. Please try again.";
}
