import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRemoveServer,
  filterServerDirectory,
  HOST_HEARTBEAT_STALE_MS,
  isServerHostOnline,
  mergeServerDirectories,
  PublicServerRecord,
} from './serverDirectoryLogic';

function makeServer(overrides: Partial<PublicServerRecord> = {}): PublicServerRecord {
  return {
    id: 'srv_1',
    code: 'ABC123',
    name: 'Test Room',
    hostName: 'Host',
    playerCount: 1,
    maxPlayers: 8,
    hasPassword: false,
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

test('mergeServerDirectories preserves ownerId and ownerUid when MQTT directory omits them', () => {
  const now = 1_700_000_010_000;
  const firestoreRoom = makeServer({
    id: 'fs_doc_1',
    code: 'ROOM99',
    ownerUid: 'google_uid_123',
    ownerId: 'google_uid_123',
    hostOnline: true,
    lastHeartbeat: now - 2000,
    source: 'firestore',
  });
  const mqttRoom = makeServer({
    id: 'local_1',
    code: 'room99',
    ownerId: null,
    ownerUid: null,
    playerCount: 3,
    updatedAt: now,
    source: 'global',
  });

  const merged = mergeServerDirectories(
    {
      firestoreServers: [firestoreRoom],
      globalServers: [mqttRoom],
    },
    now,
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'fs_doc_1');
  assert.equal(merged[0].ownerUid, 'google_uid_123');
  assert.equal(merged[0].ownerId, 'google_uid_123');
  assert.equal(merged[0].playerCount, 3);
  assert.equal(merged[0].hostOnline, true);
});

test('canRemoveServer detects ownership via Google UID or local hostClientId', () => {
  const srv = makeServer({ ownerUid: 'uid_abc', ownerId: 'host_xyz' });
  assert.equal(canRemoveServer(srv, 'uid_abc', 'other_client'), true);
  assert.equal(canRemoveServer(srv, 'other_uid', 'host_xyz'), true);
  assert.equal(canRemoveServer(srv, 'other_uid', 'other_client'), false);
  assert.equal(canRemoveServer(makeServer({ ownerId: null, ownerUid: null }), null, null), false);
});

test('isServerHostOnline detects explicit offline and stale heartbeats accurately', () => {
  const now = 1_700_000_100_000;
  assert.equal(
    isServerHostOnline(makeServer({ hostOnline: false, lastHeartbeat: now - 100 }), now),
    false,
  );
  assert.equal(
    isServerHostOnline(makeServer({ hostOnline: true, lastHeartbeat: now - 5000 }), now),
    true,
  );
  assert.equal(
    isServerHostOnline(
      makeServer({ hostOnline: true, lastHeartbeat: now - (HOST_HEARTBEAT_STALE_MS + 1000) }),
      now,
    ),
    false,
  );
});

test('filterServerDirectory filters by privacy and search query', () => {
  const list = [
    makeServer({ id: '1', code: 'PUB001', name: 'Open Arena', hasPassword: false }),
    makeServer({ id: '2', code: 'PRV002', name: 'Secret Club', hasPassword: true }),
  ];

  assert.equal(filterServerDirectory(list, 'all', '').length, 2);
  assert.equal(filterServerDirectory(list, 'public', '').map((s) => s.code).join(','), 'PUB001');
  assert.equal(filterServerDirectory(list, 'private', '').map((s) => s.code).join(','), 'PRV002');
  assert.equal(filterServerDirectory(list, 'all', 'secret').length, 1);
  assert.equal(filterServerDirectory(list, 'all', 'PUB001').length, 1);
});
