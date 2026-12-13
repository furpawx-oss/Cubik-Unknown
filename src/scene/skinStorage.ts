import { extractHeadFaceDataUrl, normalizeMinecraftSkinImage } from './steveSkin';

const STORAGE_SAVED_SKINS_V2 = 'cubik_saved_skins_v2';
const STORAGE_LEGACY_V1 = 'cubik_saved_skins_v1';
const STORAGE_ACTIVE_SKIN_PREFIX = 'cubik_active_skin_v2_';
const MAX_SAVED_SKINS = 30;
const MAX_STORED_DATA_URL_BYTES = 180_000;

export interface SavedSkinEntry {
  id: string;
  ownerKey: string;
  name: string;
  skinDataUrl: string;
  headIconUrl: string;
  isSlimArms: boolean;
  createdAt: number;
  updatedAt: number;
}

export function normalizeSkinOwnerKey(playerName: string): string {
  const cleaned = playerName.trim().toLowerCase().replace(/\s+/g, ' ');
  return cleaned || 'player';
}

function isValidPngDataUrl(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length <= MAX_STORED_DATA_URL_BYTES &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(val)
  );
}

function downscaleNearest(canvas: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, 0, 0, size, size);
  }
  return out;
}

export function canvasToPersistableSkinUrl(canvas: HTMLCanvasElement): string | null {
  try {
    let source = canvas;
    if (source.width > 128 || source.height > 128) {
      source = downscaleNearest(source, 128);
    }
    let url = source.toDataURL('image/png');
    if (url.length > MAX_STORED_DATA_URL_BYTES) {
      source = downscaleNearest(canvas, 64);
      url = source.toDataURL('image/png');
    }
    return isValidPngDataUrl(url) ? url : null;
  } catch {
    return null;
  }
}

function migrateLegacyV1IfNeeded(): SavedSkinEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_LEGACY_V1);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const migrated: SavedSkinEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const ownerKey = typeof obj.key === 'string' ? normalizeSkinOwnerKey(obj.key) : '';
      if (!ownerKey || !isValidPngDataUrl(obj.skinDataUrl)) continue;
      const name =
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim().slice(0, 24)
          : 'Player';
      const headIconUrl = isValidPngDataUrl(obj.headIconUrl) ? obj.headIconUrl : '';
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
          ? obj.updatedAt
          : Date.now();
      const id = `skin_${updatedAt}_${Math.random().toString(36).slice(2, 6)}`;
      migrated.push({
        id,
        ownerKey,
        name,
        skinDataUrl: obj.skinDataUrl,
        headIconUrl,
        isSlimArms: Boolean(obj.isSlimArms),
        createdAt: updatedAt,
        updatedAt,
      });
      try {
        localStorage.setItem(`${STORAGE_ACTIVE_SKIN_PREFIX}${ownerKey}`, id);
      } catch {
        // ignore
      }
    }
    return migrated;
  } catch {
    return [];
  }
}

export function loadAllSavedSkins(): SavedSkinEntry[] {
  try {
    let raw = localStorage.getItem(STORAGE_SAVED_SKINS_V2);
    if (!raw) {
      const migrated = migrateLegacyV1IfNeeded();
      if (migrated.length > 0) {
        writeSavedSkins(migrated);
        return migrated;
      }
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: SavedSkinEntry[] = [];
    const seenIds = new Set<string>();

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const ownerKey =
        typeof obj.ownerKey === 'string'
          ? normalizeSkinOwnerKey(obj.ownerKey)
          : typeof obj.key === 'string'
            ? normalizeSkinOwnerKey(obj.key)
            : '';
      if (!ownerKey || !isValidPngDataUrl(obj.skinDataUrl)) continue;

      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `skin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const name =
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim().slice(0, 24)
          : 'Player';
      const headIconUrl = isValidPngDataUrl(obj.headIconUrl) ? obj.headIconUrl : '';
      const createdAt =
        typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
          ? obj.createdAt
          : Date.now();
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
          ? obj.updatedAt
          : createdAt;

      entries.push({
        id,
        ownerKey,
        name,
        skinDataUrl: obj.skinDataUrl,
        headIconUrl,
        isSlimArms: Boolean(obj.isSlimArms),
        createdAt,
        updatedAt,
      });
    }

    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    return entries.slice(0, MAX_SAVED_SKINS);
  } catch {
    return [];
  }
}

function writeSavedSkins(entries: SavedSkinEntry[]): SavedSkinEntry[] {
  const sorted = [...entries]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SAVED_SKINS);

  for (let limit = sorted.length; limit >= 0; limit--) {
    const slice = sorted.slice(0, limit);
    try {
      localStorage.setItem(STORAGE_SAVED_SKINS_V2, JSON.stringify(slice));
      return slice;
    } catch {
      // Retry with fewer entries if localStorage quota is tight
    }
  }
  return sorted;
}

export function getSavedSkinsForPlayer(playerName: string): SavedSkinEntry[] {
  const ownerKey = normalizeSkinOwnerKey(playerName);
  const all = loadAllSavedSkins();
  return all.filter((entry) => entry.ownerKey === ownerKey);
}

export function getActiveSkinIdForPlayer(playerName: string): string | null {
  const ownerKey = normalizeSkinOwnerKey(playerName);
  try {
    return localStorage.getItem(`${STORAGE_ACTIVE_SKIN_PREFIX}${ownerKey}`);
  } catch {
    return null;
  }
}

export function setActiveSkinIdForPlayer(playerName: string, skinId: string | null): void {
  const ownerKey = normalizeSkinOwnerKey(playerName);
  try {
    if (skinId) {
      localStorage.setItem(`${STORAGE_ACTIVE_SKIN_PREFIX}${ownerKey}`, skinId);
    } else {
      localStorage.removeItem(`${STORAGE_ACTIVE_SKIN_PREFIX}${ownerKey}`);
    }
  } catch {
    // ignore
  }
}

export function getActiveSkinForPlayer(playerName: string): SavedSkinEntry | null {
  const playerSkins = getSavedSkinsForPlayer(playerName);
  if (playerSkins.length === 0) return null;
  const activeId = getActiveSkinIdForPlayer(playerName);
  if (activeId) {
    const match = playerSkins.find((s) => s.id === activeId);
    if (match) return match;
  }
  return playerSkins[0];
}

/**
 * Adds a newly uploaded skin right next to the current one in the player's saved skins list.
 * If the exact same skin is uploaded again, updates its timestamp and activates it.
 */
export function addSavedSkinForPlayer(
  playerName: string,
  canvas: HTMLCanvasElement,
  isSlimArms: boolean,
): { allSkins: SavedSkinEntry[]; playerSkins: SavedSkinEntry[]; activeEntry: SavedSkinEntry } {
  const skinDataUrl = canvasToPersistableSkinUrl(canvas);
  if (!skinDataUrl) {
    const all = loadAllSavedSkins();
    const playerSkins = getSavedSkinsForPlayer(playerName);
    const active = getActiveSkinForPlayer(playerName) ?? playerSkins[0];
    return { allSkins: all, playerSkins, activeEntry: active };
  }

  const displayName = playerName.trim().slice(0, 24) || 'Player';
  const ownerKey = normalizeSkinOwnerKey(displayName);
  const headIconUrl = extractHeadFaceDataUrl(canvas);
  const now = Date.now();

  const all = loadAllSavedSkins();

  // Check if identical skin already exists for this player
  const existingIndex = all.findIndex(
    (e) => e.ownerKey === ownerKey && e.skinDataUrl === skinDataUrl,
  );

  let activeEntry: SavedSkinEntry;
  let nextList: SavedSkinEntry[];

  if (existingIndex >= 0) {
    const existing = all[existingIndex];
    activeEntry = {
      ...existing,
      name: displayName,
      isSlimArms,
      headIconUrl: headIconUrl || existing.headIconUrl,
      updatedAt: now,
    };
    nextList = [activeEntry, ...all.filter((_, idx) => idx !== existingIndex)];
  } else {
    activeEntry = {
      id: `skin_${now}_${Math.random().toString(36).slice(2, 6)}`,
      ownerKey,
      name: displayName,
      skinDataUrl,
      headIconUrl,
      isSlimArms,
      createdAt: now,
      updatedAt: now,
    };
    nextList = [activeEntry, ...all];
  }

  const savedAll = writeSavedSkins(nextList);
  setActiveSkinIdForPlayer(playerName, activeEntry.id);
  const playerSkins = savedAll.filter((e) => e.ownerKey === ownerKey);

  return { allSkins: savedAll, playerSkins, activeEntry };
}

/**
 * Removes a specific skin entry by its unique ID.
 */
export function deleteSavedSkinById(
  skinId: string,
  playerName: string,
): { allSkins: SavedSkinEntry[]; playerSkins: SavedSkinEntry[]; nextActive: SavedSkinEntry | null } {
  const ownerKey = normalizeSkinOwnerKey(playerName);
  const all = loadAllSavedSkins();
  const nextList = all.filter((e) => e.id !== skinId);
  const savedAll = writeSavedSkins(nextList);
  const playerSkins = savedAll.filter((e) => e.ownerKey === ownerKey);

  const currentActiveId = getActiveSkinIdForPlayer(playerName);
  let nextActive: SavedSkinEntry | null = null;

  if (currentActiveId === skinId) {
    nextActive = playerSkins.length > 0 ? playerSkins[0] : null;
    setActiveSkinIdForPlayer(playerName, nextActive?.id ?? null);
  } else {
    nextActive = getActiveSkinForPlayer(playerName);
  }

  return { allSkins: savedAll, playerSkins, nextActive };
}

export function loadSavedSkinCanvas(
  entry: SavedSkinEntry,
): Promise<{ canvas: HTMLCanvasElement; isSlimArms: boolean }> {
  return new Promise((resolve, reject) => {
    if (!isValidPngDataUrl(entry.skinDataUrl)) {
      reject(new Error('Invalid saved skin data'));
      return;
    }
    const img = new Image();
    img.onload = () => {
      const normalized = normalizeMinecraftSkinImage(img);
      resolve({ canvas: normalized, isSlimArms: entry.isSlimArms });
    };
    img.onerror = () => {
      reject(new Error('Failed to decode saved skin'));
    };
    img.src = entry.skinDataUrl;
  });
}
