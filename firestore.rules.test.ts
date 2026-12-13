/**
 * Firestore Security Rules Verification Matrix (Dirty Dozen Adversarial Suite)
 * Run against Firebase Emulator Suite (`@firebase/rules-unit-testing`) when emulator is available.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: 'users' | 'players' | 'servers';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on /users/{victim_uid} create',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'victim_uid', email: 'v@example.com', displayName: 'Victim', photoURL: '' },
  },
  {
    id: 2,
    name: 'Unverified Email on /players create',
    collection: 'players',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', displayName: 'Attacker', online: true, status: 'lobby' },
  },
  {
    id: 3,
    name: 'PII Cross-Read on /users/victim_uid',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Blanket list on /users',
    collection: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field isAdmin on /players create',
    collection: 'players',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', displayName: 'A', photoURL: '', online: true, status: 'lobby', activeServerCode: '', isAdmin: true },
  },
  {
    id: 6,
    name: 'Presence spoofing update on /players/victim_uid',
    collection: 'players',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { displayName: 'Hacked' },
  },
  {
    id: 7,
    name: 'Client timestamp forgery on /servers create',
    collection: 'servers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'srv1', code: 'ABC123', name: 'Room', createdAt: '1999-01-01T00:00:00Z' },
  },
  {
    id: 8,
    name: 'Server ownerUid hijack on /servers create',
    collection: 'servers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'srv2', code: 'XYZ789', ownerUid: 'victim_uid' },
  },
  {
    id: 9,
    name: 'Unauthorized server deletion by non-owner',
    collection: 'servers',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerUid / createdAt mutation on /servers update',
    collection: 'servers',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerUid: 'other_uid' },
  },
  {
    id: 11,
    name: 'Oversized name / invalid maxPlayers on /servers create',
    collection: 'servers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'srv3', code: 'BIG999', name: 'X'.repeat(500), maxPlayers: 999 },
  },
  {
    id: 12,
    name: 'Unconstrained list query on /players without online == true',
    collection: 'players',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
];

// Static structural verification when executed directly with tsx
if (fs.existsSync(RULES_PATH)) {
  const rulesText = fs.readFileSync(RULES_PATH, 'utf8');
  assert.ok(rulesText.includes("rules_version = '2';"));
  assert.ok(rulesText.includes('match /{document=**}'));
  assert.ok(rulesText.includes('email_verified == true'));
  assert.ok(rulesText.includes('isValidUser('));
  assert.ok(rulesText.includes('isValidPlayer('));
  assert.ok(rulesText.includes('isValidServer('));
  assert.equal(DIRTY_DOZEN_CASES.length, 12);
}
