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

function parseClock(value: string): number {
  const match = /^(\\d{2}):(\\d{2})(?::(\\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Invalid calendar time: ${value}`);
  const hours = Number(match[1]), minutes = Number(match[2]), seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) throw new Error(`Invalid calendar time: ${value}`);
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
  const intervals = hours.map(h => [parseClock(h.start), parseClock(h.end)] as [number, number])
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
