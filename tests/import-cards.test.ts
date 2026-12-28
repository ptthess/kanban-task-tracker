import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardsFromCsv, cardsFromJson } from '../src/import-cards.ts';
import type { Ticket } from '../src/types.ts';

const CSV_HEADER = 'Card Name,Card Description,Labels,Due Date,List Name\n';

test('CSV cells may hold commas, quotes and line breaks', () => {
  const csv = `${CSV_HEADER}"One, two","He said ""hi""\r\nand left",Bug (red),2026-09-01T10:00:00Z,In Progress\r\nLast,,,,\r\n`;
  const [first, last, ...rest] = cardsFromCsv(csv, 'b1', []);
  assert.equal(first.title, 'One, two');
  assert.equal(first.description, 'He said "hi"\r\nand left');
  assert.equal(first.category, 'Bug');
  assert.equal(first.column, 'in-progress');
  assert.equal(first.dueDate, '2026-09-01T10:00:00.000Z');
  assert.equal(last.title, 'Last');
  assert.equal(last.column, 'ideas');
  assert.deepEqual(rest, []);
});

test('CSV import skips titles already on the board', () => {
  const existing = cardsFromCsv(`${CSV_HEADER}One,,,,Done\n`, 'b1', []);
  const cards = cardsFromCsv(`${CSV_HEADER}ONE,,,,Done\nTwo,,,,Done\n`, 'b1', existing);
  assert.deepEqual(cards.map((c) => c.title), ['Two']);
});

test('a JSON export goes back into its own board unchanged, and only once', () => {
  const card: Ticket = {
    id: 'a1',
    boardId: 'b1',
    title: 'One',
    description: 'Text',
    category: 'Bug',
    dueDate: null,
    column: 'done',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-02T00:00:00.000Z'
  };
  assert.deepEqual(cardsFromJson({ tickets: [card] }, 'b1', []), [card]);
  assert.deepEqual(cardsFromJson({ tickets: [card] }, 'b1', [card]), []);
});

test('cards from another board get their own id, so the originals stay where they are', () => {
  const file = { tickets: [{ id: 'a1', boardId: 'b1', title: 'One' }] };
  const copies = cardsFromJson(file, 'b2', [])!;
  assert.equal(copies.length, 1);
  assert.notEqual(copies[0].id, 'a1');
  assert.equal(copies[0].boardId, 'b2');
  assert.deepEqual(cardsFromJson(file, 'b2', copies), [], 'a second import adds nothing');
  assert.deepEqual(
    cardsFromJson({ tickets: copies }, 'b1', [{ ...copies[0], id: 'a1' }]),
    [],
    'a copy does not come back next to its original'
  );
});

test('JSON import repairs values the app cannot use', () => {
  const [card] = cardsFromJson([{ title: 5, column: 'nowhere', dueDate: 'soon', category: {} }], 'b1', [])!;
  assert.ok(card.id);
  assert.equal(card.title, '5');
  assert.equal(card.column, 'ideas');
  assert.equal(card.dueDate, null);
  assert.equal(card.category, 'Task');
  assert.ok(!isNaN(Date.parse(card.createdAt)));
});

test('JSON that holds no list of cards is refused', () => {
  for (const data of [null, 5, 'text', {}, { tickets: {} }]) {
    assert.equal(cardsFromJson(data, 'b1', []), null);
  }
});
