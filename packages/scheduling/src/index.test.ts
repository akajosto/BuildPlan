import { describe, expect, it } from "vitest";
import { calculateFsCpm } from "./index";

describe("calculateFsCpm", () => {
  it("calculates early/late dates and critical path for an FS network", () => {
    const result = calculateFsCpm(
      [{ id: "A", duration: 3 }, { id: "B", duration: 4 }, { id: "C", duration: 2 }],
      [{ predecessorId: "A", successorId: "B", type: "FS" },
       { predecessorId: "A", successorId: "C", type: "FS" }]
    );
    expect(result.projectDuration).toBe(7);
    expect(result.tasks.find(t => t.id === "B")?.critical).toBe(true);
    expect(result.tasks.find(t => t.id === "C")?.totalFloat).toBe(2);
  });

  it("rejects dependency cycles", () => {
    expect(() => calculateFsCpm(
      [{ id: "A", duration: 1 }, { id: "B", duration: 1 }],
      [{ predecessorId: "A", successorId: "B", type: "FS" },
       { predecessorId: "B", successorId: "A", type: "FS" }]
    )).toThrow(/cycle/i);
  });

  it("rejects references to missing tasks", () => {
    expect(() => calculateFsCpm(
      [{ id: "A", duration: 1 }],
      [{ predecessorId: "A", successorId: "X", type: "FS" }]
    )).toThrow(/unknown task/i);
  });
});
