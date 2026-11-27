import { badRequest } from './http-errors.js';
import type { Recurrence } from './constants.js';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && DATE_ONLY_PATTERN.test(value);
}

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

export function parseDateOnly(value: string): Date {
  if (!isDateOnly(value)) {
    throw badRequest('La fecha debe tener el formato YYYY-MM-DD.');
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw badRequest('La fecha indicada no es válida.');
  }

  return date;
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function todayDateOnly(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeCi(value?: string | null): string | null {
  if (!value) return null;
  const normalized = value.trim().replace(/\s+/g, '');
  return normalized.length > 0 ? normalized : null;
}

/**
 * Genera las fechas de una cita periódica. `count` incluye la primera cita.
 */
export function recurrenceDates(
  start: Date,
  recurrence: Recurrence,
  count: number,
  end?: Date | null,
): Date[] {
  if (recurrence === 'none') return [start];

  const dates: Date[] = [];
  const maxCount = Math.min(Math.max(count, 1), 52);
  const cursor = new Date(start.getTime());

  for (let index = 0; index < maxCount; index += 1) {
    if (end && cursor.getTime() > end.getTime()) break;
    dates.push(new Date(cursor.getTime()));

    switch (recurrence) {
      case 'daily':
        cursor.setUTCDate(cursor.getUTCDate() + 1);
        break;
      case 'weekly':
        cursor.setUTCDate(cursor.getUTCDate() + 7);
        break;
      case 'biweekly':
        cursor.setUTCDate(cursor.getUTCDate() + 14);
        break;
      case 'monthly':
        cursor.setUTCMonth(cursor.getUTCMonth() + 1);
        break;
      default:
        break;
    }
  }

  return dates;
}

export function ageFromDate(birthDate: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - birthDate.getUTCMonth();

  if (
    monthDiff < 0 ||
    (monthDiff === 0 && now.getUTCDate() < birthDate.getUTCDate())
  ) {
    age -= 1;
  }

  return age;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
