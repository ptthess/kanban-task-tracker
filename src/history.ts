import { localDayKey, parseDate } from './dates.ts';
import type { Ticket } from './types.ts';

export interface HistoryPeriod {
  label: string;
  tickets: Ticket[];
}

function periodStart(date: Date, viewMode: string): Date {
  if (viewMode === 'month') return new Date(date.getFullYear(), date.getMonth(), 1);
  const daysIntoWeek = viewMode === 'week' ? date.getDay() : 0;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysIntoWeek);
}

function periodLabel(start: Date, viewMode: string): string {
  if (viewMode === 'month') {
    return start.toLocaleDateString('en-US', { year: 'numeric', month: 'long' });
  }
  if (viewMode === 'week') {
    const day = start.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    return `Week of ${day}`;
  }
  return start.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

/** Groups the cards in Done by the local day, week (from Sunday) or month of their last update, newest first. */
export function groupHistory(tickets: Ticket[], viewMode: string): HistoryPeriod[] {
  const done = tickets
    .filter((t) => t.column === 'done')
    .map((ticket) => ({ ticket, date: parseDate(ticket.updatedAt) ?? new Date() }))
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const periods = new Map<string, HistoryPeriod>();
  for (const { ticket, date } of done) {
    const start = periodStart(date, viewMode);
    const key = localDayKey(start);
    const period = periods.get(key) ?? { label: periodLabel(start, viewMode), tickets: [] };
    period.tickets.push(ticket);
    periods.set(key, period);
  }
  return [...periods.values()];
}
