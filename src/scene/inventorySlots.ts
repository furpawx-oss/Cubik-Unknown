/**
 * Gerenciamento puro de slots genéricos do inventário radial.
 * Um slot nunca "lembra" o nome de um item removido — slots vazios são estritamente `null` ("Vazio").
 */

import type { WeaponKind } from './weaponsModels';

export const INVENTORY_SLOT_COUNT = 8;

export const INITIAL_BACKPACK_ITEMS: WeaponKind[] = [
  'mina',
  'turret',
  'pulso',
  'sonar',
  'bandagem',
  'tala',
  'cirurgico',
];

export type ItemMetaCategory = 'arma' | 'tatico' | 'pesado' | 'medico';

export const ITEM_DISPLAY_META: Record<
  WeaponKind,
  { name: string; category: ItemMetaCategory }
> = {
  faca: { name: 'Faca', category: 'arma' },
  mina: { name: 'Mina', category: 'tatico' },
  pulso: { name: 'Pulso', category: 'tatico' },
  turret: { name: 'Torreta', category: 'pesado' },
  sonar: { name: 'Sonar', category: 'pesado' },
  bandagem: { name: 'Bandagem', category: 'medico' },
  tala: { name: 'Tala', category: 'medico' },
  cirurgico: { name: 'Cirúrgico', category: 'medico' },
};

export type InventorySlotArray = (WeaponKind | null)[];

export function createInitialInventorySlots(
  items: readonly (WeaponKind | null)[] = INITIAL_BACKPACK_ITEMS,
  slotCount = INVENTORY_SLOT_COUNT,
): InventorySlotArray {
  const slots: InventorySlotArray = new Array(slotCount).fill(null);
  for (let i = 0; i < Math.min(slotCount, items.length); i++) {
    slots[i] = items[i] ?? null;
  }
  return slots;
}

export function cloneSlots(slots: readonly (WeaponKind | null)[]): InventorySlotArray {
  return slots.map((item) => item ?? null);
}

export function findFirstEmptySlot(slots: readonly (WeaponKind | null)[]): number {
  return slots.findIndex((item) => item === null);
}

export function findFirstSlotOfKind(
  slots: readonly (WeaponKind | null)[],
  kind: WeaponKind,
): number {
  return slots.findIndex((item) => item === kind);
}

export function countKindInSlots(
  slots: readonly (WeaponKind | null)[],
  kind: WeaponKind,
): number {
  let count = 0;
  for (const item of slots) {
    if (item === kind) count += 1;
  }
  return count;
}

export function addItemToGenericSlots(
  slots: readonly (WeaponKind | null)[],
  kind: WeaponKind,
  preferredIndex?: number,
): { slots: InventorySlotArray; placedIndex: number } {
  const next = cloneSlots(slots);
  if (
    preferredIndex !== undefined &&
    preferredIndex >= 0 &&
    preferredIndex < next.length &&
    next[preferredIndex] === null
  ) {
    next[preferredIndex] = kind;
    return { slots: next, placedIndex: preferredIndex };
  }
  const freeIndex = findFirstEmptySlot(next);
  if (freeIndex === -1) {
    return { slots: next, placedIndex: -1 };
  }
  next[freeIndex] = kind;
  return { slots: next, placedIndex: freeIndex };
}

export function removeItemAtGenericSlot(
  slots: readonly (WeaponKind | null)[],
  index: number,
): { slots: InventorySlotArray; removed: WeaponKind | null } {
  const next = cloneSlots(slots);
  if (index < 0 || index >= next.length) {
    return { slots: next, removed: null };
  }
  const removed = next[index];
  next[index] = null;
  return { slots: next, removed };
}

export function removeOneKindFromGenericSlots(
  slots: readonly (WeaponKind | null)[],
  kind: WeaponKind,
  preferredIndex?: number,
): { slots: InventorySlotArray; removedIndex: number } {
  const next = cloneSlots(slots);
  if (
    preferredIndex !== undefined &&
    preferredIndex >= 0 &&
    preferredIndex < next.length &&
    next[preferredIndex] === kind
  ) {
    next[preferredIndex] = null;
    return { slots: next, removedIndex: preferredIndex };
  }
  const idx = findFirstSlotOfKind(next, kind);
  if (idx === -1) {
    return { slots: next, removedIndex: -1 };
  }
  next[idx] = null;
  return { slots: next, removedIndex: idx };
}

export function moveOrSwapGenericSlots(
  slots: readonly (WeaponKind | null)[],
  fromIndex: number,
  toIndex: number,
): InventorySlotArray {
  const next = cloneSlots(slots);
  if (
    fromIndex < 0 ||
    fromIndex >= next.length ||
    toIndex < 0 ||
    toIndex >= next.length ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const tmp = next[fromIndex];
  next[fromIndex] = next[toIndex];
  next[toIndex] = tmp;
  return next;
}
