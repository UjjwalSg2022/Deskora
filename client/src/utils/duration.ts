const HOUR = 60;

/** 90 becomes "1h 30m". The same text can be typed into a form. */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / HOUR);
  const rest = minutes % HOUR;
  return [hours > 0 && `${hours}h`, (rest > 0 || hours === 0) && `${rest}m`]
    .filter(Boolean)
    .join(' ');
}

/** Reads "30m", "4h", "1.5h" or "1h 30m". Null for anything else. */
export function parseMinutes(text: string): number | null {
  const [match, hours, minutes] =
    /^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/i.exec(text.trim()) ?? [];
  if (!match) return null;
  return Math.round(Number(hours ?? 0) * HOUR) + Number(minutes ?? 0);
}

/** A measured time for a report: "45m", "3h 20m" or "2d 4h". */
export function formatLength(minutes: number): string {
  if (minutes > 0 && minutes < 1) return '<1m';
  const total = Math.round(minutes);
  if (total < 48 * HOUR) return formatMinutes(total);
  const hours = Math.round(total / HOUR);
  return [`${Math.floor(hours / 24)}d`, hours % 24 > 0 && `${hours % 24}h`]
    .filter(Boolean)
    .join(' ');
}

/** A length of time in its largest unit: "12 min", "3 h" or "2 d". */
export function formatSpan(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < HOUR) return `${minutes} min`;
  const hours = Math.round(minutes / HOUR);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} d`;
}
