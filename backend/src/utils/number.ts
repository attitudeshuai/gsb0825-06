export function roundToTwo(num: number): number {
  return Math.round(num * 100) / 100;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function median(sortedAscValues: number[]): number {
  if (sortedAscValues.length === 0) return 0;
  const mid = Math.floor(sortedAscValues.length / 2);
  return sortedAscValues.length % 2 !== 0
    ? sortedAscValues[mid]
    : (sortedAscValues[mid - 1] + sortedAscValues[mid]) / 2;
}

export function standardDeviation(values: number[], avg?: number): number {
  if (values.length === 0) return 0;
  const m = avg !== undefined ? avg : mean(values);
  const variance = values.reduce((sum, v) => sum + Math.pow(v - m, 2), 0) / values.length;
  return Math.sqrt(variance);
}
