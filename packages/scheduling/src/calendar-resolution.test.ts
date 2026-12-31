import { describe, expect, it } from "vitest";
import type { WorkCalendar } from "../../project-model/src/index.js";
import { resolveWorkCalendars } from "./calendar-resolution";

const weekdays = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

function baseCalendar(): WorkCalendar {
  return {
    id: "base",
    name: "Base",
    workingWeekdays: [1, 2, 3, 4, 5],
    holidays: [],
    exceptions: [],
    weeklyPattern: weekdays.map(dayOfWeek => ({
      dayOfWeek,
      dayType: ["SATURDAY", "SUNDAY"].includes(dayOfWeek) ? "NON_WORKING" : "WORKING",
      workingHours: ["SATURDAY", "SUNDAY"].includes(dayOfWeek)
        ? [] : [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]
    }))
  };
}

describe("resolveWorkCalendars", () => {
  it("inherits DEFAULT days and parent exceptions, applying child overrides", () => {
    const base = baseCalendar();
    base.dateRanges = [{
      fromDate: "2027-01-01", toDate: "2027-01-01",
      working: false, workingHours: []
    }];
    const child: WorkCalendar = {
      id: "child", name: "Child", baseCalendarId: "base",
      workingWeekdays: [], holidays: [], exceptions: [],
      weeklyPattern: [
        { dayOfWeek: "MONDAY", dayType: "DEFAULT", workingHours: [] },
        { dayOfWeek: "TUESDAY", dayType: "NON_WORKING", workingHours: [] }
      ],
      dateRanges: [
        { fromDate: "2027-01-01", toDate: "2027-01-01", working: true,
          workingHours: [{ start: "09:00", end: "13:00" }] },
        { fromDate: "2027-01-02", toDate: "2027-01-02", working: true,
          workingHours: [{ start: "08:00", end: "12:00" }] }
      ]
    };

    const result = resolveWorkCalendars([child, base]);
    const resolved = result.calendars.find(calendar => calendar.id === "child")!;
    expect(resolved.weeklyPattern.find(day => day.dayOfWeek === "MONDAY")?.workingHours)
      .toEqual([{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }]);
    expect(resolved.weeklyPattern.find(day => day.dayOfWeek === "TUESDAY")?.dayType).toBe("NON_WORKING");
    expect(resolved.dateRanges).toHaveLength(2);
    expect(resolved.dateRanges?.[0]).toMatchObject({
      fromDate: "2027-01-01", working: true,
      workingHours: [{ start: "09:00", end: "13:00" }]
    });
    expect(result.issues).toEqual([]);
  });

  it("resolves a child even when it appears before its parent", () => {
    const child: WorkCalendar = {
      id: "child", name: "Child", baseCalendarId: "base",
      workingWeekdays: [], holidays: [], exceptions: []
    };
    const result = resolveWorkCalendars([child, baseCalendar()]);
    expect(result.calendars[0].weeklyPattern).toHaveLength(7);
    expect(result.calendars[0].weeklyPattern.find(day => day.dayOfWeek === "FRIDAY")?.dayType)
      .toBe("WORKING");
  });

  it("rejects missing parents, inheritance cycles, duplicate IDs and invalid days", () => {
    const orphan: WorkCalendar = {
      id: "orphan", name: "Orphan", baseCalendarId: "missing",
      workingWeekdays: [], holidays: [], exceptions: []
    };
    expect(() => resolveWorkCalendars([orphan])).toThrow(/missing base calendar/i);

    const a: WorkCalendar = {
      id: "a", name: "A", baseCalendarId: "b", workingWeekdays: [], holidays: [], exceptions: []
    };
    const b: WorkCalendar = {
      id: "b", name: "B", baseCalendarId: "a", workingWeekdays: [], holidays: [], exceptions: []
    };
    expect(() => resolveWorkCalendars([a, b])).toThrow(/cycle/i);
    expect(() => resolveWorkCalendars([baseCalendar(), baseCalendar()])).toThrow(/duplicate/i);

    const invalid = baseCalendar();
    invalid.weeklyPattern = [{ dayOfWeek: "FUNDAY", dayType: "WORKING", workingHours: [] }];
    expect(() => resolveWorkCalendars([invalid])).toThrow(/weekday/i);
  });

  it("does not invent working hours for a root calendar with DEFAULT days", () => {
    const root: WorkCalendar = {
      id: "root", name: "Root", workingWeekdays: [], holidays: [], exceptions: [],
      weeklyPattern: [{ dayOfWeek: "MONDAY", dayType: "DEFAULT", workingHours: [] }]
    };
    const result = resolveWorkCalendars([root]);
    expect(result.calendars[0].weeklyPattern.find(day => day.dayOfWeek === "MONDAY"))
      .toMatchObject({ dayType: "NON_WORKING", workingHours: [] });
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].code).toBe("CALENDAR_DEFAULT_DAY_WITHOUT_PARENT");
  });
});
