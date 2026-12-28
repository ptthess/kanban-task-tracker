import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDueInRange } from '../src/dates.ts';
import { groupHistory } from '../src/history.ts';
import type { Ticket } from '../src/types.ts';

// Behind UTC, where mixing up local and UTC days shows.
process.env.TZ = 'America/New_York';

const doneAt = (updatedAt: string, column = 'done') => ({ title: updatedAt, updatedAt, column }) as Ticket;

test('the date filter includes all of its first and last day', () => {
  const lateEvening = new Date(2026, 7, 15, 23, 30).toISOString();
  const midnight = new Date(2026, 7, 15).toISOString();
  for (const due of [lateEvening, midnight]) {
    assert.ok(isDueInRange(due, '2026-08-15', '2026-08-15'));
    assert.ok(isDueInRange(due, null, '2026-08-15'));
    assert.ok(!isDueInRange(due, '2026-08-16', null));
    assert.ok(!isDueInRange(due, null, '2026-08-14'));
  }
});

test('cards without a due date only show without a filter', () => {
  assert.ok(isDueInRange(null, null, null));
  assert.ok(!isDueInRange(null, '2026-08-15', null));
});

test('history groups done cards by local day, newest first', () => {
  const periods = groupHistory(
    [
      doneAt('2026-08-14T18:00:00Z'),
      doneAt('2026-08-16T02:00:00Z'),
      doneAt('2026-08-15T14:00:00Z'),
      doneAt('2026-08-15T14:00:00Z', 'backlog')
    ],
    'day'
  );
  assert.deepEqual(
    periods.map((p) => [p.label, p.tickets.map((t) => t.updatedAt)]),
    [
      ['Saturday, August 15, 2026', ['2026-08-16T02:00:00Z', '2026-08-15T14:00:00Z']],
      ['Friday, August 14, 2026', ['2026-08-14T18:00:00Z']]
    ]
  );
});

test('history weeks start on Sunday and do not merge across years', () => {
  const periods = groupHistory(
    [doneAt('2023-01-03T12:00:00Z'), doneAt('2023-12-31T17:00:00Z'), doneAt('2024-01-02T17:00:00Z')],
    'week'
  );
  assert.deepEqual(
    periods.map((p) => [p.label, p.tickets.length]),
    [
      ['Week of December 31, 2023', 2],
      ['Week of January 1, 2023', 1]
    ]
  );
});
