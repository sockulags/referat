/** One strictly increasing file start per available audio segment. */
export function validStarts(starts: number[] | undefined, count: number): starts is number[] {
  return (
    Array.isArray(starts) &&
    starts.length === count &&
    starts[0] === 0 &&
    starts.every((n, i) => Number.isFinite(n) && (!i || n > starts[i - 1]))
  )
}
