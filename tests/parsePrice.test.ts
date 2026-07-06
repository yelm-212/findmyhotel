import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatPrice, parsePrice } from '../src/utils/parsePrice.js';

test('parses US-formatted prices', () => {
  assert.equal(parsePrice('$1,234.56'), 1234.56);
  assert.equal(parsePrice('USD 99'), 99);
  assert.equal(parsePrice('1,234'), 1234);
  assert.equal(parsePrice('12.50'), 12.5);
});

test('parses EU-formatted prices', () => {
  assert.equal(parsePrice('1.234,56 €'), 1234.56);
  assert.equal(parsePrice('2.500'), 2500); // dot as thousands separator
  assert.equal(parsePrice('99,5'), 99.5); // comma as decimal
  assert.equal(parsePrice('1.234.567'), 1234567);
});

test('parses space-separated thousands (FR/KR style)', () => {
  assert.equal(parsePrice('1 234 567'), 1234567);
  assert.equal(parsePrice('1 234,50'), 1234.5);
});

test('parses currency symbols and codes', () => {
  assert.equal(parsePrice('₩150,000'), 150000);
  assert.equal(parsePrice('£89.99'), 89.99);
  assert.equal(parsePrice('¥12,800'), 12800);
  assert.equal(parsePrice('₹4,999'), 4999);
});

test('returns null when there is no number', () => {
  assert.equal(parsePrice('Sold out'), null);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice(null), null);
  assert.equal(parsePrice(undefined), null);
  assert.equal(parsePrice('   '), null);
});

test('extracts price from surrounding text', () => {
  assert.equal(parsePrice('Total: $1,499.00 per night'), 1499);
  assert.equal(parsePrice('from ₩89,000'), 89000);
});

test('formatPrice renders values and currency', () => {
  assert.equal(formatPrice(1234.5, 'USD'), 'USD 1,234.5');
  assert.equal(formatPrice(150000, '₩'), '₩ 150,000');
  assert.equal(formatPrice(null, 'USD'), 'N/A');
  assert.equal(formatPrice(42), '42');
});
