export interface ScheduleTask {
  id: string;
  duration: number;
}
export interface ScheduleLink {
  predecessorId: string;
  successorId: string;
  type: "FS";
  lag?: number;
}
export interface ScheduledTask extends ScheduleTask {
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  critical: boolean;
}
export interface CpmResult {
  tasks: ScheduledTask[];
  projectDuration: number;
  criticalTaskIds: string[];
}

/**
 * CPM for an acyclic FS-only network on a continuous day axis.
 * No calendars, constraints, actuals, SS/FF/SF or split activities yet.
 */
export function calculateFsCpm(tasks: ScheduleTask[], links: ScheduleLink[]): CpmResult {
  const byId = new Map(tasks.map(t => [t.id, t]));
  if (byId.size !== tasks.length) throw new Error("Duplicate task ID");
  for (const task of tasks) {
    if (!task.id.trim()) throw new Error("Task ID cannot be empty");
    if (!Number.isFinite(task.duration) || task.duration < 0) {
      throw new Error(`Invalid duration for ${task.id}`);
    }
  }
  for (const link of links) {
    if (!byId.has(link.predecessorId) || !byId.has(link.successorId)) {
      throw new Error("Relationship references an unknown task");
    }
    if (link.predecessorId === link.successorId) throw new Error("Self-dependency is not allowed");
    if (link.lag !== undefined && !Number.isFinite(link.lag)) {
      throw new Error("Relationship lag must be a finite number");
    }
  }

  const incoming = new Map(tasks.map(t => [t.id, [] as ScheduleLink[]]));
  const outgoing = new Map(tasks.map(t => [t.id, [] as ScheduleLink[]]));
  for (const link of links) {
    incoming.get(link.successorId)!.push(link);
    outgoing.get(link.predecessorId)!.push(link);
  }

  const indegree = new Map(tasks.map(t => [t.id, incoming.get(t.id)!.length]));
  const queue = tasks.filter(t => indegree.get(t.id) === 0).map(t => t.id);
  const order: string[] = [];
  // Use a moving head rather than shift(), avoiding repeated array re-indexing.
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    order.push(id);
    for (const edge of outgoing.get(id)!) {
      const next = indegree.get(edge.successorId)! - 1;
      indegree.set(edge.successorId, next);
      if (next === 0) queue.push(edge.successorId);
    }
  }
  if (order.length !== tasks.length) throw new Error("Dependency cycle detected");

  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of order) {
    const task = byId.get(id)!;
    const start = Math.max(0, ...incoming.get(id)!.map(e => ef.get(e.predecessorId)! + (e.lag ?? 0)));
    es.set(id, start);
    ef.set(id, start + task.duration);
  }
  const projectDuration = Math.max(0, ...ef.values());
  const lf = new Map<string, number>();
  const ls = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const task = byId.get(id)!;
    const successors = outgoing.get(id)!;
    const finish = successors.length
      ? Math.min(...successors.map(e => ls.get(e.successorId)! - (e.lag ?? 0)))
      : projectDuration;
    lf.set(id, finish);
    ls.set(id, finish - task.duration);
  }

  const result = tasks.map(task => {
    const totalFloat = Math.max(0, ls.get(task.id)! - es.get(task.id)!);
    return {
      ...task,
      earlyStart: es.get(task.id)!,
      earlyFinish: ef.get(task.id)!,
      lateStart: ls.get(task.id)!,
      lateFinish: lf.get(task.id)!,
      totalFloat,
      critical: Math.abs(totalFloat) < 1e-9
    };
  });
  return { tasks: result, projectDuration, criticalTaskIds: result.filter(t => t.critical).map(t => t.id) };
}


/** A resolved calendar used by calendar arithmetic. Dates and times are interpreted in UTC. */
export interface WorkingCalendar {
  id: string;
  weeklyPattern: Array<{
    dayOfWeek: "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY" | "SUNDAY";
    dayType: string;
    workingHours: Array<{ start: string; end: string }>;
  }>;
  dateRanges?: Array<{
    fromDate?: string;
    toDate?: string;
    working: boolean;
    workingHours: Array<{ start: string; end: string }>;
  }>;
}

const DAY_NAMES = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;
const DAY_MS = 86_400_000;

function parseClock(value: string, allowEndOfDay = false): number {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Invalid calendar time: ${value}`);
  const hours = Number(match[1]), minutes = Number(match[2]), seconds = Number(match[3] ?? 0);
  const isEndOfDay = hours === 24 && minutes === 0 && seconds === 0;
  if ((hours > 23 && !(allowEndOfDay && isEndOfDay)) || minutes > 59 || seconds > 59) {
    throw new Error(`Invalid calendar time: ${value}`);
  }
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function dayIntervals(date: Date, calendar: WorkingCalendar): Array<[number, number]> {
  const day = DAY_NAMES[date.getUTCDay()];
  const key = date.toISOString().slice(0, 10);
  const overrides = (calendar.dateRanges ?? []).filter(r =>
    (!r.fromDate || key >= r.fromDate) && (!r.toDate || key <= r.toDate)
  );
  const override = overrides[overrides.length - 1];
  const weekly = calendar.weeklyPattern.find(p => p.dayOfWeek === day);
  const hours = override ? (override.working ? override.workingHours : [])
    : weekly && /WORKING/i.test(weekly.dayType) && !/NON[_ -]?WORKING/i.test(weekly.dayType)
      ? weekly.workingHours : [];
  const intervals = hours.map(h => [parseClock(h.start), parseClock(h.end, true)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < intervals.length; i++) {
    if (intervals[i][0] >= intervals[i][1] || (i > 0 && intervals[i][0] < intervals[i - 1][1])) {
      throw new Error(`Invalid or overlapping working hours for ${key}`);
    }
  }
  return intervals;
}

/**
 * Adds working hours using a resolved calendar. A positive value moves forward;
 * a negative value moves backward. The start is an ISO timestamp; calendar
 * working-hour ranges are interpreted as UTC clock times. Calendar inheritance
 * and timezone conversion must be resolved by the caller before this function.
 */
export function addWorkingHours(startIso: string, amount: number, calendar: WorkingCalendar): string {
  if (!Number.isFinite(amount)) throw new Error("Working-hour amount must be finite");
  if (!calendar.id) throw new Error("Calendar ID cannot be empty");
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid start timestamp");
  if (amount === 0) return start.toISOString();
  let remaining = Math.abs(amount) * 3_600_000;
  const direction = amount > 0 ? 1 : -1;
  let cursor = start.getTime();
  // Bounded guard prevents malformed calendars from causing an infinite loop.
  for (let days = 0; days < 36600 && remaining > 0; days++) {
    const date = new Date(cursor);
    const intervals = dayIntervals(date, calendar);
    const absolute = intervals.map(([a, b]) => [
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) + a,
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) + b
    ] as [number, number]);
    const ordered = direction > 0 ? absolute : [...absolute].reverse();
    let advanced = false;
    for (const [rawStart, rawEnd] of ordered) {
      const lo = direction > 0 ? Math.max(cursor, rawStart) : Math.min(cursor, rawEnd);
      const available = direction > 0 ? rawEnd - lo : lo - rawStart;
      if (available <= 0) continue;
      const used = Math.min(remaining, available);
      cursor = direction > 0 ? lo + used : lo - used;
      remaining -= used;
      advanced = true;
      if (remaining <= 0) return new Date(cursor).toISOString();
    }
    if (!advanced || remaining > 0) {
      const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
      cursor = direction > 0 ? midnight + DAY_MS : midnight - 1;
    }
  }
  throw new Error("Calendar could not supply the requested working hours within 100 years");
}

/** Returns working hours in [startIso, finishIso) using the resolved calendar. */
export function workingHoursBetween(startIso: string, finishIso: string, calendar: WorkingCalendar): number {
  const start = new Date(startIso), finish = new Date(finishIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(finish.getTime())) throw new Error("Invalid timestamp");
  if (finish < start) return -workingHoursBetween(finishIso, startIso, calendar);
  let total = 0;
  const first = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const last = Date.UTC(finish.getUTCFullYear(), finish.getUTCMonth(), finish.getUTCDate());
  for (let day = first; day <= last; day += DAY_MS) {
    for (const [a, b] of dayIntervals(new Date(day), calendar)) {
      const lo = Math.max(day + a, start.getTime());
      const hi = Math.min(day + b, finish.getTime());
      if (hi > lo) total += hi - lo;
    }
  }
  return total / 3_600_000;
}


export interface CalendarScheduleTask {
  id: string;
  durationHours: number;
  calendarId: string;
}

export interface CalendarScheduleLink {
  predecessorId: string;
  successorId: string;
  type: "FS" | "SS" | "FF" | "SF";
  /** Lag in working hours, applied using the explicitly selected lag calendar. */
  lagHours?: number;
}

export interface CalendarForwardScheduleOptions {
  projectStart: string;
  calendars: WorkingCalendar[];
  /** Defaults to predecessor. No implicit software-specific lag convention. */
  lagCalendar?: "predecessor" | "successor";
}

export interface CalendarScheduledTask extends CalendarScheduleTask {
  earlyStart: string;
  earlyFinish: string;
}

export interface CalendarForwardScheduleResult {
  tasks: CalendarScheduledTask[];
  projectFinish: string;
}

/**
 * Calendar-aware forward pass for FS, SS, FF and SF relationships.
 * Durations and lags are working hours. This intentionally does not calculate
 * late dates, float or criticality; those require a separately verified
 * backward pass for heterogeneous calendars.
 */
export function calculateCalendarForwardSchedule(
  tasks: CalendarScheduleTask[],
  links: CalendarScheduleLink[],
  options: CalendarForwardScheduleOptions
): CalendarForwardScheduleResult {
  const byId = new Map(tasks.map(task => [task.id, task]));
  if (byId.size !== tasks.length) throw new Error("Duplicate task ID");
  const calendarById = new Map(options.calendars.map(calendar => [calendar.id, calendar]));
  if (calendarById.size !== options.calendars.length) throw new Error("Duplicate calendar ID");
  const projectStart = new Date(options.projectStart);
  if (Number.isNaN(projectStart.getTime())) throw new Error("Invalid project start timestamp");
  for (const task of tasks) {
    if (!task.id.trim()) throw new Error("Task ID cannot be empty");
    if (!Number.isFinite(task.durationHours) || task.durationHours < 0) {
      throw new Error(`Invalid duration for ${task.id}`);
    }
    if (!calendarById.has(task.calendarId)) throw new Error(`Unknown calendar for ${task.id}`);
  }
  for (const link of links) {
    if (!byId.has(link.predecessorId) || !byId.has(link.successorId)) {
      throw new Error("Relationship references an unknown task");
    }
    if (link.predecessorId === link.successorId) throw new Error("Self-dependency is not allowed");
    if (link.lagHours !== undefined && !Number.isFinite(link.lagHours)) {
      throw new Error("Relationship lag must be finite");
    }
    const lagCalendarId = options.lagCalendar === "successor"
      ? byId.get(link.successorId)!.calendarId
      : byId.get(link.predecessorId)!.calendarId;
    if (!calendarById.has(lagCalendarId)) throw new Error("Unknown lag calendar");
  }

  const incoming = new Map(tasks.map(task => [task.id, [] as CalendarScheduleLink[]]));
  const outgoing = new Map(tasks.map(task => [task.id, [] as CalendarScheduleLink[]]));
  for (const link of links) {
    incoming.get(link.successorId)!.push(link);
    outgoing.get(link.predecessorId)!.push(link);
  }
  const indegree = new Map(tasks.map(task => [task.id, incoming.get(task.id)!.length]));
  const queue = tasks.filter(task => indegree.get(task.id) === 0).map(task => task.id);
  const order: string[] = [];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    order.push(id);
    for (const edge of outgoing.get(id)!) {
      const next = indegree.get(edge.successorId)! - 1;
      indegree.set(edge.successorId, next);
      if (next === 0) queue.push(edge.successorId);
    }
  }
  if (order.length !== tasks.length) throw new Error("Dependency cycle detected");

  const scheduled = new Map<string, CalendarScheduledTask>();
  for (const id of order) {
    const task = byId.get(id)!;
    const taskCalendar = calendarById.get(task.calendarId)!;
    let earliest = projectStart.getTime();
    for (const link of incoming.get(id)!) {
      const predecessor = scheduled.get(link.predecessorId)!;
      const predecessorCalendar = calendarById.get(byId.get(link.predecessorId)!.calendarId)!;
      const lagCalendar = calendarById.get(
        options.lagCalendar === "successor" ? task.calendarId : predecessorCalendar.id
      )!;
      const lag = link.lagHours ?? 0;
      const reference = link.type === "SS" || link.type === "SF"
        ? predecessor.earlyStart : predecessor.earlyFinish;
      const lagged = addWorkingHours(reference, lag, lagCalendar);
      let candidateStart: string;
      if (link.type === "FS" || link.type === "SS") {
        candidateStart = lagged;
      } else {
        candidateStart = addWorkingHours(lagged, -task.durationHours, taskCalendar);
      }
      earliest = Math.max(earliest, new Date(candidateStart).getTime());
    }
    const earlyStart = nextWorkingInstant(new Date(earliest).toISOString(), taskCalendar);
    const earlyFinish = addWorkingHours(earlyStart, task.durationHours, taskCalendar);
    scheduled.set(id, { ...task, earlyStart, earlyFinish });
  }
  const result = tasks.map(task => scheduled.get(task.id)!);
  const projectFinish = result.reduce(
    (latest, task) => Math.max(latest, new Date(task.earlyFinish).getTime()),
    projectStart.getTime()
  );
  return { tasks: result, projectFinish: new Date(projectFinish).toISOString() };
}

/** Moves an instant to the next valid working instant without changing it when already working. */
function nextWorkingInstant(startIso: string, calendar: WorkingCalendar): string {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid start timestamp");
  let cursor = start.getTime();
  for (let days = 0; days < 36600; days++) {
    const date = new Date(cursor);
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    for (const [from, to] of dayIntervals(date, calendar)) {
      const intervalStart = midnight + from;
      const intervalEnd = midnight + to;
      if (cursor >= intervalStart && cursor < intervalEnd) return new Date(cursor).toISOString();
      if (cursor < intervalStart) return new Date(intervalStart).toISOString();
    }
    cursor = midnight + DAY_MS;
  }
  throw new Error("Calendar has no available working instant within 100 years");
}



export interface CalendarCriticalTask extends CalendarScheduledTask {
  lateStart: string;
  lateFinish: string;
  totalFloatHours: number;
  freeFloatHours: number;
  critical: boolean;
}

export interface CalendarCpmResult {
  tasks: CalendarCriticalTask[];
  projectStart: string;
  projectFinish: string;
  projectElapsedHours: number;
  criticalTaskIds: string[];
}

/**
 * Computes late dates and working-time total float from the calendar-aware
 * forward pass. Each activity's float is measured on its own resolved calendar.
 * The project finish is the latest early finish in the forward schedule.
 */
export function calculateCalendarCpm(
  tasks: CalendarScheduleTask[],
  links: CalendarScheduleLink[],
  options: CalendarForwardScheduleOptions
): CalendarCpmResult {
  const forward = calculateCalendarForwardSchedule(tasks, links, options);
  const byId = new Map(tasks.map(task => [task.id, task]));
  const calendarById = new Map(options.calendars.map(calendar => [calendar.id, calendar]));
  const outgoing = new Map(tasks.map(task => [task.id, [] as CalendarScheduleLink[]]));
  const incoming = new Map(tasks.map(task => [task.id, [] as CalendarScheduleLink[]]));
  for (const link of links) {
    outgoing.get(link.predecessorId)!.push(link);
    incoming.get(link.successorId)!.push(link);
  }

  const indegree = new Map(tasks.map(task => [task.id, incoming.get(task.id)!.length]));
  const queue = tasks.filter(task => indegree.get(task.id) === 0).map(task => task.id);
  const order: string[] = [];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    order.push(id);
    for (const edge of outgoing.get(id)!) {
      const next = indegree.get(edge.successorId)! - 1;
      indegree.set(edge.successorId, next);
      if (next === 0) queue.push(edge.successorId);
    }
  }
  if (order.length !== tasks.length) throw new Error("Dependency cycle detected");

  const forwardById = new Map(forward.tasks.map(task => [task.id, task]));
  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  const projectFinishMs = new Date(forward.projectFinish).getTime();

  for (const id of [...order].reverse()) {
    const task = byId.get(id)!;
    const taskCalendar = calendarById.get(task.calendarId)!;
    const successors = outgoing.get(id)!;
    let latestStart = Number.POSITIVE_INFINITY;

    if (successors.length === 0) {
      const terminalFinish = addWorkingHours(forward.projectFinish, 0, taskCalendar);
      const terminalStart = addWorkingHours(terminalFinish, -task.durationHours, taskCalendar);
      latestStart = new Date(previousWorkingBoundary(terminalStart, taskCalendar)).getTime();
    } else {
      for (const link of successors) {
        const successorTask = byId.get(link.successorId)!;
        const successorCalendar = calendarById.get(successorTask.calendarId)!;
        const lagCalendar = options.lagCalendar === "successor" ? successorCalendar : taskCalendar;
        const lag = link.lagHours ?? 0;
        const successorLateStart = lateStart.get(link.successorId)!;
        const successorLateFinish = lateFinish.get(link.successorId)!;
        let candidate: string;

        if (link.type === "FS") {
          const finishBound = addWorkingHours(new Date(successorLateStart).toISOString(), -lag, lagCalendar);
          const latestPredFinish = previousWorkingBoundary(finishBound, taskCalendar);
          candidate = addWorkingHours(latestPredFinish, -task.durationHours, taskCalendar);
        } else if (link.type === "SS") {
          const startBound = addWorkingHours(new Date(successorLateStart).toISOString(), -lag, lagCalendar);
          candidate = previousWorkingBoundary(startBound, taskCalendar);
        } else if (link.type === "FF") {
          const finishBound = addWorkingHours(new Date(successorLateFinish).toISOString(), -lag, lagCalendar);
          const latestPredFinish = previousWorkingBoundary(finishBound, taskCalendar);
          candidate = addWorkingHours(latestPredFinish, -task.durationHours, taskCalendar);
        } else {
          const startBound = addWorkingHours(new Date(successorLateFinish).toISOString(), -lag, lagCalendar);
          candidate = previousWorkingBoundary(startBound, taskCalendar);
        }
        const candidateMs = new Date(previousWorkingBoundary(candidate, taskCalendar)).getTime();
        if (!Number.isFinite(candidateMs)) throw new Error("Invalid backward-pass date");
        latestStart = Math.min(latestStart, candidateMs);
      }
    }

    if (!Number.isFinite(latestStart)) throw new Error("Could not calculate late start");
    const latestStartIso = new Date(latestStart).toISOString();
    const latestFinishIso = addWorkingHours(latestStartIso, task.durationHours, taskCalendar);
    lateStart.set(id, latestStart);
    lateFinish.set(id, new Date(latestFinishIso).getTime());
  }

  const result = forward.tasks.map(task => {
    const calendar = calendarById.get(task.calendarId)!;
    const ls = new Date(lateStart.get(task.id)!).toISOString();
    const lf = new Date(lateFinish.get(task.id)!).toISOString();
    const totalFloatHours = workingHoursBetween(task.earlyStart, ls, calendar);
    const successors = outgoing.get(task.id)!;
    const freeFloatHours = successors.length === 0
      ? totalFloatHours
      : Math.max(0, Math.min(...successors.map(link => {
          const successorTask = byId.get(link.successorId)!;
          const successor = forwardById.get(link.successorId)!;
          const successorCalendar = calendarById.get(successorTask.calendarId)!;
          const lagCalendar = options.lagCalendar === "successor" ? successorCalendar : calendar;
          const reference = link.type === "FS" || link.type === "FF"
            ? task.earlyFinish : task.earlyStart;
          const required = addWorkingHours(reference, link.lagHours ?? 0, lagCalendar);
          const actual = link.type === "FS" || link.type === "SS"
            ? successor.earlyStart : successor.earlyFinish;
          return workingHoursBetween(required, actual, calendar);
        })));
    return {
      ...task,
      lateStart: ls,
      lateFinish: lf,
      totalFloatHours,
      freeFloatHours,
      critical: Math.abs(totalFloatHours) < 1e-7
    };
  });
  const projectStart = new Date(options.projectStart).toISOString();
  return {
    tasks: result,
    projectStart,
    projectFinish: new Date(projectFinishMs).toISOString(),
    projectElapsedHours: (projectFinishMs - new Date(projectStart).getTime()) / 3_600_000,
    criticalTaskIds: result.filter(task => task.critical).map(task => task.id)
  };
}


/**
 * Returns the latest working-time boundary not later than the supplied instant.
 * Shift-end boundaries are retained: a task may be constrained to finish/start
 * at a shift boundary, while positive duration arithmetic resumes at the next
 * working interval.
 */
function previousWorkingBoundary(valueIso: string, calendar: WorkingCalendar): string {
  const value = new Date(valueIso);
  if (Number.isNaN(value.getTime())) throw new Error("Invalid backward-pass timestamp");
  let cursor = value.getTime();
  for (let days = 0; days < 36600; days++) {
    const date = new Date(cursor);
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const intervals = dayIntervals(date, calendar);
    for (const [from, to] of intervals) {
      const intervalStart = midnight + from;
      const intervalEnd = midnight + to;
      if (cursor >= intervalStart && cursor <= intervalEnd) return new Date(cursor).toISOString();
      if (cursor > intervalEnd) continue;
      if (cursor < intervalStart) break;
    }
    const earlier = intervals.filter(([, to]) => midnight + to < cursor);
    if (earlier.length) {
      return new Date(midnight + earlier[earlier.length - 1][1]).toISOString();
    }
    cursor = midnight - 1;
  }
  throw new Error("Calendar has no prior working boundary within 100 years");
}


export { resolveWorkCalendars } from "./calendar-resolution";
export type { CalendarResolutionIssue, CalendarResolutionResult } from "./calendar-resolution";

export { calculateProjectCalendarCpm } from "./project-scheduler";
