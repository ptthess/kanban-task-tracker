import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TicketSync } from '../src/ticket-sync.ts';
import type { Ticket } from '../src/types.ts';

const card = (id: string, title = id, boardId = 'b1') =>
  ({ id, boardId, title, description: '', category: 'Task', dueDate: null, column: 'ideas' }) as Ticket;

/** Stands in for the tickets table. `reply` decides what each request answers. */
function fakeServer() {
  const server = {
    requests: [] as string[],
    signedIn: true,
    reply: async (): Promise<{ code?: string; message: string } | null> => null,
    sync: null as unknown as TicketSync
  };
  const answer = async (request: string) => {
    server.requests.push(request);
    return { error: await server.reply() };
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: server.signedIn ? {} : null } }) },
    from: () => ({
      upsert: (rows: { title: string }[]) => answer(`save ${rows.map((r) => r.title)}`),
      delete: () => ({ in: (_: string, ids: string[]) => answer(`delete ${ids}`) })
    })
  };
  server.sync = new TicketSync(client as unknown as SupabaseClient);
  return server;
}

test('sends only what changed, with the latest version of each card', async () => {
  const server = fakeServer();
  server.sync.queueSave([card('a', 'first')]);
  server.sync.queueSave([card('a', 'second')]);
  server.sync.queueSave([card('b')]);
  server.sync.queueDelete('b');
  await server.sync.flush();
  assert.deepEqual(server.requests, ['delete b', 'save second']);
  await server.sync.flush();
  assert.equal(server.requests.length, 2, 'nothing is sent twice');
});

test('keeps changes that failed and sends them the next time', async () => {
  const server = fakeServer();
  server.reply = async () => ({ message: 'offline' });
  server.sync.queueSave([card('a')]);
  await assert.rejects(server.sync.flush(), { message: 'offline' });
  assert.ok(server.sync.hasPending);

  server.reply = async () => null;
  server.sync.queueSave([card('b')]);
  await server.sync.flush();
  assert.equal(server.requests.at(-1), 'save a,b');
  assert.ok(!server.sync.hasPending);
});

test('sends nothing without a session, and keeps the changes', async () => {
  const server = fakeServer();
  server.signedIn = false;
  server.sync.queueDelete('a');
  await assert.rejects(server.sync.flush(), /Session expired/);
  assert.deepEqual(server.requests, []);
  assert.ok(server.sync.hasPending);
});

test('a card changed while it is being sent is sent again', async () => {
  const server = fakeServer();
  server.reply = async () => {
    server.reply = async () => null;
    server.sync.queueSave([card('a', 'newer')]);
    return null;
  };
  server.sync.queueSave([card('a', 'older')]);
  await server.sync.flush();
  assert.ok(server.sync.hasPending);
  await server.sync.flush();
  assert.deepEqual(server.requests, ['save older', 'save newer']);
});

test('changes for a board deleted elsewhere do not block later saves', async () => {
  const server = fakeServer();
  server.reply = async () => ({ code: '23503', message: 'foreign key' });
  server.sync.queueSave([card('a', 'a', 'gone')]);
  await assert.rejects(server.sync.flush(), /deleted somewhere else/);
  assert.ok(!server.sync.hasPending);
});

test('unsaved changes stay on top of freshly loaded cards of their board', () => {
  const { sync } = fakeServer();
  sync.queueSave([card('a', 'edited'), card('new'), card('other', 'other', 'b2')]);
  sync.queueDelete('b');
  const shown = sync.applyPending('b1', [card('a', 'old'), card('b'), card('c')]);
  assert.deepEqual(shown.map((t) => t.title), ['edited', 'c', 'new']);
});
