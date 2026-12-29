import { describe, expect, it } from "vitest";
import { calculateTrackingMetrics } from "./index";
describe("tracking metrics", () => {
  it("calculates progress variance, SPI and CPI when inputs exist", () => {
    expect(calculateTrackingMetrics({
      plannedPercent: 50, actualPercent: 40, plannedValue: 100,
      earnedValue: 80, actualCost: 100
    })).toEqual({ progressVariance: -10, spi: 0.8, cpi: 0.8 });
  });
});
