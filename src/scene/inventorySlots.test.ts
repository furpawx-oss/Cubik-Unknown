import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addItemToGenericSlots,
  createInitialInventorySlots,
  moveOrSwapGenericSlots,
  removeItemAtGenericSlot,
  removeOneKindFromGenericSlots,
} from './inventorySlots';

test('dropping an item leaves slot purely null with no ghost binding', () => {
  let slots = createInitialInventorySlots(['mina', 'faca', 'turret']);
  assert.equal(slots[1], 'faca');

  const res = removeItemAtGenericSlot(slots, 1);
  slots = res.slots;
  assert.equal(res.removed, 'faca');
  assert.equal(slots[1], null);

  // Picking up a different item fills the first free slot (slot 1), proving slots are generic
  const picked = addItemToGenericSlots(slots, 'sonar');
  assert.equal(picked.placedIndex, 1);
  assert.equal(picked.slots[1], 'sonar');
});

test('moveOrSwapGenericSlots relocates and swaps items freely across any slot', () => {
  const slots = createInitialInventorySlots(['faca', null, 'mina']);
  const movedToEmpty = moveOrSwapGenericSlots(slots, 0, 1);
  assert.deepEqual(movedToEmpty.slice(0, 3), [null, 'faca', 'mina']);

  const swapped = moveOrSwapGenericSlots(movedToEmpty, 1, 2);
  assert.deepEqual(swapped.slice(0, 3), [null, 'mina', 'faca']);
});

test('removeOneKindFromGenericSlots clears only one instance cleanly', () => {
  const slots = createInitialInventorySlots(['bandagem', 'mina', 'bandagem']);
  const res = removeOneKindFromGenericSlots(slots, 'bandagem', 2);
  assert.equal(res.removedIndex, 2);
  assert.equal(res.slots[0], 'bandagem');
  assert.equal(res.slots[2], null);
});
