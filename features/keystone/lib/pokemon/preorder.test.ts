import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preorderOpen, setReleaseStatus } from './preorder';

const now = Date.parse('2026-12-06T12:00:00Z');

test('a pre-order stays open until its street date', () => {
  assert.equal(preorderOpen({ preorder: true, preorderReleaseDate: '2027-01-15T00:00:00.000Z' }, now), true);
  assert.equal(preorderOpen({ preorder: true, preorderReleaseDate: null }, now), true);
});

test('a pre-order is ordinary stock from its street date on', () => {
  assert.equal(preorderOpen({ preorder: true, preorderReleaseDate: '2026-11-06T00:00:00.000Z' }, now), false);
  assert.equal(preorderOpen({ preorder: true, preorderReleaseDate: new Date(now) }, now), false);
});

test('a variant that is not flagged is never a pre-order', () => {
  assert.equal(preorderOpen({ preorder: false, preorderReleaseDate: '2027-01-15T00:00:00.000Z' }, now), false);
  assert.equal(preorderOpen(null, now), false);
});

test('a set reads as released once its date has passed', () => {
  assert.equal(setReleaseStatus('preorder', '2026-11-06T00:00:00.000Z', now), 'released');
  assert.equal(setReleaseStatus('announced', '2026-11-06T00:00:00.000Z', now), 'released');
  assert.equal(setReleaseStatus('preorder', '2027-01-15T00:00:00.000Z', now), 'preorder');
  assert.equal(setReleaseStatus('preorder', null, now), 'preorder');
  assert.equal(setReleaseStatus('released', '2027-01-15T00:00:00.000Z', now), 'released');
});
