import assert from 'node:assert/strict';
import test from 'node:test';
import { bucketFor, overStatus, pointsFor } from '../../server/dist/cricket/predictions.js';

test('bucket boundaries and 10/3/0 scoring', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 36].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  assert.deepEqual(['0-5', '6-10', '11+'].map((bucket) => pointsFor(bucket, 5)), [10, 3, 0]);
  assert.deepEqual(['0-5', '6-10', '11+'].map((bucket) => pointsFor(bucket, 6)), [3, 10, 3]);
  assert.deepEqual(['0-5', '6-10', '11+'].map((bucket) => pointsFor(bucket, 11)), [0, 3, 10]);
});

test('overs open until their first delivery and close when the innings ends', () => {
  assert.equal(overStatus(undefined, 1, 1), 'open');
  const last = { innings: 3, over: 2, completed: false };
  assert.equal(overStatus(last, 2, 5), 'locked');
  assert.equal(overStatus(last, 3, 2), 'locked');
  assert.equal(overStatus(last, 3, 3), 'open');
  assert.equal(overStatus(last, 4, 1), 'open');
  assert.equal(overStatus(last, 5, 1), 'not-open');
  assert.equal(overStatus(last, 3, 6), 'not-open');
  assert.equal(overStatus({ ...last, completed: true }, 3, 3), 'locked');
});
