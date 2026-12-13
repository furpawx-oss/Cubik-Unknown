import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRagdollLieSide, computeGroundCollisionLift } from './standUpCollisionMath';

test('classifies prone, supine, and lateral ragdoll lying orientations accurately', () => {
  assert.equal(classifyRagdollLieSide(-0.85, 0.05), 'face_down');
  assert.equal(classifyRagdollLieSide(0.85, -0.05), 'face_up');
  assert.equal(classifyRagdollLieSide(0.15, 0.92), 'side_right');
  assert.equal(classifyRagdollLieSide(-0.2, -0.88), 'side_left');
});

test('lifts body pivot strictly when any extremity penetrates ground plane', () => {
  assert.equal(computeGroundCollisionLift(0.12, 0), 0);
  const lift = computeGroundCollisionLift(-0.18, 0, 0.004);
  assert.ok(Math.abs(lift - 0.184) < 1e-6);
});
