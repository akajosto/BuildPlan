import { describe, expect, it } from "vitest";
import { calculateTrackingMetrics } from "./index";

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
