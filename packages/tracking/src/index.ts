export interface ProgressSnapshot {
  plannedPercent: number;
  actualPercent: number;
  plannedValue?: number;
  earnedValue?: number;
  actualCost?: number;
}
export interface TrackingMetrics {
  progressVariance: number;
  spi?: number;
  cpi?: number;
}
export function calculateTrackingMetrics(snapshot: ProgressSnapshot): TrackingMetrics {
  const values = [snapshot.plannedPercent, snapshot.actualPercent];
  if (values.some(v => !Number.isFinite(v) || v < 0 || v > 100)) {
    throw new Error("Progress percentages must be between 0 and 100");
  }
  const pv = snapshot.plannedValue;
  const ev = snapshot.earnedValue;
  const ac = snapshot.actualCost;
  return {
    progressVariance: snapshot.actualPercent - snapshot.plannedPercent,
    ...(pv !== undefined && pv > 0 && ev !== undefined ? { spi: ev / pv } : {}),
    ...(ac !== undefined && ac > 0 && ev !== undefined ? { cpi: ev / ac } : {})
  };
}
