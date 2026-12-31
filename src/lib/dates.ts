const KATHMANDU_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;

/** Return YYYY-MM-DD business date in Asia/Kathmandu (+05:45), supporting optional test clock day offset */
export function getKathmanduDateKey(isoOrDate: string | Date = new Date(), dayOffset = 0): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const shiftedMs = date.getTime() + KATHMANDU_OFFSET_MS + dayOffset * 86400 * 1000;
  const ktm = new Date(shiftedMs);
  const y = ktm.getUTCFullYear();
  const m = String(ktm.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ktm.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Add whole calendar days to a YYYY-MM-DD business date string */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d + days);
  const next = new Date(utc);
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

/** Returns true if a credit due date is set and strictly before the current Asia/Kathmandu business date */
export function isCreditOverdue(dueDateKey: string | null | undefined, todayDateKey: string, status: 'outstanding' | 'paid'): boolean {
  if (status === 'paid' || !dueDateKey) return false;
  return dueDateKey < todayDateKey;
}

/** Format ISO timestamp in Asia/Kathmandu human-readable form */
export function formatKathmanduDateTime(iso: string, locale: 'en' | 'ne' = 'en'): string {
  try {
    return new Intl.DateTimeFormat(locale === 'ne' ? 'ne-NP' : 'en-GB', {
      timeZone: 'Asia/Kathmandu',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function formatKathmanduTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

export function formatElapsed(sinceIso: string, nowMs = Date.now()): string {
  const diffMin = Math.max(0, Math.floor((nowMs - new Date(sinceIso).getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `${h}h ${m}m`;
}

export function formatDurationBadge(sinceIso: string, nowMs = Date.now()): string {
  return formatElapsed(sinceIso, nowMs);
}

/** Range helper returning inclusive [startDateKey, endDateKey] in Asia/Kathmandu */
export function getBusinessDateRange(
  preset: 'today' | 'yesterday' | 'week' | 'month' | 'year',
  todayDateKey: string
): { start: string; end: string } {
  switch (preset) {
    case 'today':
      return { start: todayDateKey, end: todayDateKey };
    case 'yesterday': {
      const y = addDaysToDateKey(todayDateKey, -1);
      return { start: y, end: y };
    }
    case 'week':
      return { start: addDaysToDateKey(todayDateKey, -6), end: todayDateKey };
    case 'month':
      return { start: `${todayDateKey.slice(0, 7)}-01`, end: todayDateKey };
    case 'year':
      return { start: `${todayDateKey.slice(0, 4)}-01-01`, end: todayDateKey };
  }
}

const NEPALI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
export function toNepaliDigits(val: string | number): string {
  return String(val).replace(/\d/g, (d) => NEPALI_DIGITS[Number(d)]);
}
