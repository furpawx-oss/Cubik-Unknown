export interface PublicServerRecord {
  id: string;
  code: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  createdAt: number;
  updatedAt?: number;
  lastHeartbeat?: number;
  hostOnline?: boolean;
  brokerUrl?: string;
  serverUrl?: string;
  pwSalt?: string | null;
  source?: 'global' | 'local' | 'firestore';
  ownerId?: string | null;
  ownerUid?: string | null;
}

export const HOST_HEARTBEAT_STALE_MS = 35_000;

export function normalizeServerCode(code: string): string {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isServerHostOnline(
  server: Pick<PublicServerRecord, 'hostOnline' | 'lastHeartbeat' | 'updatedAt' | 'createdAt'>,
  now = Date.now(),
): boolean {
  if (server.hostOnline === false) {
    return false;
  }
  if (typeof server.lastHeartbeat === 'number' && Number.isFinite(server.lastHeartbeat)) {
    return now - server.lastHeartbeat <= HOST_HEARTBEAT_STALE_MS;
  }
  if (typeof server.updatedAt === 'number' && Number.isFinite(server.updatedAt)) {
    return now - server.updatedAt <= HOST_HEARTBEAT_STALE_MS;
  }
  if (server.hostOnline === true) {
    return now - server.createdAt <= HOST_HEARTBEAT_STALE_MS * 2;
  }
  return false;
}

export function canRemoveServer(
  server: Pick<PublicServerRecord, 'ownerId' | 'ownerUid'>,
  currentUid: string | null | undefined,
  hostClientId: string | null | undefined,
): boolean {
  const uid = typeof currentUid === 'string' && currentUid.trim() ? currentUid.trim() : null;
  const cid = typeof hostClientId === 'string' && hostClientId.trim() ? hostClientId.trim() : null;
  if (uid && (server.ownerUid === uid || server.ownerId === uid)) {
    return true;
  }
  if (cid && server.ownerId === cid) {
    return true;
  }
  return false;
}

function mergeSingleRecord(
  base: PublicServerRecord | undefined,
  incoming: PublicServerRecord,
  now: number,
): PublicServerRecord {
  if (!base) {
    return {
      ...incoming,
      code: normalizeServerCode(incoming.code),
      hostOnline: isServerHostOnline(incoming, now),
    };
  }

  const baseStamp = base.lastHeartbeat ?? base.updatedAt ?? base.createdAt;
  const incStamp = incoming.lastHeartbeat ?? incoming.updatedAt ?? incoming.createdAt;
  const preferIncomingCounts = incStamp >= baseStamp;

  const merged: PublicServerRecord = {
    ...base,
    ...incoming,
    id: base.source === 'firestore' ? base.id : incoming.id || base.id,
    code: normalizeServerCode(incoming.code || base.code),
    name: incoming.name || base.name,
    hostName: incoming.hostName || base.hostName,
    ownerId: incoming.ownerId ?? base.ownerId ?? null,
    ownerUid: incoming.ownerUid ?? base.ownerUid ?? null,
    serverUrl: incoming.serverUrl ?? base.serverUrl,
    brokerUrl: incoming.brokerUrl ?? base.brokerUrl,
    pwSalt: incoming.pwSalt ?? base.pwSalt ?? null,
    hasPassword: Boolean(incoming.hasPassword || base.hasPassword),
    playerCount: preferIncomingCounts ? incoming.playerCount : base.playerCount,
    maxPlayers: preferIncomingCounts ? incoming.maxPlayers : base.maxPlayers,
    createdAt: Math.min(base.createdAt, incoming.createdAt),
    updatedAt: Math.max(base.updatedAt ?? 0, incoming.updatedAt ?? 0) || undefined,
    lastHeartbeat:
      Math.max(base.lastHeartbeat ?? 0, incoming.lastHeartbeat ?? 0) || undefined,
    hostOnline:
      incoming.hostOnline === false && base.source !== 'global'
        ? false
        : base.hostOnline === false && incoming.source !== 'global'
          ? false
          : undefined,
    source: base.source === 'firestore' ? 'firestore' : incoming.source ?? base.source,
  };

  if (incoming.source === 'global' && isServerHostOnline(incoming, now)) {
    merged.hostOnline = true;
    merged.lastHeartbeat = Math.max(merged.lastHeartbeat ?? 0, incoming.updatedAt ?? now);
  } else if (merged.hostOnline === undefined) {
    merged.hostOnline = isServerHostOnline(merged, now);
  }

  return merged;
}

export function mergeServerDirectories(
  sources: {
    firestoreServers?: PublicServerRecord[];
    localServers?: PublicServerRecord[];
    globalServers?: PublicServerRecord[];
  },
  now = Date.now(),
): PublicServerRecord[] {
  const byCode = new Map<string, PublicServerRecord>();

  const applyList = (list?: PublicServerRecord[]) => {
    if (!list) return;
    for (const entry of list) {
      const code = normalizeServerCode(entry.code);
      if (code.length < 4) continue;
      const existing = byCode.get(code);
      byCode.set(code, mergeSingleRecord(existing, { ...entry, code }, now));
    }
  };

  // Order ensures Firestore & local authoritative owner fields are preserved across MQTT updates
  applyList(sources.firestoreServers);
  applyList(sources.localServers);
  applyList(sources.globalServers);

  return Array.from(byCode.values()).sort((a, b) => {
    const aOnline = a.hostOnline ? 1 : 0;
    const bOnline = b.hostOnline ? 1 : 0;
    if (aOnline !== bOnline) return bOnline - aOnline;
    return b.createdAt - a.createdAt;
  });
}

export function filterServerDirectory(
  servers: PublicServerRecord[],
  filter: 'all' | 'public' | 'private',
  searchQuery: string,
): PublicServerRecord[] {
  const q = searchQuery.trim().toLowerCase();
  return servers.filter((s) => {
    if (filter === 'public' && s.hasPassword) return false;
    if (filter === 'private' && !s.hasPassword) return false;
    if (
      q &&
      !s.name.toLowerCase().includes(q) &&
      !s.hostName.toLowerCase().includes(q) &&
      !s.code.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
}
