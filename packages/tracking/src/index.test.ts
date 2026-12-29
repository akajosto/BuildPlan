import { describe, expect, it } from "vitest";
import { calculateTrackingMetrics, validateStatusUpdate } from "./index";

describe("tracking metrics", () => {
  it("calculates progress variance, SPI and CPI when inputs exist", () => {
    expect(calculateTrackingMetrics({
      plannedPercent: 50, actualPercent: 40, plannedValue: 100,
      earnedValue: 80, actualCost: 100
    })).toEqual({ progressVariance: -10, spi: 0.8, cpi: 0.8 });
  });

  it("omits ratios when denominators are zero or unavailable", () => {
    expect(calculateTrackingMetrics({
      plannedPercent: 0, actualPercent: 0,
      plannedValue: 0, earnedValue: 0, actualCost: 0
    })).toEqual({ progressVariance: 0 });
    expect(calculateTrackingMetrics({
      plannedPercent: 20, actualPercent: 25
    })).toEqual({ progressVariance: 5 });
  });

  it("allows performance indices above 1.0", () => {
    expect(calculateTrackingMetrics({
      plannedPercent: 40, actualPercent: 55,
      plannedValue: 100, earnedValue: 120, actualCost: 80
    })).toEqual({ progressVariance: 15, spi: 1.2, cpi: 1.5 });
  });

  it("rejects invalid percentages and invalid monetary values", () => {
    expect(() => calculateTrackingMetrics({
      plannedPercent: 101, actualPercent: 20
    })).toThrow(/percentages/i);
    for (const badValue of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => calculateTrackingMetrics({
        plannedPercent: 20, actualPercent: 20, earnedValue: badValue
      })).toThrow(/earned value/i);
    }
  });
});

describe("validateStatusUpdate", () => {
  const validUpdate = {
    id: "update-01",
    dataDate: "2026-12-28",
    createdAt: "2026-12-28T17:30:00.000Z",
    author: "Site team",
    activityUpdates: [{
      activityId: "ACT-001",
      actualStart: "2026-12-01",
      actualFinish: "2026-12-20",
      percentComplete: 100,
      physicalPercentComplete: 100,
      actualQuantity: 125,
      remainingDuration: 0
    }]
  };

  it("accepts a valid snapshot and returns it unchanged", () => {
    expect(validateStatusUpdate(validUpdate)).toBe(validUpdate);
  });

  it("rejects impossible dates and actual dates after the data date", () => {
    expect(() => validateStatusUpdate({ ...validUpdate, dataDate: "2026-02-30" }))
      .toThrow(/data date/i);
    expect(() => validateStatusUpdate({
      ...validUpdate,
      activityUpdates: [{ ...validUpdate.activityUpdates[0], actualStart: "2026-12-29" }]
    })).toThrow(/after the data date/i);
  });

  it("rejects duplicate activity updates and reversed actual dates", () => {
    expect(() => validateStatusUpdate({
      ...validUpdate,
      activityUpdates: [validUpdate.activityUpdates[0], validUpdate.activityUpdates[0]]
    })).toThrow(/duplicate/i);
    expect(() => validateStatusUpdate({
      ...validUpdate,
      activityUpdates: [{
        ...validUpdate.activityUpdates[0],
        actualStart: "2026-12-20",
        actualFinish: "2026-12-19"
      }]
    })).toThrow(/precede/i);
  });

  it("rejects invalid progress and quantity values", () => {
    expect(() => validateStatusUpdate({
      ...validUpdate,
      activityUpdates: [{ ...validUpdate.activityUpdates[0], physicalPercentComplete: 110 }]
    })).toThrow(/physical percent/i);
    expect(() => validateStatusUpdate({
      ...validUpdate,
      activityUpdates: [{ ...validUpdate.activityUpdates[0], actualQuantity: -2 }]
    })).toThrow(/actual quantity/i);
  });
});
