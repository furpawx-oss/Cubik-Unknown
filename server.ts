import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import mqtt from 'mqtt';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const RELAY_NS = 'cubik-v2-3a8125ac';

export interface PublicServerInfo {
  id: string;
  code: string;
  name: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  createdAt: number;
  ownerId?: string | null;
  ownerUid?: string | null;
  hostOnline?: boolean;
  lastHeartbeat?: number;
  serverUrl?: string;
  brokerUrl?: string;
}

interface PlayerState {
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

interface RoomRecord {
  id: string;
  code: string;
  name: string;
  hostName: string;
  ownerId: string | null;
  ownerUid: string | null;
  maxPlayers: number;
  hasPassword: boolean;
  passwordSalt: string | null;
  passwordHash: string | null;
  createdAt: number;
  lastActivityAt: number;
  hadFirstPlayer: boolean;
  serverUrl?: string;
  players: Map<
    string,
    {
      ws: WebSocket;
      state: PlayerState;
      chatTimes: number[];
      chatMutedUntil: number;
      lastChatText: string;
      lastChatTime: number;
      repeatCount: number;
    }
  >;
}

const rooms = new Map<string, RoomRecord>();

// Connect to Global MQTT directory broker to announce rooms cross-instance & cross-network
let serverMqttClient: mqtt.MqttClient | null = null;
try {
  serverMqttClient = mqtt.connect('mqtt://broker.emqx.io:1883', {
    clientId: `cubik_srv_${crypto.randomBytes(4).toString('hex')}`,
    keepalive: 30,
    connectTimeout: 5000,
    reconnectPeriod: 5000,
  });
  serverMqttClient.on('connect', () => {
    publishAllRoomsToDirectory();
  });
  serverMqttClient.on('error', () => {
    // Silent auto-reconnect handled by MQTT client
  });
} catch {
  // Ignore MQTT init errors
}

function publishRoomToDirectory(room: RoomRecord): void {
  if (!serverMqttClient || !serverMqttClient.connected) return;
  const topic = `${RELAY_NS}/dir/${room.code}`;
  const now = Date.now();
  const info = {
    id: room.id,
    code: room.code,
    name: room.name,
    hostName: room.hostName,
    ownerId: room.ownerId,
    ownerUid: room.ownerUid,
    hostOnline: room.players.size > 0,
    playerCount: room.players.size,
    maxPlayers: room.maxPlayers,
    hasPassword: room.hasPassword,
    pwSalt: room.passwordSalt,
    createdAt: room.createdAt,
    updatedAt: now,
    serverUrl: room.serverUrl,
    brokerUrl: 'wss://broker.emqx.io:8084/mqtt',
  };
  serverMqttClient.publish(topic, JSON.stringify(info), { qos: 1, retain: true });
}

function unpublishRoomFromDirectory(code: string): void {
  if (!serverMqttClient || !serverMqttClient.connected) return;
  const topic = `${RELAY_NS}/dir/${code}`;
  serverMqttClient.publish(topic, '', { qos: 1, retain: true });
}

function publishAllRoomsToDirectory(): void {
  for (const room of rooms.values()) {
    publishRoomToDirectory(room);
  }
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function sanitizeText(input: unknown, maxLen: number, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeOwnerId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned.length >= 4 ? cleaned : null;
}

function sanitizeSkinDataUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  if (input.length > 32768) return null;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(input)) return null;
  return input;
}

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function buildServerWsUrl(req?: express.Request): string | undefined {
  if (!req) return undefined;
  const host = req.get('host') || `localhost:${PORT}`;
  const isHttps = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https';
  return `${isHttps ? 'wss' : 'ws'}://${host}/ws`;
}

function toPublicServerInfo(room: RoomRecord, req?: express.Request): PublicServerInfo {
  const serverUrl = room.serverUrl || buildServerWsUrl(req);
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    hostName: room.hostName,
    playerCount: room.players.size,
    maxPlayers: room.maxPlayers,
    hasPassword: room.hasPassword,
    createdAt: room.createdAt,
    lastHeartbeat: room.lastActivityAt,
    hostOnline: room.players.size > 0,
    ownerId: room.ownerId,
    ownerUid: room.ownerUid,
    serverUrl,
    brokerUrl: 'wss://broker.emqx.io:8084/mqtt',
  };
}

function broadcastToRoom(room: RoomRecord, payload: unknown, excludePlayerId?: string): void {
  const serialized = JSON.stringify(payload);
  for (const [playerId, client] of room.players.entries()) {
    if (playerId === excludePlayerId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function pruneIdleRooms(): void {
  const now = Date.now();
  for (const [roomId, room] of rooms.entries()) {
    const emptyTooLong = room.players.size === 0 && now - room.lastActivityAt > 10 * 60 * 1000;
    const expiredMaxAge = now - room.createdAt > 12 * 60 * 60 * 1000;
    if (emptyTooLong || expiredMaxAge) {
      unpublishRoomFromDirectory(room.code);
      rooms.delete(roomId);
    }
  }
}

// Keep rooms announced in the global directory
setInterval(() => {
  pruneIdleRooms();
  publishAllRoomsToDirectory();
}, 6000);

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  // Allow cross-origin requests so players joining from ais-pre or other domains never get blocked
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-owner-id');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // List active multiplayer servers
  app.get('/api/servers', (req, res) => {
    pruneIdleRooms();
    const list = Array.from(rooms.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => toPublicServerInfo(r, req));
    res.json({ servers: list });
  });

  // Lookup server by 6-char room code
  app.get('/api/servers/by-code/:code', (req, res) => {
    pruneIdleRooms();
    const targetCode = String(req.params.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    for (const room of rooms.values()) {
      if (room.code === targetCode) {
        res.json({ server: toPublicServerInfo(room, req) });
        return;
      }
    }
    res.status(404).json({ error: 'Server code not found on this server.' });
  });

  // Create/host a new server room (max 1 active hosted room per ownerId)
  app.post('/api/servers', (req, res) => {
    pruneIdleRooms();
    if (rooms.size >= 50) {
      res.status(429).json({ error: 'Server directory is full. Please try again later.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const ownerUid = sanitizeOwnerId(body.ownerUid);
    const ownerId = sanitizeOwnerId(body.ownerId) ?? ownerUid;

    if (ownerId || ownerUid) {
      for (const existingRoom of rooms.values()) {
        if (
          (ownerUid && (existingRoom.ownerUid === ownerUid || existingRoom.ownerId === ownerUid)) ||
          (ownerId && existingRoom.ownerId === ownerId)
        ) {
          res.status(409).json({
            error: 'You already have an active host. Close it before hosting another server.',
            activeServer: toPublicServerInfo(existingRoom, req),
          });
          return;
        }
      }
    }

    const name = sanitizeText(body.name, 40, '');
    if (!name) {
      res.status(400).json({ error: 'Server name is required.' });
      return;
    }

    const hostName = sanitizeText(body.hostName, 24, 'Player');
    const rawMax = typeof body.maxPlayers === 'number' ? Math.round(body.maxPlayers) : 8;
    const maxPlayers = Math.min(16, Math.max(2, Number.isFinite(rawMax) ? rawMax : 8));
    const rawPassword = typeof body.password === 'string' ? body.password.slice(0, 64) : '';
    const hasPassword = rawPassword.length > 0;
    const passwordSalt = hasPassword ? crypto.randomBytes(16).toString('hex') : null;
    const passwordHash =
      hasPassword && passwordSalt ? hashPassword(rawPassword, passwordSalt) : null;

    const requestedCode =
      typeof body.code === 'string'
        ? body.code
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 6)
        : '';
    const code = requestedCode.length === 6 ? requestedCode : generateRoomCode();
    const id = crypto.randomBytes(6).toString('hex');
    const serverUrl = buildServerWsUrl(req);

    const now = Date.now();
    const room: RoomRecord = {
      id,
      code,
      name,
      hostName,
      ownerId,
      ownerUid,
      maxPlayers,
      hasPassword,
      passwordSalt,
      passwordHash,
      createdAt: now,
      lastActivityAt: now,
      hadFirstPlayer: false,
      serverUrl,
      players: new Map(),
    };
    rooms.set(id, room);
    publishRoomToDirectory(room);

    res.status(201).json({ server: toPublicServerInfo(room, req) });
  });

  // Close/delete an active hosted room owned by the requesting client (matches id or room code)
  app.delete('/api/servers/:id', (req, res) => {
    const key = String(req.params.id || '').trim();
    const cleanCode = key.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    let room = rooms.get(key);
    if (!room && cleanCode.length >= 4) {
      for (const candidate of rooms.values()) {
        if (candidate.code === cleanCode) {
          room = candidate;
          break;
        }
      }
    }
    if (!room) {
      if (cleanCode.length >= 4) {
        unpublishRoomFromDirectory(cleanCode);
      }
      res.json({ ok: true });
      return;
    }
    const requesterOwnerId = sanitizeOwnerId(
      req.headers['x-owner-id'] ?? req.query.ownerId ?? req.body?.ownerId,
    );
    const ownsRoom =
      (!room.ownerId && !room.ownerUid) ||
      (requesterOwnerId !== null &&
        (requesterOwnerId === room.ownerId || requesterOwnerId === room.ownerUid));
    if (!ownsRoom) {
      res.status(403).json({ error: 'You do not own this server room.' });
      return;
    }

    unpublishRoomFromDirectory(room.code);

    for (const client of room.players.values()) {
      try {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(JSON.stringify({ type: 'error', message: 'Host closed the server.' }));
          client.ws.close();
        }
      } catch {
        // ignore
      }
    }
    room.players.clear();
    rooms.delete(room.id);
    res.json({ ok: true });
  });

  // Verify password before opening WebSocket join
  app.post('/api/servers/:id/verify', (req, res) => {
    const room = rooms.get(req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Server no longer exists.' });
      return;
    }
    if (room.players.size >= room.maxPlayers) {
      res.status(409).json({ error: 'Server is full.' });
      return;
    }
    if (room.hasPassword && room.passwordSalt && room.passwordHash) {
      const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 64) : '';
      if (!verifyPassword(password, room.passwordSalt, room.passwordHash)) {
        res.status(403).json({ error: 'Incorrect password.' });
        return;
      }
    }
    res.json({ ok: true, server: toPublicServerInfo(room) });
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*splat', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // Intercept /@vite/client before Vite middleware so CSS/@react-refresh imports never open a dead HMR WebSocket
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay {}
export function createHotContext() {
  return {
    accept() {},
    prune() {},
    dispose() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      plugins: [
        {
          name: 'strip-vite-client-hmr-disabled',
          transformIndexHtml: {
            order: 'post',
            handler(html: string) {
              return html.replace(/<script[^>]*src="\/@vite\/client"[^>]*><\/script>\s*/gi, '');
            },
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);

  // Use noServer: true so only /ws upgrades are handled cleanly without interfering with other paths
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
  });

  server.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (reqPath === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  // Keep Cloud Run WebSocket connections alive with periodic ping frames
  const aliveMap = new WeakMap<WebSocket, boolean>();
  const pingTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (aliveMap.get(client) === false) {
        client.terminate();
        continue;
      }
      aliveMap.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 20000);

  wss.on('close', () => clearInterval(pingTimer));

  wss.on('connection', (ws) => {
    aliveMap.set(ws, true);
    ws.on('pong', () => {
      aliveMap.set(ws, true);
    });

    let joinedRoom: RoomRecord | null = null;
    let selfId: string | null = null;

    const leaveCurrentRoom = () => {
      if (!joinedRoom || !selfId) return;
      const room = joinedRoom;
      const pid = selfId;
      const clientEntry = room.players.get(pid);
      const playerName = clientEntry?.state.name || 'Player';
      room.players.delete(pid);
      room.lastActivityAt = Date.now();
      joinedRoom = null;
      selfId = null;

      // Keep room registered briefly for reconnection & directory
      broadcastToRoom(room, { type: 'player:left', playerId: pid, playerName });
      publishRoomToDirectory(room);
    };

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'join') {
        leaveCurrentRoom();

        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = rooms.get(roomId);
        if (!room) {
          ws.send(JSON.stringify({ type: 'error', code: 'NOT_FOUND', message: 'Server not found.' }));
          return;
        }
        if (room.players.size >= room.maxPlayers) {
          ws.send(JSON.stringify({ type: 'error', code: 'ROOM_FULL', message: 'Server is full.' }));
          return;
        }
        if (room.hasPassword && room.passwordSalt && room.passwordHash) {
          const pw = typeof msg.password === 'string' ? msg.password.slice(0, 64) : '';
          if (!verifyPassword(pw, room.passwordSalt, room.passwordHash)) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'BAD_PASSWORD',
                message: 'Incorrect password.',
              }),
            );
            return;
          }
        }

        const playerId = crypto.randomBytes(8).toString('hex');
        const state: PlayerState = {
          id: playerId,
          name: sanitizeText(msg.playerName, 24, 'Player'),
          x: clampFinite(msg.x, -500, 500, 0),
          y: clampFinite(msg.y, -10, 100, 0),
          z: clampFinite(msg.z, -500, 500, 10),
          yaw: clampFinite(msg.yaw, -100, 100, 0),
          pitch: clampFinite(msg.pitch, -2, 2, 0),
          localForward: 0,
          localRight: 0,
          moveSpeedNorm: 0,
          grounded: true,
          isSwinging: false,
          emoteId: null,
          emoteLoop: true,
          isSlimArms: Boolean(msg.isSlimArms),
          skinDataUrl: sanitizeSkinDataUrl(msg.skinDataUrl),
        };

        joinedRoom = room;
        selfId = playerId;
        room.hadFirstPlayer = true;
        room.lastActivityAt = Date.now();
        room.players.set(playerId, {
          ws,
          state,
          chatTimes: [],
          chatMutedUntil: 0,
          lastChatText: '',
          lastChatTime: 0,
          repeatCount: 0,
        });

        const existingPlayers = Array.from(room.players.values())
          .filter((p) => p.state.id !== playerId)
          .map((p) => p.state);

        ws.send(
          JSON.stringify({
            type: 'joined',
            playerId,
            server: toPublicServerInfo(room),
            players: existingPlayers,
          }),
        );

        broadcastToRoom(room, { type: 'player:joined', player: state }, playerId);
        publishRoomToDirectory(room);
        return;
      }

      if (!joinedRoom || !selfId) return;
      const entry = joinedRoom.players.get(selfId);
      if (!entry) return;

      if (msg.type === 'state') {
        const s = entry.state;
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
        s.emoteId = typeof msg.emoteId === 'string' ? msg.emoteId.slice(0, 40) : null;
        s.emoteLoop = Boolean(msg.emoteLoop);
        s.leftHandItem = typeof msg.leftHandItem === 'string' ? msg.leftHandItem.slice(0, 32) : null;
        s.rightHandItem = typeof msg.rightHandItem === 'string' ? msg.rightHandItem.slice(0, 32) : null;
        s.ragdollActive = Boolean(msg.ragdollActive);

        broadcastToRoom(
          joinedRoom,
          {
            type: 'player:state',
            playerId: selfId,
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
            leftHandItem: s.leftHandItem,
            rightHandItem: s.rightHandItem,
            ragdollActive: s.ragdollActive,
          },
          selfId,
        );
        return;
      }

      if (msg.type === 'skin') {
        entry.state.isSlimArms = Boolean(msg.isSlimArms);
        entry.state.skinDataUrl = sanitizeSkinDataUrl(msg.skinDataUrl);
        broadcastToRoom(
          joinedRoom,
          {
            type: 'player:skin',
            playerId: selfId,
            isSlimArms: entry.state.isSlimArms,
            skinDataUrl: entry.state.skinDataUrl,
          },
          selfId,
        );
        return;
      }

      if (msg.type === 'world:event' && msg.event && typeof msg.event === 'object') {
        broadcastToRoom(
          joinedRoom,
          {
            type: 'world:event',
            senderId: selfId,
            event: msg.event,
          },
          selfId,
        );
        return;
      }

      if (msg.type === 'chat') {
        const text = sanitizeText(msg.text, 200, '');
        if (!text) return;

        const now = Date.now();
        if (now < entry.chatMutedUntil) {
          ws.send(
            JSON.stringify({
              type: 'chat:muted',
              remainingSec: Math.max(1, Math.ceil((entry.chatMutedUntil - now) / 1000)),
            }),
          );
          return;
        }

        entry.chatTimes = entry.chatTimes.filter((t) => now - t < 4500);
        entry.chatTimes.push(now);

        if (text === entry.lastChatText && now - entry.lastChatTime < 10000) {
          entry.repeatCount += 1;
        } else {
          entry.lastChatText = text;
          entry.repeatCount = 1;
        }
        entry.lastChatTime = now;

        if (entry.chatTimes.length > 3 || entry.repeatCount >= 3) {
          entry.chatMutedUntil = now + 15000;
          entry.chatTimes = [];
          entry.repeatCount = 0;
          ws.send(JSON.stringify({ type: 'chat:muted', remainingSec: 15 }));
          return;
        }

        broadcastToRoom(joinedRoom, {
          type: 'chat:message',
          id: crypto.randomBytes(6).toString('hex'),
          senderId: selfId,
          senderName: entry.state.name,
          text,
          timestamp: now,
        });
        return;
      }

      if (msg.type === 'leave') {
        leaveCurrentRoom();
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cubik server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
