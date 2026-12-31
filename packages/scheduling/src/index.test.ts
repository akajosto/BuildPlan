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


import { calculateCalendarForwardSchedule, calculateCalendarCpm } from "./index";

describe("calendar-aware forward scheduling", () => {
  const calendar: WorkingCalendar = {
    id: "weekday",
    weeklyPattern: [
      ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
        dayOfWeek, dayType: "WORKING",
        workingHours: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
      })),
      { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
      { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
    ]
  };

  it("schedules FS and SS links through working hours and lunch breaks", () => {
    const result = calculateCalendarForwardSchedule(
      [
        { id: "A", durationHours: 5, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" },
        { id: "C", durationHours: 1, calendarId: "weekday" }
      ],
      [
        { predecessorId: "A", successorId: "B", type: "FS" },
        { predecessorId: "A", successorId: "C", type: "SS", lagHours: 2 }
      ],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.tasks.find(task => task.id === "A")?.earlyFinish).toBe("2026-01-05T14:00:00.000Z");
    expect(result.tasks.find(task => task.id === "B")?.earlyStart).toBe("2026-01-05T14:00:00.000Z");
    expect(result.tasks.find(task => task.id === "C")?.earlyStart).toBe("2026-01-05T10:00:00.000Z");
  });

  it("handles FF and SF finish constraints", () => {
    const result = calculateCalendarForwardSchedule(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" },
        { id: "C", durationHours: 2, calendarId: "weekday" }
      ],
      [
        { predecessorId: "A", successorId: "B", type: "FF" },
        { predecessorId: "A", successorId: "C", type: "SF" }
      ],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.tasks.find(task => task.id === "B")?.earlyFinish).toBe("2026-01-05T12:00:00.000Z");
    expect(result.tasks.find(task => task.id === "C")?.earlyFinish).toBe("2026-01-05T10:00:00.000Z");
  });

  it("rejects cycles and missing calendars", () => {
    expect(() => calculateCalendarForwardSchedule(
      [{ id: "A", durationHours: 1, calendarId: "weekday" }, { id: "B", durationHours: 1, calendarId: "weekday" }],
      [{ predecessorId: "A", successorId: "B", type: "FS" }, { predecessorId: "B", successorId: "A", type: "FS" }],
      { projectStart: "2026-01-05T08:00:00Z", calendars: [calendar] }
    )).toThrow(/cycle/i);
    expect(() => calculateCalendarForwardSchedule(
      [{ id: "A", durationHours: 1, calendarId: "missing" }], [],
      { projectStart: "2026-01-05T08:00:00Z", calendars: [calendar] }
    )).toThrow(/calendar/i);
  });

  it("aligns a relationship start that falls outside working time", () => {
    const result = calculateCalendarForwardSchedule(
      [
        { id: "A", durationHours: 8, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "FS" }],
      { projectStart: "2026-01-09T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.tasks.find(task => task.id === "A")?.earlyFinish).toBe("2026-01-09T17:00:00.000Z");
    expect(result.tasks.find(task => task.id === "B")?.earlyStart).toBe("2026-01-12T08:00:00.000Z");
  });
});

describe("calendar-aware backward pass and float", () => {
  const calendar: WorkingCalendar = {
    id: "weekday",
    weeklyPattern: [
      ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
        dayOfWeek, dayType: "WORKING",
        workingHours: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
      })),
      { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
      { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
    ]
  };

  it("finds a zero-float FS critical path and float on a shorter branch", () => {
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" },
        { id: "C", durationHours: 1, calendarId: "weekday" }
      ],
      [
        { predecessorId: "A", successorId: "B", type: "FS" },
        { predecessorId: "A", successorId: "C", type: "FS" }
      ],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.projectFinish).toBe("2026-01-05T15:00:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(0);
    expect(result.tasks.find(task => task.id === "B")?.totalFloatHours).toBe(0);
    expect(result.tasks.find(task => task.id === "C")?.totalFloatHours).toBe(1);
    expect(result.criticalTaskIds).toEqual(["A", "B"]);
  });

  it("calculates late dates for FF and SF relationships", () => {
    const ff = calculateCalendarCpm(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "FF" }],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(ff.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(0);
    expect(ff.tasks.find(task => task.id === "B")?.totalFloatHours).toBe(0);

    const sf = calculateCalendarCpm(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "SF" }],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(sf.tasks.find(task => task.id === "A")?.lateStart).toBe("2026-01-05T12:00:00.000Z");
    expect(sf.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(4);
  });

  it("uses the selected lag calendar in the backward pass", () => {
    const sixDay: WorkingCalendar = {
      id: "six-day",
      weeklyPattern: [
        ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const).map(dayOfWeek => ({
          dayOfWeek, dayType: "WORKING", workingHours: [{ start: "08:00", end: "16:00" }]
        })),
        { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
      ]
    };
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 8, calendarId: "six-day" },
        { id: "B", durationHours: 8, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "FS", lagHours: 8 }],
      { projectStart: "2026-01-09T08:00:00.000Z", calendars: [calendar, sixDay], lagCalendar: "predecessor" }
    );
    expect(result.tasks.find(task => task.id === "B")?.earlyStart).toBe("2026-01-12T08:00:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(0);
  });

  it("propagates late-start constraints through SS links", () => {
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "SS" }],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(2);
    expect(result.tasks.find(task => task.id === "B")?.totalFloatHours).toBe(2);
  });

  it("backs a finish constraint off a predecessor lunch break", () => {
    const continuous: WorkingCalendar = {
      id: "continuous-day",
      weeklyPattern: [
        ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
          dayOfWeek, dayType: "WORKING", workingHours: [{ start: "08:00", end: "17:00" }]
        })),
        { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
        { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
      ]
    };
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 1, calendarId: "weekday" },
        { id: "B", durationHours: 1, calendarId: "continuous-day" },
        { id: "C", durationHours: 5.5, calendarId: "continuous-day" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "FS" }],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar, continuous] }
    );
    expect(result.tasks.find(task => task.id === "B")?.lateStart).toBe("2026-01-05T12:30:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.lateStart).toBe("2026-01-05T11:00:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.lateFinish).toBe("2026-01-05T12:00:00.000Z");
  });

  it("supports negative working-time lag in forward and backward passes", () => {
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 4, calendarId: "weekday" },
        { id: "B", durationHours: 2, calendarId: "weekday" }
      ],
      [{ predecessorId: "A", successorId: "B", type: "FS", lagHours: -1 }],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar] }
    );
    expect(result.tasks.find(task => task.id === "B")?.earlyStart).toBe("2026-01-05T11:00:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(0);
    expect(result.tasks.find(task => task.id === "B")?.totalFloatHours).toBe(0);
  });

  it("keeps a terminal zero-duration milestone on a working-time boundary", () => {
    const continuous: WorkingCalendar = {
      id: "continuous-day",
      weeklyPattern: [
        ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
          dayOfWeek, dayType: "WORKING", workingHours: [{ start: "08:00", end: "17:00" }]
        })),
        { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
        { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
      ]
    };
    const result = calculateCalendarCpm(
      [
        { id: "M", durationHours: 0, calendarId: "weekday" },
        { id: "A", durationHours: 4.5, calendarId: "continuous-day" }
      ],
      [],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [calendar, continuous] }
    );
    expect(result.projectFinish).toBe("2026-01-05T12:30:00.000Z");
    expect(result.tasks.find(task => task.id === "M")?.lateStart).toBe("2026-01-05T12:00:00.000Z");
  });

  it("treats 00:00-00:00 MPXJ day ranges as a full 24-hour day when normalized", () => {
    const allDay: WorkingCalendar = {
      id: "all-day",
      weeklyPattern: [{
        dayOfWeek: "MONDAY", dayType: "WORKING",
        workingHours: [{ start: "00:00", end: "24:00" }]
      }]
    };
    expect(addWorkingHours("2026-01-05T00:00:00.000Z", 24, allDay))
      .toBe("2026-01-06T00:00:00.000Z");
    expect(workingHoursBetween("2026-01-05T00:00:00.000Z", "2026-01-06T00:00:00.000Z", allDay))
      .toBe(24);
  });

  it("supports night shifts that end at midnight and continue after midnight", () => {
    const night: WorkingCalendar = {
      id: "night",
      weeklyPattern: [
        { dayOfWeek: "MONDAY", dayType: "WORKING", workingHours: [{ start: "23:00", end: "24:00" }] },
        { dayOfWeek: "TUESDAY", dayType: "WORKING", workingHours: [
          { start: "00:00", end: "03:00" }, { start: "04:00", end: "08:00" },
          { start: "23:00", end: "24:00" }
        ] },
        ...(["WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const).map(dayOfWeek => ({
          dayOfWeek, dayType: "NON_WORKING", workingHours: []
        }))
      ]
    };
    expect(addWorkingHours("2026-01-05T23:00:00.000Z", 4, night))
      .toBe("2026-01-06T03:00:00.000Z");
  });

  it("allows 24:00 only as an interval end", () => {
    const invalidStart: WorkingCalendar = {
      id: "invalid-start",
      weeklyPattern: [{
        dayOfWeek: "MONDAY", dayType: "WORKING",
        workingHours: [{ start: "24:00", end: "24:00" }]
      }]
    };
    expect(() => addWorkingHours("2026-01-05T00:00:00.000Z", 1, invalidStart)).toThrow(/invalid calendar time/i);
  });

});


describe("calendar-aware free float", () => {
  const weekday: WorkingCalendar = {
    id: "weekday-free-float",
    weeklyPattern: [
      ...(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"] as const).map(dayOfWeek => ({
        dayOfWeek, dayType: "WORKING",
        workingHours: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
      })),
      { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
      { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
    ]
  };

  it("calculates free float against the earliest successor constraint", () => {
    const result = calculateCalendarCpm(
      [
        { id: "A", durationHours: 2, calendarId: "weekday-free-float" },
        { id: "B", durationHours: 4, calendarId: "weekday-free-float" },
        { id: "C", durationHours: 1, calendarId: "weekday-free-float" }
      ],
      [
        { predecessorId: "A", successorId: "C", type: "FS" },
        { predecessorId: "B", successorId: "C", type: "FS" }
      ],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [weekday] }
    );
    expect(result.tasks.find(task => task.id === "A")?.totalFloatHours).toBe(2);
    expect(result.tasks.find(task => task.id === "A")?.freeFloatHours).toBe(2);
    expect(result.tasks.find(task => task.id === "B")?.freeFloatHours).toBe(0);
    expect(result.tasks.find(task => task.id === "C")?.freeFloatHours).toBe(0);
  });

  it("uses total float as free float for terminal activities", () => {
    const result = calculateCalendarCpm(
      [{ id: "A", durationHours: 2, calendarId: "weekday-free-float" }],
      [],
      { projectStart: "2026-01-05T08:00:00.000Z", calendars: [weekday] }
    );
    expect(result.tasks[0].freeFloatHours).toBe(result.tasks[0].totalFloatHours);
  });
});
