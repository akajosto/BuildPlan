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
