import type { StoreGamepass } from "@/types/database";

function isNew(pass: StoreGamepass) {
  return pass.highlight === "new" && pass.availability_status === "available";
}

export function newPassesFirst(a: StoreGamepass, b: StoreGamepass) {
  return Number(isNew(b)) - Number(isNew(a));
}

export function prioritizeSections<T extends { items: StoreGamepass[] }>(sections: T[]) {
  return [...sections].sort((a, b) => Number(b.items.some(isNew)) - Number(a.items.some(isNew)));
}
