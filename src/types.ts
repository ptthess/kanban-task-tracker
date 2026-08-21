export const COLUMNS = ['ideas', 'backlog', 'in-progress', 'done'] as const;
export type ColumnId = (typeof COLUMNS)[number];

export type HistoryViewMode = 'day' | 'week' | 'month';
export type ThemeId = 'classic' | 'dark';

export interface Board {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Ticket {
  id: string;
  boardId: string | null;
  title: string;
  description: string;
  category: string;
  dueDate: string | null;
  column: string;
  createdAt: string;
  updatedAt: string;
}

export interface GuestState {
  currentBoardId: string;
  boards: Board[];
  ticketsByBoard: Record<string, Ticket[]>;
}

export interface HistoryItem {
  id: string;
  title: string;
  description: string;
  category: string;
  updatedAt: Date | null;
}

export interface TicketUpdates {
  title?: string;
  description?: string;
  category?: string;
  column?: string;
  dueDate?: string | null;
}

export interface CreateBoardOptions {
  select?: boolean;
  silent?: boolean;
}

export function isColumnId(value: string | null | undefined): value is ColumnId {
  return COLUMNS.includes(value as ColumnId);
}
