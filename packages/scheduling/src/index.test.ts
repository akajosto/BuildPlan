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


import { addWorkingHours, workingHoursBetween, type WorkingCalendar } from "./index";

describe("calendar working-time arithmetic", () => {
  const calendar: WorkingCalendar = {
    id: "standard-8h",
    weeklyPattern: [
      ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
        dayOfWeek, dayType: "WORKING", workingHours: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
      })),
      { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
      { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
    ],
    dateRanges: [{ fromDate: "2026-01-07", toDate: "2026-01-07", working: false, workingHours: [] }]
  };

  it("adds hours across lunch and non-working time", () => {
    expect(addWorkingHours("2026-01-05T11:00:00.000Z", 3, calendar))
      .toBe("2026-01-05T15:00:00.000Z");
    expect(addWorkingHours("2026-01-06T16:00:00.000Z", 4, calendar))
      .toBe("2026-01-08T11:00:00.000Z");
  });

  it("moves backwards over non-working time", () => {
    expect(addWorkingHours("2026-01-08T09:00:00.000Z", -2, calendar))
      .toBe("2026-01-06T16:00:00.000Z");
  });

  it("counts working hours and honours date-range exceptions", () => {
    expect(workingHoursBetween("2026-01-05T08:00:00.000Z", "2026-01-08T17:00:00.000Z", calendar))
      .toBe(24);
  });

  it("rejects invalid timestamps, durations and calendar clock values", () => {
    expect(() => addWorkingHours("not-a-date", 1, calendar)).toThrow(/timestamp/i);
    expect(() => addWorkingHours("2026-01-05T08:00:00Z", Number.NaN, calendar)).toThrow(/finite/i);
    const invalidCalendar: WorkingCalendar = {
      ...calendar,
      weeklyPattern: calendar.weeklyPattern.map(day => day.dayOfWeek === "MONDAY"
        ? { ...day, workingHours: [{ start: "25:00", end: "26:00" }] }
        : day)
    };
    expect(() => addWorkingHours("2026-01-05T08:00:00Z", 1, invalidCalendar)).toThrow(/calendar time/i);
  });
});
