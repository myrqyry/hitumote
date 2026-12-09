export function parseEmoteRange(range: string): { start: number; end: number } | null {
  const [startStr, endStr] = range.split('-');
  const start = parseInt(startStr, 10);
  const end = parseInt(endStr, 10);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  if (start < 0 || end < 0) return null;
  if (start > end) return null;
  return { start, end };
}
