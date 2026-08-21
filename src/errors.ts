export interface AppError {
  message: string;
  code?: string;
}

export function toAppError(error: unknown): AppError {
  if (typeof error === 'object' && error !== null) {
    const rec = error as { message?: unknown; code?: unknown };
    return {
      message: rec.message != null ? String(rec.message) : String(error),
      code: typeof rec.code === 'string' ? rec.code : undefined
    };
  }
  return { message: String(error) };
}
