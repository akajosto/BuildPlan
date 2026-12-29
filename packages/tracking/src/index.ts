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

/**
 * Calculates basic progress variance and earned-value indices.
 * Currency values must use the same currency and valuation basis.
 * SPI/CPI are omitted when their denominators are zero or unavailable.
 */
export function calculateTrackingMetrics(snapshot: ProgressSnapshot): TrackingMetrics {
  const percentages = [snapshot.plannedPercent, snapshot.actualPercent];
  if (percentages.some(v => !Number.isFinite(v) || v < 0 || v > 100)) {
    throw new Error("Progress percentages must be between 0 and 100");
  }

  const monetaryValues = [
    ["planned value", snapshot.plannedValue],
    ["earned value", snapshot.earnedValue],
    ["actual cost", snapshot.actualCost]
  ] as const;
  for (const [label, value] of monetaryValues) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`${label} must be a finite, non-negative number`);
    }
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
