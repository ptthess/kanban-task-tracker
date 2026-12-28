import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ticket } from './types.ts';

const ROWS_PER_REQUEST = 500;
const IDS_PER_REQUEST = 100;
const FOREIGN_KEY_VIOLATION = '23503';

function inChunks<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function toRow(ticket: Ticket) {
  return {
    id: ticket.id,
    board_id: ticket.boardId,
    title: ticket.title,
    description: ticket.description || null,
    category: ticket.category || 'Task',
    due_date: ticket.dueDate,
    column_name: ticket.column,
    created_at: ticket.createdAt,
    updated_at: ticket.updatedAt
  };
}

/**
 * Sends card changes to Supabase, one batch at a time and in order.
 *
 * Only cards that changed are written, and only cards the user deleted are deleted. Writing the
 * whole board instead would delete cards this page never loaded, and the database would stamp
 * every card as just updated. Changes that fail to send stay queued for the next flush.
 */
export class TicketSync {
  private client: SupabaseClient;
  private upserts = new Map<string, Ticket>();
  private deletes = new Set<string>();
  private lastFlush: Promise<void> = Promise.resolve();
  /** Goes up with every queued change, so a load can tell that its result is out of date. */
  revision = 0;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  get hasPending(): boolean {
    return this.upserts.size > 0 || this.deletes.size > 0;
  }

  queueSave(tickets: Ticket[]): void {
    for (const ticket of tickets) {
      this.deletes.delete(ticket.id);
      this.upserts.set(ticket.id, { ...ticket });
    }
    this.revision++;
  }

  queueDelete(id: string): void {
    this.upserts.delete(id);
    this.deletes.add(id);
    this.revision++;
  }

  forgetBoard(boardId: string): void {
    for (const ticket of [...this.upserts.values()]) {
      if (ticket.boardId === boardId) this.upserts.delete(ticket.id);
    }
  }

  /** Puts changes that are not on the server yet on top of the cards just loaded from it. */
  applyPending(boardId: string, loaded: Ticket[]): Ticket[] {
    const byId = new Map(loaded.map((t) => [t.id, t]));
    for (const id of this.deletes) byId.delete(id);
    for (const ticket of this.upserts.values()) {
      if (ticket.boardId === boardId) byId.set(ticket.id, { ...ticket });
    }
    return [...byId.values()];
  }

  /** Rejects when something could not be saved. */
  flush(): Promise<void> {
    this.lastFlush = this.lastFlush.catch(() => undefined).then(() => this.send());
    return this.lastFlush;
  }

  private async send(): Promise<void> {
    if (!this.hasPending) return;

    const { data } = await this.client.auth.getSession();
    if (!data.session) throw new Error('Session expired. Please sign in again.');

    for (const ids of inChunks([...this.deletes], IDS_PER_REQUEST)) {
      const { error } = await this.client.from('tickets').delete().in('id', ids);
      if (error) throw error;
      ids.forEach((id) => this.deletes.delete(id));
    }

    const boardIds = new Set([...this.upserts.values()].map((t) => t.boardId));
    for (const boardId of boardIds) {
      const tickets = [...this.upserts.values()].filter((t) => t.boardId === boardId);
      for (const chunk of inChunks(tickets, ROWS_PER_REQUEST)) {
        const { error } = await this.client
          .from('tickets')
          .upsert(chunk.map(toRow), { onConflict: 'id' });
        if (error?.code === FOREIGN_KEY_VIOLATION && boardId) {
          // Retrying can never work, and would block every later save.
          this.forgetBoard(boardId);
          throw new Error('This board was deleted somewhere else, so its cards can no longer be saved.');
        }
        if (error) throw error;
        // A card changed again while this was being sent stays queued.
        chunk.forEach((t) => {
          if (this.upserts.get(t.id) === t) this.upserts.delete(t.id);
        });
      }
    }
  }
}
