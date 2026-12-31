import type { WorkCalendar } from "../../project-model/src/index.js";
import type { WorkingCalendar } from "./index.js";

export interface CalendarResolutionIssue {
  code: string;
  calendarId: string;
  message: string;
}

export interface CalendarResolutionResult {
  calendars: WorkingCalendar[];
  issues: CalendarResolutionIssue[];
}

/**
 * Resolves BuildPlan calendar inheritance into complete weekly schedules.
 *
 * A child day marked DEFAULT inherits the parent's day definition. Explicit
 * WORKING/NON_WORKING definitions replace the parent definition. Exceptions
 * are inherited and child exceptions with the same date range replace them.
 * No working hours or time zone are invented.
 */
export function resolveWorkCalendars(source: WorkCalendar[]): CalendarResolutionResult {
  const byId = new Map(source.map(calendar => [calendar.id, calendar]));
  if (byId.size !== source.length) throw new Error("Duplicate calendar ID");
  for (const calendar of source) {
    if (!calendar.id.trim()) throw new Error("Calendar ID cannot be empty");
    if (calendar.baseCalendarId && !byId.has(calendar.baseCalendarId)) {
      throw new Error(`Calendar ${calendar.id} references missing base calendar ${calendar.baseCalendarId}`);
    }
  }

  const state = new Map<string, "visiting" | "done">();
  const resolved = new Map<string, WorkingCalendar>();
  const issues: CalendarResolutionIssue[] = [];
  const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;

  const visit = (id: string): WorkingCalendar => {
    const prior = state.get(id);
    if (prior === "visiting") throw new Error(`Calendar inheritance cycle detected at ${id}`);
    const cached = resolved.get(id);
    if (cached) return cached;
    state.set(id, "visiting");
    const current = byId.get(id)!;
    const parent = current.baseCalendarId ? visit(current.baseCalendarId) : undefined;
    const ownDays = current.weeklyPattern ?? [];
    const ownByDay = new Map<string, (typeof ownDays)[number]>();
    for (const day of ownDays) {
      if (!days.includes(day.dayOfWeek as typeof days[number])) {
        throw new Error(`Calendar ${id} has an invalid weekday: ${day.dayOfWeek}`);
      }
      if (ownByDay.has(day.dayOfWeek)) throw new Error(`Calendar ${id} has duplicate weekday ${day.dayOfWeek}`);
      ownByDay.set(day.dayOfWeek, day);
    }

    const weeklyPattern = days.map(dayOfWeek => {
      const own = ownByDay.get(dayOfWeek);
      const inherited = parent?.weeklyPattern.find(day => day.dayOfWeek === dayOfWeek);
      const dayType = (own?.dayType ?? "DEFAULT").toUpperCase().replace(/[ -]/g, "_");
      if (!own || dayType === "DEFAULT") {
        if (inherited) return { ...inherited, workingHours: [...inherited.workingHours] };
        if (own && dayType === "DEFAULT") {
          issues.push({
            code: "CALENDAR_DEFAULT_DAY_WITHOUT_PARENT",
            calendarId: id,
            message: `${dayOfWeek} is DEFAULT but no parent definition exists; it is treated as non-working pending review.`
          });
        }
        return { dayOfWeek, dayType: "NON_WORKING", workingHours: [] };
      }
      if (dayType === "WORKING") {
        return { dayOfWeek, dayType: "WORKING", workingHours: own.workingHours.map(range => ({ ...range })) };
      }
      if (dayType === "NON_WORKING") {
        return { dayOfWeek, dayType: "NON_WORKING", workingHours: [] };
      }
      throw new Error(`Calendar ${id} has unsupported day type '${own.dayType}' for ${dayOfWeek}`);
    });

    const inheritedRanges = parent?.dateRanges ?? [];
    const explicitRanges = current.dateRanges ?? [];
    const ownRanges = explicitRanges.length > 0
      ? explicitRanges.map(range => ({
          fromDate: range.fromDate,
          toDate: range.toDate,
          working: range.working,
          workingHours: range.working ? range.workingHours.map(hours => ({ ...hours })) : []
        }))
      : current.exceptions.map(exception => {
          const date = exception.date;
          const weekday = days[new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0
            ? 6 : new Date(`${date}T00:00:00.000Z`).getUTCDay() - 1];
          const weekly = weeklyPattern.find(day => day.dayOfWeek === weekday);
          return {
            fromDate: date,
            toDate: date,
            working: exception.working,
            workingHours: exception.working ? (weekly?.workingHours ?? []).map(hours => ({ ...hours })) : []
          };
        });
    for (const range of ownRanges) {
      for (const date of [range.fromDate, range.toDate]) {
        if (date && (!/^\\d{4}-\\d{2}-\\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)))) {
          throw new Error(`Calendar ${id} has an invalid exception date: ${date}`);
        }
      }
      if (range.fromDate && range.toDate && range.fromDate > range.toDate) {
        throw new Error(`Calendar ${id} has a date exception with an inverted range`);
      }
    }
    const rangeKey = (range: { fromDate?: string; toDate?: string }) =>
      `${range.fromDate ?? ""}/${range.toDate ?? ""}`;
    const ownKeys = new Set(ownRanges.map(rangeKey));
    const dateRanges = [
      ...inheritedRanges.filter(range => !ownKeys.has(rangeKey(range))),
      ...ownRanges
    ];

    const result: WorkingCalendar = { id, weeklyPattern, dateRanges };
    resolved.set(id, result);
    state.set(id, "done");
    return result;
  };

  for (const calendar of source) visit(calendar.id);
  return { calendars: source.map(calendar => resolved.get(calendar.id)!), issues };
}
