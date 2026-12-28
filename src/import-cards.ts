import { parseCsv } from './csv.ts';
import { toIsoOrNull } from './dates.ts';
import { isColumnId, type Ticket } from './types.ts';

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

const LIST_COLUMNS: Record<string, string> = {
  Ideas: 'ideas',
  'Backlog (Accepted Ideas)': 'backlog',
  'In Progress': 'in-progress',
  Done: 'done'
};

/** Reads cards from a Trello-style CSV export, skipping titles that are already on the board. */
export function cardsFromCsv(text: string, boardId: string | null, existing: Ticket[]): Ticket[] {
  const [headers, ...rows] = parseCsv(text);
  if (!headers) return [];

  const existingTitles = new Set(existing.map((t) => t.title.toLowerCase()));
  const now = new Date().toISOString();
  const cards: Ticket[] = [];

  for (const values of rows) {
    if (values.length < headers.length) continue;
    const field = (name: string) => values[headers.indexOf(name)] ?? '';

    const title = field('Card Name');
    if (!title || existingTitles.has(title.toLowerCase())) continue;

    cards.push({
      id: generateId(),
      boardId,
      title,
      description: field('Card Description'),
      category: field('Labels').match(/^(\w+)\s*\(/)?.[1] ?? 'Task',
      dueDate: toIsoOrNull(field('Due Date')),
      column: LIST_COLUMNS[field('List Name')] ?? 'ideas',
      createdAt: now,
      updatedAt: now
    });
  }
  return cards;
}

function textOr(value: unknown, fallback: string): string {
  if (typeof value === 'string') return value || fallback;
  return typeof value === 'number' ? String(value) : fallback;
}

const originalId = (id: string) => id.split('@')[0];

/**
 * Reads cards from a JSON export (or a bare array of cards), skipping those already on the board.
 * Returns null when the data is neither.
 *
 * Card ids are unique across all saved boards, so a card that came from another board gets an id
 * of its own here: saving it under the old id would move the original off its board. The new id is
 * derived from the old one, so importing the same file again still adds nothing.
 */
export function cardsFromJson(
  data: unknown,
  boardId: string | null,
  existing: Ticket[]
): Ticket[] | null {
  const items = Array.isArray(data) ? data : (data as { tickets?: unknown } | null)?.tickets;
  if (!Array.isArray(items)) return null;

  const knownIds = new Set(existing.map((t) => originalId(t.id)));
  const now = new Date().toISOString();
  const cards: Ticket[] = [];

  for (const item of items as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const card = item as Record<string, unknown>;

    let id = textOr(card.id, '') || generateId();
    if (knownIds.has(originalId(id))) continue;
    knownIds.add(originalId(id));
    if (card.boardId !== boardId) id = `${originalId(id)}@${boardId}`;

    const column = textOr(card.column, '');
    cards.push({
      id,
      boardId,
      title: textOr(card.title, 'Untitled Ticket'),
      description: textOr(card.description, ''),
      category: textOr(card.category, 'Task'),
      dueDate: toIsoOrNull(card.dueDate),
      column: isColumnId(column) ? column : 'ideas',
      createdAt: toIsoOrNull(card.createdAt) ?? now,
      updatedAt: toIsoOrNull(card.updatedAt) ?? now
    });
  }
  return cards;
}
