import type { Project } from "../../project-model/src/index.js";
import { calculateCalendarCpm } from "./index.js";
import { resolveWorkCalendars } from "./calendar-resolution";

/**
 * Runs the canonical BuildPlan project through the calendar-aware CPM engine.
 *
 * The caller must supply projectStartUtc after explicitly resolving the
 * source project's local time zone. BuildPlan does not infer a time zone.
 * Imported duration and lag values are in project days, converted using the
 * source project's minutesPerDay setting (not an assumed eight-hour day).
 */
export function calculateProjectCalendarCpm(
  project: Project,
  projectStartUtc: string
) {
  const minutesPerDay = project.minutesPerDay;
  if (minutesPerDay === undefined || !Number.isFinite(minutesPerDay) || minutesPerDay <= 0) {
    throw new Error("Project minutesPerDay is required to convert project-day durations into working hours");
  }
  if (!project.calendars.length) {
    throw new Error("At least one working calendar is required for calendar-aware scheduling");
  }

  const resolved = resolveWorkCalendars(project.calendars);
  const defaultCalendar = project.calendars.find(calendar => calendar.defaultCalendar);
  const calendarIds = new Set(resolved.calendars.map(calendar => calendar.id));

  const tasks = project.activities.map(activity => {
    const calendarId = activity.calendarId ?? defaultCalendar?.id;
    if (!calendarId || !calendarIds.has(calendarId)) {
      throw new Error(`Activity ${activity.id} has no resolvable working calendar`);
    }
    if (!Number.isFinite(activity.duration) || activity.duration < 0) {
      throw new Error(`Activity ${activity.id} has an invalid duration`);
    }
    return {
      id: activity.id,
      durationHours: activity.duration * minutesPerDay / 60,
      calendarId
    };
  });

  const links = project.relationships.map(relationship => {
    if (relationship.lagUnit !== "day") {
      throw new Error(`Relationship ${relationship.id} has an unsupported lag unit`);
    }
    if (!Number.isFinite(relationship.lag)) {
      throw new Error(`Relationship ${relationship.id} has an invalid lag`);
    }
    return {
      predecessorId: relationship.predecessorId,
      successorId: relationship.successorId,
      type: relationship.type,
      lagHours: relationship.lag * minutesPerDay / 60
    };
  });

  const result = calculateCalendarCpm(tasks, links, {
    projectStart: projectStartUtc,
    calendars: resolved.calendars
  });
  return { ...result, calendarResolutionIssues: resolved.issues };
}
