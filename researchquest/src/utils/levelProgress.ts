// Keep incomplete levels below 100 even when the nearest integer is 100.
export function roundLevelProgress(percent: number): number {
  return percent < 100 ? Math.min(99, Math.round(percent)) : 100;
}
