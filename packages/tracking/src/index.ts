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

export interface ActivityProgressUpdate {
  activityId: string;
  actualStart?: string;
  actualFinish?: string;
  percentComplete: number;
  physicalPercentComplete: number;
  actualQuantity?: number;
  remainingDuration?: number;
  narrative?: string;
}

export interface StatusUpdateInput {
  id: string;
  dataDate: string;
  createdAt: string;
  author?: string;
  activityUpdates: ActivityProgressUpdate[];
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function requirePercent(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`${label} must be between 0 and 100`);
  }
}

/**
 * Validates a dated project status snapshot before it is stored.
 * Actual dates cannot be later than the snapshot data date.
 */
export function validateStatusUpdate(update: StatusUpdateInput): StatusUpdateInput {
  if (!update.id.trim()) throw new Error("Status update ID cannot be empty");
  if (!isValidIsoDate(update.dataDate)) throw new Error("Invalid status data date");
  if (!Number.isFinite(Date.parse(update.createdAt))) {
    throw new Error("Invalid status update creation timestamp");
  }

  const seen = new Set<string>();
  for (const item of update.activityUpdates) {
    if (!item.activityId.trim()) throw new Error("Activity ID cannot be empty");
    if (seen.has(item.activityId)) throw new Error("Duplicate activity update");
    seen.add(item.activityId);

    requirePercent(item.percentComplete, "Duration percent complete");
    requirePercent(item.physicalPercentComplete, "Physical percent complete");

    for (const [label, value] of [
      ["actual quantity", item.actualQuantity],
      ["remaining duration", item.remainingDuration]
    ] as const) {
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
        throw new Error(`${label} must be a finite, non-negative number`);
      }
    }

    if (item.actualStart !== undefined) {
      if (!isValidIsoDate(item.actualStart)) throw new Error("Invalid actual start date");
      if (item.actualStart > update.dataDate) throw new Error("Actual start is after the data date");
    }
    if (item.actualFinish !== undefined) {
      if (!isValidIsoDate(item.actualFinish)) throw new Error("Invalid actual finish date");
      if (item.actualFinish > update.dataDate) throw new Error("Actual finish is after the data date");
    }
    if (item.actualStart && item.actualFinish && item.actualFinish < item.actualStart) {
      throw new Error("Actual finish cannot precede actual start");
    }
  }
  return update;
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
