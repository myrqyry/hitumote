// Dense head storage permits direct neighbour lookups. Tracking a tight
// prior span is worthwhile only when the candidate count is small relative
// to the grid; otherwise native fill is cheaper than tracking each write.
export function trackCoarseSpan(cells: number, candidates: number): boolean {
  return candidates <= cells / 64;
}
