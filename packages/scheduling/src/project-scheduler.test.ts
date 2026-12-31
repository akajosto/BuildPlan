import { describe, expect, it } from "vitest";
import type { Project } from "../../project-model/src/index.js";
import { calculateProjectCalendarCpm } from "./project-scheduler";

function projectFixture(): Project {
  const weekday = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"];
  return {
    schemaVersion: 1,
    id: "project",
    code: "TEST",
    name: "Calendar conversion test",
    status: "planned",
    startDate: "2026-01-05T08:00:00",
    scheduleProfile: "microsoft-project",
    minutesPerDay: 480,
    minutesPerWeek: 2400,
    wbs: [{ id: "wbs", code: "1", name: "Works", sortOrder: 0 }],
    activities: [
      {
        id: "A", wbsId: "wbs", code: "A", name: "Excavate",
        duration: 1, durationUnit: "day", progressMethod: "duration",
        percentComplete: 0, physicalPercentComplete: 0
      },
      {
        id: "B", wbsId: "wbs", code: "B", name: "Concrete",
        duration: 0.5, durationUnit: "day", progressMethod: "duration",
        percentComplete: 0, physicalPercentComplete: 0
      }
    ],
    relationships: [{
      id: "AB", predecessorId: "A", successorId: "B",
      type: "FS", lag: 0.25, lagUnit: "day"
    }],
    calendars: [{
      id: "standard", name: "Standard", defaultCalendar: true,
      workingWeekdays: [1, 2, 3, 4, 5], holidays: [], exceptions: [],
      weeklyPattern: [
        ...weekday.map(dayOfWeek => ({
          dayOfWeek, dayType: "WORKING",
          workingHours: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
        })),
        { dayOfWeek: "SATURDAY", dayType: "NON_WORKING", workingHours: [] },
        { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
      ]
    }],
    baselines: [],
    statusUpdates: []
  };
}

describe("calculateProjectCalendarCpm", () => {
  it("converts project days and relationship lag using the imported minutes-per-day setting", () => {
    const result = calculateProjectCalendarCpm(projectFixture(), "2026-01-05T08:00:00.000Z");
    expect(result.tasks.find(task => task.id === "A")?.earlyFinish)
      .toBe("2026-01-05T17:00:00.000Z");
    expect(result.tasks.find(task => task.id === "B")?.earlyStart)
      .toBe("2026-01-06T10:00:00.000Z");
    expect(result.tasks.find(task => task.id === "B")?.earlyFinish)
      .toBe("2026-01-06T15:00:00.000Z");
    expect(result.calendarResolutionIssues).toEqual([]);
  });

  it("uses the default project calendar when an activity has no explicit calendar", () => {
    const project = projectFixture();
    const result = calculateProjectCalendarCpm(project, "2026-01-05T08:00:00.000Z");
    expect(result.tasks).toHaveLength(2);
  });

  it("rejects missing conversion settings and unresolved calendars", () => {
    const noMinutes = projectFixture();
    delete noMinutes.minutesPerDay;
    expect(() => calculateProjectCalendarCpm(noMinutes, "2026-01-05T08:00:00Z"))
      .toThrow(/minutesPerDay/i);

    const noCalendar = projectFixture();
    noCalendar.calendars[0].defaultCalendar = false;
    expect(() => calculateProjectCalendarCpm(noCalendar, "2026-01-05T08:00:00Z"))
      .toThrow(/working calendar/i);
  });
});
