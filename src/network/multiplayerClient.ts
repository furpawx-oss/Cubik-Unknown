import mqtt, { MqttClient } from 'mqtt';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  sanitizeDisplayName,
  sanitizeFirestoreId,
  sanitizeServerName,
} from '../firebase';

export interface PublicServerInfo {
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

export interface RemotePlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  localForward: number;
  localRight: number;
  moveSpeedNorm: number;
  grounded: boolean;
  isSwinging: boolean;
  emoteId: string | null;
  emoteLoop: boolean;
  leftHandItem?: string | null;
  rightHandItem?: string | null;
  ragdollActive?: boolean;
  isSlimArms: boolean;
  skinDataUrl: string | null;
}

export interface LocalPlayerStatePayload {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  localForward: number;
  localRight: number;
  moveSpeedNorm: number;
  grounded: boolean;
  isSwinging: boolean;
  emoteId: string | null;
  emoteLoop: boolean;
  leftHandItem?: string | null;
  rightHandItem?: string | null;
  ragdollActive?: boolean;
}

export interface ChatMessageEvent {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface MultiplayerCallbacks {
  onJoined: (data: {
    playerId: string;
    server: PublicServerInfo;
    players: RemotePlayerState[];
  }) => void;
  onPlayerJoined: (player: RemotePlayerState) => void;
  onPlayerState: (update: Partial<RemotePlayerState> & { id: string }) => void;
  onPlayerSkin: (update: { id: string; isSlimArms: boolean; skinDataUrl: string | null }) => void;
  onPlayerLeft: (playerId: string, playerName?: string) => void;
  onChatMessage?: (message: ChatMessageEvent) => void;
  onChatMuted?: (remainingSec: number) => void;
  onPasswordRequired?: (code: string, server?: PublicServerInfo, errorMessage?: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
}

const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
] as const;

const RELAY_NS = 'cubik-v2-3a8125ac';
const DIR_TTL_MS = 20000;
const HOST_HEARTBEAT_MS = 4500;
const GUEST_STALE_MS = 20000;
const HOST_STALE_MS = 16000;

function dirTopic(code: string): string {
  return `${RELAY_NS}/dir/${cleanRoomCode(code)}`;
}

function roomHostTopic(code: string): string {
  return `${RELAY_NS}/room/${cleanRoomCode(code)}/to-host`;
}

function roomBroadcastTopic(code: string): string {
  return `${RELAY_NS}/room/${cleanRoomCode(code)}/broadcast`;
}

function roomDirectTopic(code: string, guestId: string): string {
  return `${RELAY_NS}/room/${cleanRoomCode(code)}/to/${guestId}`;
}

export function cleanRoomCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function randomHex(byteLength = 8): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateLocalCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

// Pure-JS SHA-256 fallback in case browser runs on non-HTTPS LAN origin where crypto.subtle is unavailable
function sha256FallbackHex(str: string): string {
  const utf8 = new TextEncoder().encode(str);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(input);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fall through to pure-JS implementation
  }
  return sha256FallbackHex(input);
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0 || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeText(input: unknown, maxLen: number, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeSkinDataUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  if (input.length > 32768) return null;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(input)) return null;
  return input;
}

function sanitizeEmoteId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return cleaned.length > 0 ? cleaned : null;
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function parseServerDirPayload(raw: string, brokerUrl: string): PublicServerInfo | null {
  if (!raw) return null;
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const code = typeof obj.code === 'string' ? cleanRoomCode(obj.code) : '';
  if (code.length < 4) return null;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 32) : code;
  const name = sanitizeText(obj.name, 40, '');
  if (!name) return null;
  const hostName = sanitizeText(obj.hostName, 24, 'Player');
  const maxPlayers = Math.min(16, Math.max(2, Math.round(clampFinite(obj.maxPlayers, 2, 16, 8))));
  const playerCount = Math.min(
    maxPlayers,
    Math.max(0, Math.round(clampFinite(obj.playerCount, 0, 16, 0))),
  );
  const createdAt = clampFinite(obj.createdAt, 1_600_000_000_000, 9_999_999_999_999, Date.now());
  const updatedAt = clampFinite(obj.updatedAt, 1_600_000_000_000, 9_999_999_999_999, createdAt);
  const pwSalt =
    typeof obj.pwSalt === 'string' && /^[a-f0-9]{16,64}$/i.test(obj.pwSalt)
      ? obj.pwSalt
      : null;
  const serverUrl =
    typeof obj.serverUrl === 'string' &&
    (obj.serverUrl.startsWith('wss://') || obj.serverUrl.startsWith('ws://'))
      ? obj.serverUrl
      : undefined;
  const ownerId =
    typeof obj.ownerId === 'string' && obj.ownerId.trim()
      ? obj.ownerId.trim().slice(0, 64)
      : null;
  const ownerUid =
    typeof obj.ownerUid === 'string' && obj.ownerUid.trim()
      ? obj.ownerUid.trim().slice(0, 128)
      : null;
  const hostOnline = typeof obj.hostOnline === 'boolean' ? obj.hostOnline : true;

  return {
    id,
    code,
    name,
    hostName,
    playerCount,
    maxPlayers,
    hasPassword: Boolean(obj.hasPassword),
    createdAt,
    updatedAt,
    lastHeartbeat: updatedAt,
    hostOnline,
    brokerUrl: typeof obj.brokerUrl === 'string' && obj.brokerUrl.startsWith('wss://') ? obj.brokerUrl : brokerUrl,
    serverUrl,
    ownerId: ownerId ?? ownerUid,
    ownerUid,
    pwSalt,
    source: 'global',
  };
}

function connectMqttClient(
  brokerUrl: string,
  options?: {
    clientId?: string;
    will?: { topic: string; payload: string; qos: 0 | 1; retain: boolean };
    timeoutMs?: number;
  },
): Promise<MqttClient> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const client = mqtt.connect(brokerUrl, {
      clientId: options?.clientId ?? `cubik_${randomHex(6)}`,
      clean: true,
      connectTimeout: options?.timeoutMs ?? 4500,
      reconnectPeriod: 0,
      keepalive: 25,
      will: options?.will
        ? {
            topic: options.will.topic,
            payload: options.will.payload,
            qos: options.will.qos,
            retain: options.will.retain,
          }
        : undefined,
    });

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          client.end(true);
        } catch {
          // ignore
        }
        reject(new Error(`Timeout connecting to ${brokerUrl}`));
      }
    }, options?.timeoutMs ?? 4500);

    client.once('connect', () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(client);
    });

    client.once('error', (err) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        client.end(true);
      } catch {
        // ignore
      }
      reject(err instanceof Error ? err : new Error('Relay connection failed'));
    });

    client.once('close', () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('Relay connection closed before handshake'));
    });
  });
}

async function connectFirstHealthyBroker(
  preferredBroker?: string,
  will?: { topic: string; payload: string; qos: 0 | 1; retain: boolean },
): Promise<{ client: MqttClient; brokerUrl: string }> {
  const candidates = preferredBroker
    ? [preferredBroker, ...RELAY_BROKERS.filter((b) => b !== preferredBroker)]
    : [...RELAY_BROKERS];

  let winnerChosen = false;
  const attempts = candidates.map((brokerUrl) =>
    connectMqttClient(brokerUrl, { will, timeoutMs: 2600 }).then((client) => {
      if (winnerChosen) {
        try {
          client.end(true);
        } catch {
          // ignore
        }
        throw new Error('Another broker connected first');
      }
      winnerChosen = true;
      return { client, brokerUrl };
    }),
  );

  try {
    return await Promise.any(attempts);
  } catch (err) {
    if (err instanceof AggregateError && err.errors.length > 0) {
      const first = err.errors[0];
      throw first instanceof Error ? first : new Error('No relay broker reachable');
    }
    throw err instanceof Error ? err : new Error('No relay broker reachable');
  }
}

export const globalDirectoryCache = new Map<string, PublicServerInfo>();

/**
 * Subscribe to the live Global Server Directory across all public WSS brokers so players on any
 * domain (`ais-dev` / `ais-pre` / different homes) immediately see both public and passworded rooms.
 */
export function subscribeGlobalDirectory(
  onUpdate: (servers: PublicServerInfo[]) => void,
): () => void {
  let disposed = false;
  const entriesByCode = new Map<string, PublicServerInfo>();
  const clients: MqttClient[] = [];

  const emitSnapshot = () => {
    if (disposed) return;
    const now = Date.now();
    let changed = false;
    for (const [code, info] of entriesByCode.entries()) {
      if (now - (info.updatedAt ?? info.createdAt) > DIR_TTL_MS) {
        entriesByCode.delete(code);
        globalDirectoryCache.delete(code);
        changed = true;
      }
    }
    const sorted = Array.from(entriesByCode.values()).sort(
      (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
    );
    if (changed || sorted.length >= 0) {
      onUpdate(sorted);
    }
  };

  for (const brokerUrl of RELAY_BROKERS) {
    const connectDirectoryBroker = () => {
      if (disposed) return;
      const client = mqtt.connect(brokerUrl, {
        clientId: `cubik_dir_${randomHex(5)}`,
        clean: true,
        connectTimeout: 4500,
        reconnectPeriod: 4000,
        keepalive: 25,
      });
      clients.push(client);

      client.on('connect', () => {
        if (disposed) {
          client.end(true);
          return;
        }
        client.subscribe(`${RELAY_NS}/dir/+`, { qos: 0 });
      });

      client.on('message', (topic, payload) => {
        if (disposed) return;
        const prefix = `${RELAY_NS}/dir/`;
        if (!topic.startsWith(prefix)) return;
        const topicCode = cleanRoomCode(topic.slice(prefix.length));
        if (topicCode.length < 4) return;

        const text = payload.toString().trim();
        if (!text) {
          if (entriesByCode.delete(topicCode)) {
            globalDirectoryCache.delete(topicCode);
            emitSnapshot();
          }
          return;
        }

        const parsed = parseServerDirPayload(text, brokerUrl);
        if (!parsed || parsed.code !== topicCode) return;
        if (Date.now() - (parsed.updatedAt ?? parsed.createdAt) > DIR_TTL_MS) {
          return;
        }

        const existing = entriesByCode.get(parsed.code);
        if (!existing || (parsed.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
          entriesByCode.set(parsed.code, parsed);
          globalDirectoryCache.set(parsed.code, parsed);
          emitSnapshot();
        }
      });

      client.on('error', () => {
        // Silent auto-reconnect handled by mqtt client
      });
    };

    connectDirectoryBroker();
  }

  const pruneTimer = window.setInterval(emitSnapshot, 3000);

  return () => {
    disposed = true;
    window.clearInterval(pruneTimer);
    for (const c of clients) {
      try {
        c.end(true);
      } catch {
        // ignore
      }
    }
  };
}

export async function fetchServerList(): Promise<PublicServerInfo[]> {
  try {
    const res = await fetch('/api/servers', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { servers?: PublicServerInfo[] };
    return Array.isArray(data.servers)
      ? data.servers.map((s) => ({ ...s, source: 'local' as const }))
      : [];
  } catch {
    return [];
  }
}

export async function findServerByCode(code: string): Promise<PublicServerInfo | null> {
  const clean = cleanRoomCode(code);
  if (clean.length < 4) return null;

  try {
    const res = await fetch(`/api/servers/by-code/${encodeURIComponent(clean)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as { server?: PublicServerInfo };
      if (data.server) return { ...data.server, source: 'local' };
    }
  } catch {
    // continue to directory cache check
  }

  const cached = globalDirectoryCache.get(clean);
  if (cached) return cached;

  return null;
}

const HOST_CLIENT_ID_STORAGE_KEY = 'cubik_host_client_id_v1';

export function getHostClientId(): string {
  try {
    const existing = localStorage.getItem(HOST_CLIENT_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,48}$/.test(existing)) {
      return existing;
    }
    const created = `host_${randomHex(8)}`;
    localStorage.setItem(HOST_CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `host_${randomHex(8)}`;
  }
}

export function subscribeFirestoreServers(
  enabled: boolean,
  onUpdate: (servers: PublicServerInfo[]) => void,
): () => void {
  if (!enabled || !auth.currentUser) {
    onUpdate([]);
    return () => {};
  }

  const path = 'servers';
  const q = query(collection(db, path), where('maxPlayers', '>=', 2), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PublicServerInfo[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const createdAt =
          d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
        const updatedAt =
          d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : createdAt;
        const lastHeartbeat =
          d.lastHeartbeat instanceof Timestamp ? d.lastHeartbeat.toMillis() : updatedAt;
        const code = cleanRoomCode(typeof d.code === 'string' ? d.code : '');
        if (code.length < 4) return;
        const maxPlayers = Math.min(16, Math.max(2, Number(d.maxPlayers) || 8));
        const playerCount = Math.min(maxPlayers, Math.max(0, Number(d.playerCount) || 0));
        const serverUrl =
          typeof d.serverUrl === 'string' &&
          (d.serverUrl.startsWith('wss://') || d.serverUrl.startsWith('ws://'))
            ? d.serverUrl
            : undefined;
        const brokerUrl =
          typeof d.brokerUrl === 'string' && d.brokerUrl.startsWith('wss://')
            ? d.brokerUrl
            : undefined;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          code,
          name: sanitizeServerName(d.name, `Room ${code}`),
          hostName: sanitizeDisplayName(d.hostName, 'Player'),
          playerCount,
          maxPlayers,
          hasPassword: Boolean(d.hasPassword),
          createdAt,
          updatedAt,
          lastHeartbeat,
          hostOnline: Boolean(d.hostOnline),
          brokerUrl,
          serverUrl,
          pwSalt: typeof d.pwSalt === 'string' && d.pwSalt ? d.pwSalt : null,
          ownerUid: typeof d.ownerUid === 'string' ? d.ownerUid : null,
          ownerId: typeof d.ownerId === 'string' ? d.ownerId : null,
          source: 'firestore',
        });
      });
      onUpdate(list);
    },
    (error) => {
      console.error(`Firestore servers listener error (${path}):`, error);
      onUpdate([]);
    },
  );
}

async function clearMqttDirectoryEntry(code: string): Promise<void> {
  const clean = cleanRoomCode(code);
  if (clean.length < 4) return;
  try {
    const { client } = await connectFirstHealthyBroker();
    await new Promise<void>((resolve) => {
      client.publish(dirTopic(clean), '', { qos: 1, retain: true }, () => {
        client.publish(
          roomBroadcastTopic(clean),
          JSON.stringify({ type: 'room:closed' }),
          { qos: 0 },
          () => {
            client.end(true);
            resolve();
          },
        );
      });
    });
  } catch {
    // best-effort cleanup
  }
}

export async function createServerRoom(params: {
  name: string;
  hostName: string;
  maxPlayers: number;
  password: string;
  ownerUid?: string | null;
}): Promise<PublicServerInfo> {
  const cleanName = sanitizeServerName(params.name, '');
  if (!cleanName) {
    throw new Error('Server name is required.');
  }
  const cleanHost = sanitizeDisplayName(params.hostName, 'Player');
  const maxPlayers = Math.min(16, Math.max(2, Math.round(params.maxPlayers || 8)));
  const clientHostId = getHostClientId();
  const ownerUid =
    params.ownerUid && sanitizeFirestoreId(params.ownerUid)
      ? sanitizeFirestoreId(params.ownerUid)
      : auth.currentUser?.uid ?? null;
  const ownerId = ownerUid || clientHostId;

  let res: Response | null = null;
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 4000);
    res = await fetch('/api/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        hostName: cleanHost,
        maxPlayers,
        password: params.password,
        ownerId,
        ownerUid,
      }),
      signal: ctrl.signal,
    });
    window.clearTimeout(timer);
  } catch {
    res = null;
  }

  let created: PublicServerInfo | null = null;
  if (res) {
    const data = (await res.json().catch(() => ({}))) as {
      server?: PublicServerInfo;
      error?: string;
    };
    if (res.ok && data.server) {
      created = { ...data.server, ownerId, ownerUid, hostOnline: true, source: 'local' };
    } else if (!res.ok) {
      throw new Error(data.error || 'Failed to create server room.');
    }
  }

  if (!created) {
    created = {
      id: randomHex(6),
      code: generateLocalCode(),
      name: cleanName,
      hostName: cleanHost,
      playerCount: 1,
      maxPlayers,
      hasPassword: params.password.length > 0,
      createdAt: Date.now(),
      lastHeartbeat: Date.now(),
      hostOnline: true,
      source: ownerUid ? 'firestore' : 'global',
      ownerId,
      ownerUid,
    };
  }

  // Persist server in Firestore when signed in with Google so host ownership & online status survive refreshes/origins
  const authedUid = auth.currentUser?.uid;
  if (authedUid && ownerUid === authedUid) {
    const docId = sanitizeFirestoreId(created.id) || sanitizeFirestoreId(created.code);
    created.id = docId;
    const serverPath = `servers/${docId}`;
    try {
      await setDoc(doc(db, 'servers', docId), {
        id: docId,
        code: cleanRoomCode(created.code),
        name: cleanName,
        hostName: cleanHost,
        ownerUid: authedUid,
        ownerId: sanitizeFirestoreId(ownerId) || authedUid,
        maxPlayers,
        playerCount: 1,
        hasPassword: Boolean(created.hasPassword),
        hostOnline: true,
        brokerUrl: (created.brokerUrl || RELAY_BROKERS[0]).slice(0, 200),
        serverUrl: (created.serverUrl || '').slice(0, 200),
        pwSalt: '',
        lastHeartbeat: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created.source = 'firestore';
    } catch (err) {
      console.error(`Firestore room sync warning (${serverPath}):`, err);
    }
  }

  return created;
}

export async function deleteServerRoom(
  serverId: string,
  opts?: { code?: string; ownerUid?: string | null },
): Promise<void> {
  const clientHostId = getHostClientId();
  const uid = opts?.ownerUid || auth.currentUser?.uid || null;
  const ownerHeader = uid || clientHostId;
  const cleanCode = opts?.code ? cleanRoomCode(opts.code) : '';

  // 1. Delete from Express backend (matching by id or code)
  const deleteApi = async (key: string) => {
    try {
      const res = await fetch(`/api/servers/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: { 'x-owner-id': ownerHeader },
      });
      if (!res.ok && res.status === 403 && clientHostId !== ownerHeader) {
        await fetch(`/api/servers/${encodeURIComponent(key)}`, {
          method: 'DELETE',
          headers: { 'x-owner-id': clientHostId },
        });
      }
    } catch {
      // ignore offline backend error
    }
  };

  await deleteApi(serverId);
  if (cleanCode && cleanCode !== serverId) {
    await deleteApi(cleanCode);
  }

  // 2. Delete from Firestore if signed in
  const safeId = sanitizeFirestoreId(serverId);
  if (auth.currentUser && safeId.length >= 4) {
    try {
      await deleteDoc(doc(db, 'servers', safeId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('No document to update') && !msg.includes('not-found')) {
        console.error(`Firestore room delete warning (servers/${safeId}):`, err);
      }
    }
  }

  // 3. Clear MQTT retained directory entry immediately
  if (cleanCode.length >= 4) {
    globalDirectoryCache.delete(cleanCode);
    void clearMqttDirectoryEntry(cleanCode);
  }
}

export async function verifyServerPassword(
  serverId: string,
  password: string,
): Promise<PublicServerInfo> {
  const res = await fetch(`/api/servers/${encodeURIComponent(serverId)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = (await res.json()) as { ok?: boolean; server?: PublicServerInfo; error?: string };
  if (!res.ok || !data.server) {
    throw new Error(data.error || 'Incorrect password.');
  }
  return data.server;
}

export function canvasToCompactSkinUrl(canvas: HTMLCanvasElement): string | null {
  try {
    const out = document.createElement('canvas');
    out.width = 64;
    out.height = 64;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, 64, 64);
    const url = out.toDataURL('image/png');
    return url.length <= 32768 ? url : null;
  } catch {
    return null;
  }
}

interface HostGuestEntry {
  state: RemotePlayerState;
  lastSeenAt: number;
  chatTimes: number[];
  chatMutedUntil: number;
  lastChatText: string;
  lastChatTime: number;
  repeatCount: number;
}

export class MultiplayerSession {
  private ws: WebSocket | null = null;
  private relayClient: MqttClient | null = null;
  private relayMode: 'none' | 'host' | 'guest' = 'none';
  private relayBrokerUrl = '';
  private relayRoomCode = '';
  private relayGuestId = '';
  private hostGuests = new Map<string, HostGuestEntry>();
  private guestKnownPlayers = new Map<string, RemotePlayerState>();
  private seenChatIds = new Set<string>();
  private selfState: RemotePlayerState | null = null;
  private hostedServer: PublicServerInfo | null = null;
  private hostPwSalt = '';
  private hostPwHash = '';
  private dirHeartbeatTimer: number | null = null;
  private staleCheckTimer: number | null = null;
  private hostLastHeardAt = 0;
  private pageHideHandler: (() => void) | null = null;
  private closed = false;
  private callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  connect(params: {
    server: PublicServerInfo;
    isHost?: boolean;
    password?: string;
    playerName: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    isSlimArms: boolean;
    skinDataUrl: string | null;
  }): void {
    this.disconnect();
    this.closed = false;

    const cleanName = sanitizeText(params.playerName, 24, 'Player');
    this.selfState = {
      id: params.isHost ? 'host' : '',
      name: cleanName,
      x: clampFinite(params.x, -500, 500, 0),
      y: clampFinite(params.y, -10, 100, 0),
      z: clampFinite(params.z, -500, 500, 10),
      yaw: clampFinite(params.yaw, -1000, 1000, 0),
      pitch: clampFinite(params.pitch, -2, 2, 0),
      localForward: 0,
      localRight: 0,
      moveSpeedNorm: 0,
      grounded: true,
      isSwinging: false,
      emoteId: null,
      emoteLoop: true,
      isSlimArms: params.isSlimArms,
      skinDataUrl: sanitizeSkinDataUrl(params.skinDataUrl),
    };

    // 0. Host MUST ALWAYS start the Global Relay Host first so guests on any origin/device can connect!
    if (params.isHost) {
      void this.startGlobalRelayHost(params.server, params.password ?? '');
      return;
    }

    // 1. If room came from Global Directory, Firestore, or advertises a relay brokerUrl, join via Global WSS Relay
    if (
      params.server.source === 'global' ||
      params.server.source === 'firestore' ||
      params.server.brokerUrl
    ) {
      void this.startGlobalRelayGuest({
        code: params.server.code,
        preferredBroker: params.server.brokerUrl,
        knownServer: params.server,
        password: params.password,
        localFallbackServer: params.server.serverUrl ? params.server : undefined,
      });
      return;
    }

    // 2. If room has a direct serverUrl and no brokerUrl, connect directly (auto-falls back to Global Relay on failure)
    if (params.server.serverUrl) {
      this.connectWsUrl(params.server.serverUrl, params.server, params.password ?? '');
      return;
    }

    // 3. Connect to local WebSocket (auto-falls back to Global Relay on failure)
    this.connectLocalWs(params.server, params.password ?? '');
  }

  connectByCode(params: {
    code: string;
    password?: string;
    playerName: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    isSlimArms: boolean;
    skinDataUrl: string | null;
  }): void {
    this.disconnect();
    this.closed = false;

    const cleanCode = cleanRoomCode(params.code);
    if (cleanCode.length < 4) {
      this.callbacks.onError('Invalid room code.');
      return;
    }

    const cleanName = sanitizeText(params.playerName, 24, 'Player');
    this.selfState = {
      id: '',
      name: cleanName,
      x: clampFinite(params.x, -500, 500, 0),
      y: clampFinite(params.y, -10, 100, 0),
      z: clampFinite(params.z, -500, 500, 10),
      yaw: clampFinite(params.yaw, -1000, 1000, 0),
      pitch: clampFinite(params.pitch, -2, 2, 0),
      localForward: 0,
      localRight: 0,
      moveSpeedNorm: 0,
      grounded: true,
      isSwinging: false,
      emoteId: null,
      emoteLoop: true,
      isSlimArms: params.isSlimArms,
      skinDataUrl: sanitizeSkinDataUrl(params.skinDataUrl),
    };

    void (async () => {
      // 1. Check global directory cache first
      const dirMatch = globalDirectoryCache.get(cleanCode);
      if (dirMatch) {
        if (dirMatch.hasPassword && !params.password) {
          if (this.callbacks.onPasswordRequired) {
            this.callbacks.onPasswordRequired(cleanCode, dirMatch);
          } else {
            this.callbacks.onError('Password required for this room.');
          }
          return;
        }
        this.connect({
          server: dirMatch,
          password: params.password,
          playerName: params.playerName,
          x: params.x,
          y: params.y,
          z: params.z,
          yaw: params.yaw,
          pitch: params.pitch,
          isSlimArms: params.isSlimArms,
          skinDataUrl: params.skinDataUrl,
        });
        return;
      }

      // 2. Check local /api/servers/by-code/:code
      const localServer = await findServerByCode(cleanCode);
      if (this.closed) return;
      if (localServer) {
        if (localServer.hasPassword && !params.password) {
          if (this.callbacks.onPasswordRequired) {
            this.callbacks.onPasswordRequired(cleanCode, localServer);
          } else {
            this.callbacks.onError('Password required for this room.');
          }
          return;
        }
        this.connect({
          server: localServer,
          password: params.password,
          playerName: params.playerName,
          x: params.x,
          y: params.y,
          z: params.z,
          yaw: params.yaw,
          pitch: params.pitch,
          isSlimArms: params.isSlimArms,
          skinDataUrl: params.skinDataUrl,
        });
        return;
      }

      // 3. Fall back to probe on Global WSS Relay (with local WS fallback)
      void this.startGlobalRelayGuest({
        code: cleanCode,
        password: params.password,
        checkLocalFallbackByCode: true,
      });
    })();
  }

  // Backward-compatible alias
  connectP2PByCode(params: {
    code: string;
    password?: string;
    playerName: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    isSlimArms: boolean;
    skinDataUrl: string | null;
  }): void {
    this.connectByCode(params);
  }

  private async startGlobalRelayHost(server: PublicServerInfo, password: string): Promise<void> {
    const code = cleanRoomCode(server.code);
    const pw = password.slice(0, 64);
    const hasPassword = pw.length > 0;
    const pwSalt = hasPassword ? randomHex(16) : '';
    const pwHash = hasPassword ? await sha256Hex(`${pwSalt}:${code}:${pw}`) : '';

    if (this.closed) return;

    try {
      const { client, brokerUrl } = await connectFirstHealthyBroker(undefined, {
        topic: dirTopic(code),
        payload: '',
        qos: 1,
        retain: true,
      });

      if (this.closed) {
        client.end(true);
        return;
      }

      this.relayClient = client;
      this.relayMode = 'host';
      this.relayBrokerUrl = brokerUrl;
      this.relayRoomCode = code;
      this.hostPwSalt = pwSalt;
      this.hostPwHash = pwHash;
      this.hostedServer = {
        ...server,
        code,
        hasPassword,
        pwSalt: pwSalt || null,
        brokerUrl,
        playerCount: 1,
        updatedAt: Date.now(),
        source: 'global',
      };

      const subscribeTopic = roomHostTopic(code);
      await new Promise<void>((resolve, reject) => {
        client.subscribe(subscribeTopic, { qos: 1 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      if (this.closed) {
        client.end(true);
        return;
      }

      client.on('message', (topic, payload) => {
        if (this.closed || this.relayMode !== 'host') return;
        if (topic !== subscribeTopic) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(payload.toString()) as Record<string, unknown>;
        } catch {
          return;
        }
        void this.handleHostIncomingMessage(msg);
      });

      client.on('close', () => {
        if (!this.closed && this.relayMode === 'host') {
          this.closed = true;
          this.clearTimers();
          this.callbacks.onClose();
        }
      });

      client.on('error', () => {
        if (!this.closed && this.relayMode === 'host') {
          this.callbacks.onError('Lost connection to multiplayer relay.');
        }
      });

      let lastFirestoreHeartbeatAt = 0;
      const syncFirestoreHeartbeat = (forceOffline = false) => {
        if (!this.hostedServer) return;
        const authedUid = auth.currentUser?.uid;
        if (!authedUid || this.hostedServer.ownerUid !== authedUid) return;
        const docId = sanitizeFirestoreId(this.hostedServer.id);
        if (docId.length < 4) return;
        if (forceOffline) {
          updateDoc(doc(db, 'servers', docId), {
            hostOnline: false,
            playerCount: 0,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          return;
        }
        const now = Date.now();
        if (now - lastFirestoreHeartbeatAt < 10_000) return;
        lastFirestoreHeartbeatAt = now;
        updateDoc(doc(db, 'servers', docId), {
          hostOnline: true,
          playerCount: this.hostedServer.playerCount,
          hostName: sanitizeDisplayName(this.hostedServer.hostName, 'Player'),
          brokerUrl: brokerUrl.slice(0, 200),
          serverUrl: (this.hostedServer.serverUrl || '').slice(0, 200),
          lastHeartbeat: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      };

      const publishDirectory = () => {
        if (this.closed || !this.relayClient?.connected || !this.hostedServer) return;
        const now = Date.now();
        this.hostedServer.playerCount = 1 + this.hostGuests.size;
        this.hostedServer.updatedAt = now;
        this.hostedServer.lastHeartbeat = now;
        this.hostedServer.hostOnline = true;
        this.relayClient.publish(
          dirTopic(code),
          JSON.stringify({
            id: this.hostedServer.id,
            code,
            name: this.hostedServer.name,
            hostName: this.hostedServer.hostName,
            ownerId: this.hostedServer.ownerId ?? null,
            ownerUid: this.hostedServer.ownerUid ?? null,
            hostOnline: true,
            playerCount: this.hostedServer.playerCount,
            maxPlayers: this.hostedServer.maxPlayers,
            hasPassword: this.hostedServer.hasPassword,
            pwSalt: this.hostPwSalt || null,
            createdAt: this.hostedServer.createdAt,
            updatedAt: now,
            brokerUrl,
          }),
          { qos: 1, retain: true },
        );
        // Periodic ping so guests detect host presence even when idle
        this.relayClient.publish(
          roomBroadcastTopic(code),
          JSON.stringify({ type: 'room:ping', ts: now }),
          { qos: 0 },
        );
        syncFirestoreHeartbeat(false);
      };

      publishDirectory();
      this.dirHeartbeatTimer = window.setInterval(publishDirectory, HOST_HEARTBEAT_MS);

      this.staleCheckTimer = window.setInterval(() => {
        if (this.closed) return;
        const now = Date.now();
        let removedAny = false;
        for (const [gid, guest] of this.hostGuests.entries()) {
          if (now - guest.lastSeenAt > GUEST_STALE_MS) {
            this.hostGuests.delete(gid);
            removedAny = true;
            this.callbacks.onPlayerLeft(gid);
            this.publishBroadcast({ type: 'player:left', playerId: gid }, 1);
          }
        }
        if (removedAny) {
          publishDirectory();
        }
      }, 3000);

      this.installPageHideCleanup(() => {
        syncFirestoreHeartbeat(true);
        try {
          client.publish(dirTopic(code), '', { qos: 1, retain: true });
          client.publish(
            roomBroadcastTopic(code),
            JSON.stringify({ type: 'room:closed' }),
            { qos: 0 },
          );
        } catch {
          // ignore
        }
      });

      this.callbacks.onJoined({
        playerId: 'host',
        server: { ...this.hostedServer },
        players: [],
      });
    } catch {
      if (!this.closed) {
        // Ultimate local-only fallback if external WSS relays are unreachable
        this.connectLocalWs(server, pw);
      }
    }
  }

  private publishDirectoryUpdateNow(): void {
    if (this.closed || !this.relayClient?.connected || !this.hostedServer) return;
    const now = Date.now();
    this.hostedServer.playerCount = 1 + this.hostGuests.size;
    this.hostedServer.updatedAt = now;
    this.hostedServer.lastHeartbeat = now;
    this.hostedServer.hostOnline = true;
    this.relayClient.publish(
      dirTopic(this.relayRoomCode),
      JSON.stringify({
        id: this.hostedServer.id,
        code: this.relayRoomCode,
        name: this.hostedServer.name,
        hostName: this.hostedServer.hostName,
        ownerId: this.hostedServer.ownerId ?? null,
        ownerUid: this.hostedServer.ownerUid ?? null,
        hostOnline: true,
        playerCount: this.hostedServer.playerCount,
        maxPlayers: this.hostedServer.maxPlayers,
        hasPassword: this.hostedServer.hasPassword,
        pwSalt: this.hostPwSalt || null,
        createdAt: this.hostedServer.createdAt,
        updatedAt: now,
        brokerUrl: this.relayBrokerUrl,
      }),
      { qos: 1, retain: true },
    );
    const authedUid = auth.currentUser?.uid;
    if (authedUid && this.hostedServer.ownerUid === authedUid) {
      const docId = sanitizeFirestoreId(this.hostedServer.id);
      if (docId.length >= 4) {
        updateDoc(doc(db, 'servers', docId), {
          hostOnline: true,
          playerCount: this.hostedServer.playerCount,
          lastHeartbeat: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  }

  private publishBroadcast(payload: unknown, qos: 0 | 1 = 0): void {
    if (this.closed || !this.relayClient?.connected || !this.relayRoomCode) return;
    this.relayClient.publish(roomBroadcastTopic(this.relayRoomCode), JSON.stringify(payload), { qos });
  }

  private publishDirect(guestId: string, payload: unknown): void {
    if (this.closed || !this.relayClient?.connected || !this.relayRoomCode) return;
    this.relayClient.publish(
      roomDirectTopic(this.relayRoomCode, guestId),
      JSON.stringify(payload),
      { qos: 1 },
    );
  }

  private async handleHostIncomingMessage(msg: Record<string, unknown>): Promise<void> {
    const guestId =
      typeof msg.guestId === 'string'
        ? msg.guestId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
        : '';
    if (!guestId || guestId === 'host') return;

    if (msg.type === 'probe') {
      if (!this.hostedServer) return;
      this.publishDirect(guestId, {
        type: 'probe:ok',
        server: {
          ...this.hostedServer,
          playerCount: 1 + this.hostGuests.size,
        },
        hasPassword: this.hostedServer.hasPassword,
        pwSalt: this.hostPwSalt || null,
      });
      return;
    }

    if (msg.type === 'hello') {
      if (!this.hostedServer) return;

      if (this.hostedServer.hasPassword && this.hostPwHash) {
        const incomingProof = typeof msg.pwProof === 'string' ? msg.pwProof : '';
        if (!timingSafeEqualHex(incomingProof, this.hostPwHash)) {
          this.publishDirect(guestId, {
            type: 'error',
            code: 'BAD_PASSWORD',
            message: 'Incorrect password.',
          });
          return;
        }
      }

      const existingGuest = this.hostGuests.get(guestId);
      const totalPlayers = 1 + this.hostGuests.size + (existingGuest ? 0 : 1);
      if (totalPlayers > this.hostedServer.maxPlayers) {
        this.publishDirect(guestId, {
          type: 'error',
          code: 'ROOM_FULL',
          message: 'Server is full.',
        });
        return;
      }

      const p = (msg.player ?? {}) as Record<string, unknown>;
      const guestState: RemotePlayerState = {
        id: guestId,
        name: sanitizeText(p.name, 24, 'Player'),
        x: clampFinite(p.x, -500, 500, 0),
        y: clampFinite(p.y, -10, 100, 0),
        z: clampFinite(p.z, -500, 500, 10),
        yaw: clampFinite(p.yaw, -1000, 1000, 0),
        pitch: clampFinite(p.pitch, -2, 2, 0),
        localForward: 0,
        localRight: 0,
        moveSpeedNorm: 0,
        grounded: true,
        isSwinging: false,
        emoteId: null,
        emoteLoop: true,
        isSlimArms: Boolean(p.isSlimArms),
        skinDataUrl: sanitizeSkinDataUrl(p.skinDataUrl),
      };

      const existingPlayers: RemotePlayerState[] = [];
      if (this.selfState) existingPlayers.push({ ...this.selfState });
      for (const [id, entry] of this.hostGuests.entries()) {
        if (id !== guestId) {
          existingPlayers.push({ ...entry.state });
        }
      }

      this.hostGuests.set(guestId, {
        state: guestState,
        lastSeenAt: Date.now(),
        chatTimes: [],
        chatMutedUntil: 0,
        lastChatText: '',
        lastChatTime: 0,
        repeatCount: 0,
      });

      this.hostedServer.playerCount = 1 + this.hostGuests.size;
      this.publishDirect(guestId, {
        type: 'joined',
        playerId: guestId,
        server: { ...this.hostedServer },
        players: existingPlayers,
      });

      if (!existingGuest) {
        this.publishBroadcast({ type: 'player:joined', player: guestState }, 1);
        this.callbacks.onPlayerJoined(guestState);
        this.publishDirectoryUpdateNow();
      }
      return;
    }

    const guestEntry = this.hostGuests.get(guestId);
    if (!guestEntry) return;
    guestEntry.lastSeenAt = Date.now();

    if (msg.type === 'leave') {
      if (this.hostGuests.delete(guestId)) {
        this.callbacks.onPlayerLeft(guestId);
        this.publishBroadcast({ type: 'player:left', playerId: guestId }, 1);
        this.publishDirectoryUpdateNow();
      }
      return;
    }

    if (msg.type === 'state') {
      const s = guestEntry.state;
      s.x = clampFinite(msg.x, -500, 500, s.x);
      s.y = clampFinite(msg.y, -10, 100, s.y);
      s.z = clampFinite(msg.z, -500, 500, s.z);
      s.yaw = clampFinite(msg.yaw, -1000, 1000, s.yaw);
      s.pitch = clampFinite(msg.pitch, -2, 2, s.pitch);
      s.localForward = clampFinite(msg.localForward, -3, 3, 0);
      s.localRight = clampFinite(msg.localRight, -3, 3, 0);
      s.moveSpeedNorm = clampFinite(msg.moveSpeedNorm, 0, 3, 0);
      s.grounded = Boolean(msg.grounded);
      s.isSwinging = Boolean(msg.isSwinging);
      s.emoteId = sanitizeEmoteId(msg.emoteId);
      s.emoteLoop = Boolean(msg.emoteLoop);

      const update = {
        id: guestId,
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        pitch: s.pitch,
        localForward: s.localForward,
        localRight: s.localRight,
        moveSpeedNorm: s.moveSpeedNorm,
        grounded: s.grounded,
        isSwinging: s.isSwinging,
        emoteId: s.emoteId,
        emoteLoop: s.emoteLoop,
      };
      this.callbacks.onPlayerState(update);
      this.publishBroadcast({ type: 'player:state', playerId: guestId, ...update }, 0);
      return;
    }

    if (msg.type === 'skin') {
      guestEntry.state.isSlimArms = Boolean(msg.isSlimArms);
      guestEntry.state.skinDataUrl = sanitizeSkinDataUrl(msg.skinDataUrl);
      const skinUpdate = {
        id: guestId,
        isSlimArms: guestEntry.state.isSlimArms,
        skinDataUrl: guestEntry.state.skinDataUrl,
      };
      this.callbacks.onPlayerSkin(skinUpdate);
      this.publishBroadcast({ type: 'player:skin', playerId: guestId, ...skinUpdate }, 1);
      return;
    }

    if (msg.type === 'chat' && typeof msg.text === 'string') {
      const cleaned = sanitizeText(msg.text, 200, '');
      if (!cleaned) return;
      const now = Date.now();
      if (now < guestEntry.chatMutedUntil) {
        this.publishDirect(guestId, {
          type: 'chat:muted',
          remainingSec: Math.max(1, Math.ceil((guestEntry.chatMutedUntil - now) / 1000)),
        });
        return;
      }

      guestEntry.chatTimes = guestEntry.chatTimes.filter((t) => now - t < 4500);
      guestEntry.chatTimes.push(now);

      if (cleaned === guestEntry.lastChatText && now - guestEntry.lastChatTime < 10000) {
        guestEntry.repeatCount += 1;
      } else {
        guestEntry.lastChatText = cleaned;
        guestEntry.repeatCount = 1;
      }
      guestEntry.lastChatTime = now;

      if (guestEntry.chatTimes.length > 3 || guestEntry.repeatCount >= 3) {
        guestEntry.chatMutedUntil = now + 15000;
        guestEntry.chatTimes = [];
        guestEntry.repeatCount = 0;
        this.publishDirect(guestId, { type: 'chat:muted', remainingSec: 15 });
        return;
      }

      const chatEvent: ChatMessageEvent = {
        id: `m_${now}_${randomHex(4)}`,
        senderId: guestId,
        senderName: guestEntry.state.name,
        text: cleaned,
        timestamp: now,
      };
      this.recordSeenChat(chatEvent.id);
      this.callbacks.onChatMessage?.(chatEvent);
      this.publishBroadcast({ type: 'chat:message', ...chatEvent }, 1);
    }
  }

  private async startGlobalRelayGuest(opts: {
    code: string;
    preferredBroker?: string;
    knownServer?: PublicServerInfo;
    password?: string;
    localFallbackServer?: PublicServerInfo;
    checkLocalFallbackByCode?: boolean;
  }): Promise<void> {
    const code = cleanRoomCode(opts.code);
    const guestId = `g_${randomHex(6)}`;
    const brokersToTry = opts.preferredBroker
      ? [opts.preferredBroker, ...RELAY_BROKERS.filter((b) => b !== opts.preferredBroker)]
      : [...RELAY_BROKERS];

    // Probe candidate brokers in parallel for fast cross-network room discovery
    const probeWinner = await this.raceProbeBrokers(code, guestId, brokersToTry);

    if (this.closed) {
      probeWinner?.client.end(true);
      return;
    }

    if (!probeWinner) {
      if (opts.localFallbackServer) {
        this.connectLocalWs(opts.localFallbackServer, opts.password ?? '');
        return;
      }
      if (opts.checkLocalFallbackByCode) {
        const localServer = await findServerByCode(code);
        if (localServer && !this.closed) {
          this.connectLocalWs(localServer, opts.password ?? '');
          return;
        }
      }
      this.callbacks.onError(
        'Could not reach room host. Check the room code and make sure the host is online.',
      );
      return;
    }

    const { client, brokerUrl, probeReply } = probeWinner;
    const roomHasPassword = Boolean(probeReply.hasPassword);
    const pwSalt = typeof probeReply.pwSalt === 'string' ? probeReply.pwSalt : '';
    const probedServer = probeReply.server as PublicServerInfo | undefined;

    if (roomHasPassword && !opts.password) {
      try {
        client.end(true);
      } catch {
        // ignore
      }
      if (this.callbacks.onPasswordRequired) {
        this.callbacks.onPasswordRequired(code, probedServer);
      } else {
        this.callbacks.onError('Password required for this room.');
      }
      return;
    }

    const pwProof =
      roomHasPassword && opts.password
        ? await sha256Hex(`${pwSalt}:${code}:${opts.password.slice(0, 64)}`)
        : '';

    if (this.closed) {
      client.end(true);
      return;
    }

    this.relayClient = client;
    this.relayMode = 'guest';
    this.relayBrokerUrl = brokerUrl;
    this.relayRoomCode = code;
    this.relayGuestId = guestId;
    this.hostLastHeardAt = Date.now();

    const directTopic = roomDirectTopic(code, guestId);
    const bcastTopic = roomBroadcastTopic(code);

    try {
      await new Promise<void>((resolve, reject) => {
        client.subscribe(bcastTopic, { qos: 0 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    } catch {
      if (!this.closed) {
        this.disconnect();
        this.callbacks.onError('Failed to join room channel.');
      }
      return;
    }

    if (this.closed) {
      client.end(true);
      return;
    }

    let joinedDone = false;
    const joinTimeout = window.setTimeout(() => {
      if (!this.closed && !joinedDone) {
        this.disconnect();
        this.callbacks.onError('Host did not respond in time.');
      }
    }, 8000);

    client.on('message', (topic, payload) => {
      if (this.closed || this.relayMode !== 'guest') return;
      if (topic !== directTopic && topic !== bcastTopic) return;
      this.hostLastHeardAt = Date.now();

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(payload.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'room:ping') {
        return;
      }

      if (msg.type === 'room:closed') {
        window.clearTimeout(joinTimeout);
        this.disconnect();
        this.callbacks.onError('Host closed the server.');
        return;
      }

      if (msg.type === 'joined' && topic === directTopic) {
        joinedDone = true;
        window.clearTimeout(joinTimeout);
        const selfId = String(msg.playerId || guestId);
        if (this.selfState) {
          this.selfState.id = selfId;
        }
        const rawPlayers = Array.isArray(msg.players) ? (msg.players as RemotePlayerState[]) : [];
        const players = rawPlayers.filter((p) => p && typeof p.id === 'string' && p.id !== selfId);
        this.guestKnownPlayers.clear();
        for (const p of players) {
          this.guestKnownPlayers.set(p.id, p);
        }

        this.staleCheckTimer = window.setInterval(() => {
          if (!this.closed && Date.now() - this.hostLastHeardAt > HOST_STALE_MS) {
            this.disconnect();
            this.callbacks.onError('Lost connection to room host.');
          }
        }, 3000);

        this.installPageHideCleanup(() => {
          try {
            client.publish(
              roomHostTopic(code),
              JSON.stringify({ type: 'leave', guestId }),
              { qos: 0 },
            );
          } catch {
            // ignore
          }
        });

        this.callbacks.onJoined({
          playerId: selfId,
          server: (msg.server as PublicServerInfo) ?? opts.knownServer ?? {
            id: code,
            code,
            name: `Room ${code}`,
            hostName: 'Host',
            playerCount: players.length + 1,
            maxPlayers: 8,
            hasPassword: roomHasPassword,
            createdAt: Date.now(),
            brokerUrl,
            source: 'global',
          },
          players,
        });
        return;
      }

      if (msg.type === 'error' && topic === directTopic) {
        window.clearTimeout(joinTimeout);
        if (msg.code === 'BAD_PASSWORD' && this.callbacks.onPasswordRequired) {
          this.disconnect();
          this.callbacks.onPasswordRequired(code, probedServer, 'Incorrect password.');
        } else {
          this.disconnect();
          this.callbacks.onError(
            typeof msg.message === 'string' ? msg.message : 'Unable to join room.',
          );
        }
        return;
      }

      if (!joinedDone) return;

      if (msg.type === 'player:joined' && msg.player) {
        const player = msg.player as RemotePlayerState;
        if (!player.id || player.id === this.relayGuestId) return;
        if (this.guestKnownPlayers.has(player.id)) return;
        this.guestKnownPlayers.set(player.id, player);
        this.callbacks.onPlayerJoined(player);
      } else if (msg.type === 'player:state' && typeof msg.playerId === 'string') {
        if (msg.playerId === this.relayGuestId) return;
        this.callbacks.onPlayerState({
          id: msg.playerId,
          x: clampFinite(msg.x, -500, 500, 0),
          y: clampFinite(msg.y, -10, 100, 0),
          z: clampFinite(msg.z, -500, 500, 10),
          yaw: clampFinite(msg.yaw, -1000, 1000, 0),
          pitch: clampFinite(msg.pitch, -2, 2, 0),
          localForward: clampFinite(msg.localForward, -3, 3, 0),
          localRight: clampFinite(msg.localRight, -3, 3, 0),
          moveSpeedNorm: clampFinite(msg.moveSpeedNorm, 0, 3, 0),
          grounded: Boolean(msg.grounded),
          isSwinging: Boolean(msg.isSwinging),
          emoteId: sanitizeEmoteId(msg.emoteId),
          emoteLoop: Boolean(msg.emoteLoop),
        });
      } else if (msg.type === 'player:skin' && typeof msg.playerId === 'string') {
        if (msg.playerId === this.relayGuestId) return;
        this.callbacks.onPlayerSkin({
          id: msg.playerId,
          isSlimArms: Boolean(msg.isSlimArms),
          skinDataUrl: sanitizeSkinDataUrl(msg.skinDataUrl),
        });
      } else if (msg.type === 'player:left' && typeof msg.playerId === 'string') {
        if (this.guestKnownPlayers.delete(msg.playerId)) {
          this.callbacks.onPlayerLeft(msg.playerId);
        }
      } else if (msg.type === 'chat:message' && typeof msg.text === 'string') {
        const cleanedText = sanitizeText(msg.text, 200, '');
        if (!cleanedText) return;
        const chatEvent: ChatMessageEvent = {
          id: typeof msg.id === 'string' ? msg.id : `${Date.now()}_${randomHex(3)}`,
          senderId: typeof msg.senderId === 'string' ? msg.senderId : 'unknown',
          senderName: sanitizeText(msg.senderName, 24, 'Player'),
          text: cleanedText,
          timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
        };
        if (this.recordSeenChat(chatEvent.id)) {
          this.callbacks.onChatMessage?.(chatEvent);
        }
      } else if (msg.type === 'chat:muted' && topic === directTopic) {
        const rem = typeof msg.remainingSec === 'number' ? msg.remainingSec : 15;
        this.callbacks.onChatMuted?.(rem);
      }
    });

    client.on('close', () => {
      window.clearTimeout(joinTimeout);
      if (!this.closed && this.relayMode === 'guest') {
        this.closed = true;
        this.clearTimers();
        this.callbacks.onClose();
      }
    });

    client.on('error', () => {
      window.clearTimeout(joinTimeout);
      if (!this.closed && this.relayMode === 'guest') {
        this.disconnect();
        this.callbacks.onError('Lost connection to multiplayer relay.');
      }
    });

    // Send hello with Last Will for clean automatic guest removal if browser tab closes unexpectedly
    client.publish(
      roomHostTopic(code),
      JSON.stringify({
        type: 'hello',
        guestId,
        pwProof,
        player: {
          name: this.selfState?.name ?? 'Player',
          x: this.selfState?.x ?? 0,
          y: this.selfState?.y ?? 0,
          z: this.selfState?.z ?? 10,
          yaw: this.selfState?.yaw ?? 0,
          pitch: this.selfState?.pitch ?? -0.05,
          isSlimArms: this.selfState?.isSlimArms ?? false,
          skinDataUrl: this.selfState?.skinDataUrl ?? null,
        },
      }),
      { qos: 1 },
    );
  }

  private raceProbeBrokers(
    code: string,
    guestId: string,
    brokers: string[],
  ): Promise<{
    client: MqttClient;
    brokerUrl: string;
    probeReply: Record<string, unknown>;
  } | null> {
    return new Promise((resolve) => {
      let resolved = false;
      let pending = brokers.length;
      const activeClients: MqttClient[] = [];
      const directTopic = roomDirectTopic(code, guestId);

      const finish = (
        winner: { client: MqttClient; brokerUrl: string; probeReply: Record<string, unknown> } | null,
      ) => {
        if (resolved) return;
        resolved = true;
        window.clearTimeout(overallTimer);
        for (const c of activeClients) {
          if (winner && c === winner.client) continue;
          try {
            c.end(true);
          } catch {
            // ignore
          }
        }
        resolve(winner);
      };

      const overallTimer = window.setTimeout(() => {
        finish(null);
      }, 3000);

      for (const brokerUrl of brokers) {
        const failOne = () => {
          pending -= 1;
          if (pending <= 0) {
            finish(null);
          }
        };

        connectMqttClient(brokerUrl, {
          timeoutMs: 2500,
          will: {
            topic: roomHostTopic(code),
            payload: JSON.stringify({ type: 'leave', guestId }),
            qos: 0,
            retain: false,
          },
        })
          .then((client) => {
            if (resolved || this.closed) {
              client.end(true);
              return;
            }
            activeClients.push(client);

            const onProbeMessage = (topic: string, payload: Buffer | Uint8Array) => {
              if (resolved || this.closed || topic !== directTopic) return;
              try {
                const msg = JSON.parse(payload.toString()) as Record<string, unknown>;
                if (msg.type === 'probe:ok') {
                  client.off('message', onProbeMessage);
                  finish({ client, brokerUrl, probeReply: msg });
                }
              } catch {
                // ignore invalid JSON
              }
            };

            client.on('message', onProbeMessage);
            client.subscribe(directTopic, { qos: 1 }, (err) => {
              if (err || resolved || this.closed) {
                failOne();
                return;
              }
              client.publish(
                roomHostTopic(code),
                JSON.stringify({ type: 'probe', guestId }),
                { qos: 1 },
              );
            });
          })
          .catch(() => {
            failOne();
          });
      }
    });
  }

  private connectLocalWs(server: PublicServerInfo, password: string): void {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const fallbackUrl = `${protocol}//${window.location.host}/ws`;
    const targetUrl = server.serverUrl || fallbackUrl;
    this.connectWsUrl(targetUrl, server, password);
  }

  private connectWsUrl(url: string, server: PublicServerInfo, password: string): void {
    let joinedReceived = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      void this.startGlobalRelayGuest({
        code: server.code,
        preferredBroker: server.brokerUrl,
        knownServer: server,
        password,
      });
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.closed) {
        ws.close();
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'join',
          roomId: server.id,
          password,
          playerName: this.selfState?.name ?? 'Player',
          x: this.selfState?.x ?? 0,
          y: this.selfState?.y ?? 0,
          z: this.selfState?.z ?? 10,
          yaw: this.selfState?.yaw ?? 0,
          pitch: this.selfState?.pitch ?? -0.05,
          isSlimArms: this.selfState?.isSlimArms ?? false,
          skinDataUrl: this.selfState?.skinDataUrl ?? null,
        }),
      );
    };

    ws.onmessage = (event) => {
      if (this.closed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'joined') {
        joinedReceived = true;
        const selfId = String(msg.playerId);
        if (this.selfState) this.selfState.id = selfId;
        const players = Array.isArray(msg.players) ? (msg.players as RemotePlayerState[]) : [];
        this.callbacks.onJoined({
          playerId: selfId,
          server: (msg.server as PublicServerInfo) ?? server,
          players,
        });
      } else if (msg.type === 'player:joined' && msg.player) {
        this.callbacks.onPlayerJoined(msg.player as RemotePlayerState);
      } else if (msg.type === 'player:state' && typeof msg.playerId === 'string') {
        this.callbacks.onPlayerState({
          id: msg.playerId,
          x: msg.x as number,
          y: msg.y as number,
          z: msg.z as number,
          yaw: msg.yaw as number,
          pitch: msg.pitch as number,
          localForward: msg.localForward as number,
          localRight: msg.localRight as number,
          moveSpeedNorm: msg.moveSpeedNorm as number,
          grounded: Boolean(msg.grounded),
          isSwinging: Boolean(msg.isSwinging),
          emoteId: typeof msg.emoteId === 'string' ? msg.emoteId : null,
          emoteLoop: Boolean(msg.emoteLoop),
        });
      } else if (msg.type === 'player:skin' && typeof msg.playerId === 'string') {
        this.callbacks.onPlayerSkin({
          id: msg.playerId,
          isSlimArms: Boolean(msg.isSlimArms),
          skinDataUrl: typeof msg.skinDataUrl === 'string' ? msg.skinDataUrl : null,
        });
      } else if (msg.type === 'player:left' && typeof msg.playerId === 'string') {
        const pName = typeof msg.playerName === 'string' ? msg.playerName : undefined;
        this.callbacks.onPlayerLeft(msg.playerId, pName);
      } else if (msg.type === 'chat:message' && typeof msg.text === 'string') {
        const chatEvent: ChatMessageEvent = {
          id: typeof msg.id === 'string' ? msg.id : `${Date.now()}_${randomHex(3)}`,
          senderId: typeof msg.senderId === 'string' ? msg.senderId : 'unknown',
          senderName: sanitizeText(msg.senderName, 24, 'Player'),
          text: sanitizeText(msg.text, 200, ''),
          timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
        };
        if (chatEvent.text && this.recordSeenChat(chatEvent.id)) {
          this.callbacks.onChatMessage?.(chatEvent);
        }
      } else if (msg.type === 'chat:muted') {
        const rem = typeof msg.remainingSec === 'number' ? msg.remainingSec : 15;
        this.callbacks.onChatMuted?.(rem);
      } else if (msg.type === 'error') {
        if (msg.code === 'BAD_PASSWORD' && this.callbacks.onPasswordRequired) {
          this.disconnect();
          this.callbacks.onPasswordRequired(server.code, server, 'Incorrect password.');
        } else {
          this.disconnect();
          this.callbacks.onError(
            typeof msg.message === 'string' ? msg.message : 'Connection error.',
          );
        }
      }
    };

    ws.onerror = () => {
      if (this.closed) return;
      if (!joinedReceived) {
        this.ws = null;
        void this.startGlobalRelayGuest({
          code: server.code,
          preferredBroker: server.brokerUrl,
          knownServer: server,
          password,
        });
        return;
      }
      this.callbacks.onError('Lost connection to server.');
    };

    ws.onclose = () => {
      if (!this.closed) {
        if (!joinedReceived) {
          this.ws = null;
          void this.startGlobalRelayGuest({
            code: server.code,
            preferredBroker: server.brokerUrl,
            knownServer: server,
            password,
          });
          return;
        }
        this.closed = true;
        this.callbacks.onClose();
      }
    };
  }

  private recordSeenChat(id: string): boolean {
    if (this.seenChatIds.has(id)) return false;
    this.seenChatIds.add(id);
    if (this.seenChatIds.size > 250) {
      const first = this.seenChatIds.values().next().value;
      if (first) this.seenChatIds.delete(first);
    }
    return true;
  }

  private installPageHideCleanup(fn: () => void): void {
    this.removePageHideCleanup();
    this.pageHideHandler = fn;
    window.addEventListener('pagehide', fn);
    window.addEventListener('beforeunload', fn);
  }

  private removePageHideCleanup(): void {
    if (this.pageHideHandler) {
      window.removeEventListener('pagehide', this.pageHideHandler);
      window.removeEventListener('beforeunload', this.pageHideHandler);
      this.pageHideHandler = null;
    }
  }

  private clearTimers(): void {
    if (this.dirHeartbeatTimer !== null) {
      window.clearInterval(this.dirHeartbeatTimer);
      this.dirHeartbeatTimer = null;
    }
    if (this.staleCheckTimer !== null) {
      window.clearInterval(this.staleCheckTimer);
      this.staleCheckTimer = null;
    }
    this.removePageHideCleanup();
  }

  sendState(state: LocalPlayerStatePayload): void {
    if (this.closed) return;
    if (this.selfState) {
      Object.assign(this.selfState, state);
    }

    if (this.relayClient?.connected && this.relayRoomCode) {
      if (this.relayMode === 'host') {
        this.publishBroadcast({
          type: 'player:state',
          playerId: 'host',
          ...state,
        }, 0);
      } else if (this.relayMode === 'guest') {
        this.relayClient.publish(
          roomHostTopic(this.relayRoomCode),
          JSON.stringify({
            type: 'state',
            guestId: this.relayGuestId,
            ...state,
          }),
          { qos: 0 },
        );
      }
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'state', ...state }));
    }
  }

  sendSkin(isSlimArms: boolean, skinDataUrl: string | null): void {
    if (this.closed) return;
    const cleanSkin = sanitizeSkinDataUrl(skinDataUrl);
    if (this.selfState) {
      this.selfState.isSlimArms = isSlimArms;
      this.selfState.skinDataUrl = cleanSkin;
    }

    if (this.relayClient?.connected && this.relayRoomCode) {
      if (this.relayMode === 'host') {
        this.publishBroadcast(
          {
            type: 'player:skin',
            playerId: 'host',
            isSlimArms,
            skinDataUrl: cleanSkin,
          },
          1,
        );
      } else if (this.relayMode === 'guest') {
        this.relayClient.publish(
          roomHostTopic(this.relayRoomCode),
          JSON.stringify({
            type: 'skin',
            guestId: this.relayGuestId,
            isSlimArms,
            skinDataUrl: cleanSkin,
          }),
          { qos: 1 },
        );
      }
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'skin', isSlimArms, skinDataUrl: cleanSkin }));
    }
  }

  sendChat(text: string): void {
    if (this.closed) return;
    const cleaned = sanitizeText(text, 200, '');
    if (!cleaned) return;

    if (this.relayClient?.connected && this.relayRoomCode) {
      if (this.relayMode === 'host') {
        const now = Date.now();
        const chatEvent: ChatMessageEvent = {
          id: `m_${now}_${randomHex(4)}`,
          senderId: 'host',
          senderName: this.selfState?.name ?? 'Player',
          text: cleaned,
          timestamp: now,
        };
        this.recordSeenChat(chatEvent.id);
        this.callbacks.onChatMessage?.(chatEvent);
        this.publishBroadcast({ type: 'chat:message', ...chatEvent }, 1);
      } else if (this.relayMode === 'guest') {
        this.relayClient.publish(
          roomHostTopic(this.relayRoomCode),
          JSON.stringify({
            type: 'chat',
            guestId: this.relayGuestId,
            text: cleaned,
          }),
          { qos: 1 },
        );
      }
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat', text: cleaned }));
    }
  }

  disconnect(): void {
    this.closed = true;
    this.clearTimers();

    if (this.relayClient) {
      const client = this.relayClient;
      const mode = this.relayMode;
      const code = this.relayRoomCode;
      const guestId = this.relayGuestId;
      const hosted = this.hostedServer;
      this.relayClient = null;
      this.relayMode = 'none';

      if (mode === 'host' && hosted && auth.currentUser?.uid === hosted.ownerUid) {
        const docId = sanitizeFirestoreId(hosted.id);
        if (docId.length >= 4) {
          updateDoc(doc(db, 'servers', docId), {
            hostOnline: false,
            playerCount: 0,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }

      try {
        if (client.connected && code) {
          if (mode === 'host') {
            client.publish(dirTopic(code), '', { qos: 1, retain: true });
            client.publish(roomBroadcastTopic(code), JSON.stringify({ type: 'room:closed' }), {
              qos: 0,
            });
          } else if (mode === 'guest' && guestId) {
            client.publish(
              roomHostTopic(code),
              JSON.stringify({ type: 'leave', guestId }),
              { qos: 0 },
            );
          }
        }
        client.end(false, {}, () => {
          // closed cleanly
        });
        window.setTimeout(() => {
          try {
            client.end(true);
          } catch {
            // ignore
          }
        }, 250);
      } catch {
        // ignore close errors
      }
    }

    this.hostGuests.clear();
    this.guestKnownPlayers.clear();
    this.hostedServer = null;
    this.hostPwSalt = '';
    this.hostPwHash = '';
    this.relayRoomCode = '';
    this.relayGuestId = '';
    this.relayBrokerUrl = '';

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
