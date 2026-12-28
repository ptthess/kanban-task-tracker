const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parses a date from a file or an input. A bare YYYY-MM-DD means that day here, not in UTC. */
export function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  const date = new Date(DATE_ONLY_RE.test(text) ? `${text}T00:00` : text);
  return isNaN(date.getTime()) ? null : date;
}

export function toIsoOrNull(value: unknown): string | null {
  return parseDate(value)?.toISOString() ?? null;
}

/** The local calendar day as YYYY-MM-DD. */
export function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Whether a due date falls on the given days, both included. An empty side is open. */
export function isDueInRange(
  dueDate: string | null,
  startDay: string | null,
  endDay: string | null
): boolean {
  if (!startDay && !endDay) return true;
  const due = parseDate(dueDate);
  if (!due) return false;
  const day = localDayKey(due);
  return (!startDay || day >= startDay) && (!endDay || day <= endDay);
}
