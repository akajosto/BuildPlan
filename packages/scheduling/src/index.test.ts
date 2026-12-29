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

  it("waits for the longest of multiple predecessors and applies positive lag", () => {
    const result = calculateFsCpm(
      [
        { id: "A", duration: 3 },
        { id: "B", duration: 6 },
        { id: "C", duration: 2 },
        { id: "D", duration: 1 }
      ],
      [
        { predecessorId: "A", successorId: "D", type: "FS" },
        { predecessorId: "B", successorId: "D", type: "FS", lag: 2 },
        { predecessorId: "C", successorId: "D", type: "FS" }
      ]
    );
    const d = result.tasks.find(t => t.id === "D")!;
    expect(d.earlyStart).toBe(8);
    expect(result.projectDuration).toBe(9);
  });

  it("supports negative FS lag without allowing a negative project start", () => {
    const result = calculateFsCpm(
      [{ id: "A", duration: 5 }, { id: "B", duration: 3 }],
      [{ predecessorId: "A", successorId: "B", type: "FS", lag: -2 }]
    );
    expect(result.tasks.find(t => t.id === "B")?.earlyStart).toBe(3);
    expect(result.projectDuration).toBe(6);
  });

  it("handles zero-duration milestones and empty schedules", () => {
    const result = calculateFsCpm(
      [{ id: "M", duration: 0 }, { id: "A", duration: 2 }],
      [{ predecessorId: "M", successorId: "A", type: "FS" }]
    );
    expect(result.projectDuration).toBe(2);
    expect(result.tasks.find(t => t.id === "M")?.earlyFinish).toBe(0);
    expect(calculateFsCpm([], []).projectDuration).toBe(0);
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

  it("rejects non-finite lag and invalid task values", () => {
    expect(() => calculateFsCpm(
      [{ id: "A", duration: 1 }, { id: "B", duration: 1 }],
      [{ predecessorId: "A", successorId: "B", type: "FS", lag: Number.NaN }]
    )).toThrow(/lag/i);
    expect(() => calculateFsCpm([{ id: " ", duration: 1 }], [])).toThrow(/ID/i);
    expect(() => calculateFsCpm([{ id: "A", duration: Number.POSITIVE_INFINITY }], []))
      .toThrow(/duration/i);
  });
});
