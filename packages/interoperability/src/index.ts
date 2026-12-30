export type ScheduleFileFormat =
  | "mpp"
  | "mspdi"
  | "mpx"
  | "xer"
  | "pmxml"
  | "p3"
  | "asta-pp"
  | "ganttproject"
  | "csv"
  | "buildplan";

export type ConversionDirection = "import" | "export";
export type IssueSeverity = "info" | "warning" | "error";
export type MappedEntityType =
  | "project"
  | "wbs"
  | "activity"
  | "relationship"
  | "calendar"
  | "resource"
  | "assignment"
  | "baseline";

export interface CompatibilityIssue {
  code: string;
  severity: IssueSeverity;
  entityType?: MappedEntityType;
  externalId?: string;
  field?: string;
  message: string;
  resolution?: string;
}

export interface ExternalIdMapping {
  entityType: MappedEntityType;
  buildPlanId: string;
  externalId: string;
}

export interface ConversionReport {
  direction: ConversionDirection;
  sourceFormat: ScheduleFileFormat;
  targetFormat: ScheduleFileFormat;
  createdAt: string;
  sourceFileName?: string;
  sourceSha256?: string;
  mappings: ExternalIdMapping[];
  issues: CompatibilityIssue[];
  counts: Partial<Record<MappedEntityType, number>>;
}

export interface ConversionAssessment {
  blocking: boolean;
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

/**
 * Validates the report metadata before it is stored alongside an imported
 * project or shown to a user. The original source file must be retained by
 * the caller; this report is not a replacement for that file.
 */
export function validateConversionReport(report: ConversionReport): ConversionReport {
  if (!Number.isFinite(Date.parse(report.createdAt))) {
    throw new Error("Conversion report requires a valid creation timestamp");
  }
  const mappingKeys = new Set<string>();
  for (const mapping of report.mappings) {
    if (!mapping.buildPlanId.trim() || !mapping.externalId.trim()) {
      throw new Error("ID mappings require non-empty BuildPlan and external IDs");
    }
    const key = `${mapping.entityType}:${mapping.externalId}`;
    if (mappingKeys.has(key)) throw new Error("Duplicate external ID mapping");
    mappingKeys.add(key);
  }

  for (const issue of report.issues) {
    if (!issue.code.trim() || !issue.message.trim()) {
      throw new Error("Compatibility issues require a code and message");
    }
  }
  for (const [entityType, count] of Object.entries(report.counts)) {
    if (count !== undefined && (!Number.isInteger(count) || count < 0)) {
      throw new Error(`Invalid converted entity count for ${entityType}`);
    }
  }
  return report;
}

/** Summarises compatibility issues without hiding any individual issue. */
export function assessConversion(report: ConversionReport): ConversionAssessment {
  const errorCount = report.issues.filter(issue => issue.severity === "error").length;
  const warningCount = report.issues.filter(issue => issue.severity === "warning").length;
  const infoCount = report.issues.filter(issue => issue.severity === "info").length;
  return {
    blocking: errorCount > 0,
    errorCount,
    warningCount,
    infoCount
  };
}


import type {
  Project,
  WbsNode,
  Activity,
  ActivityRelationship,
  WorkCalendar,
  Resource,
  ResourceAssignment,
  Baseline
} from "../../project-model/src/index.js";

export interface MpxjImportEnvelope {
  schemaVersion: number;
  adapterVersion: string;
  sourceFormat: ScheduleFileFormat;
  sourceFileName: string;
  sourceSha256: string;
  project: {
    id: string;
    externalId: string | null;
    code: string;
    name: string;
    startDate: string | null;
    dataDate: string | null;
  };
  wbs: Array<{
    id: string; externalId: string; parentId: string | null;
    code: string; name: string; sortOrder: number;
  }>;
  activities: Array<{
    id: string; externalId: string; wbsId: string | null;
    code: string; name: string; durationDays: number; sourceDurationValue?: number | null; sourceDurationUnit?: string | null; cost?: number | null; calendarExternalId?: string | null;
    plannedStart: string | null; plannedFinish: string | null;
    actualStart: string | null; actualFinish: string | null;
    percentComplete: number; remainingDurationDays: number;
    notes: string | null;
  }>;
  relationships: Array<{
    id: string; externalId: string; predecessorId: string;
    successorId: string; type: "FS" | "SS" | "FF" | "SF"; lagDays: number; sourceLagValue?: number | null; sourceLagUnit?: string | null;
  }>;
  calendars: Array<{
    id: string; externalId: string; name: string; parentId: string | null;
    defaultCalendar: boolean;
    weeklyPattern: Array<{
      dayOfWeek: string; dayType: string;
      workingHours: Array<{ start: string; end: string }>;
    }>;
    exceptions: Array<{
      name: string | null; fromDate: string | null; toDate: string | null;
      working: boolean; workingHours: Array<{ start: string; end: string }>;
    }>;
  }>;
  resources: Array<{
    id: string; externalId: string; parentId: string | null;
    code: string | null; name: string; type: string | null;
    defaultUnits: number; maxUnits: number; standardRateAmount: number | null;
    calendarId: string | null; notes: string | null;
  }>;
  assignments: Array<{
    id: string; externalId: string; taskId: string; resourceId: string;
    units: number; workDays: number; actualWorkDays: number;
    remainingWorkDays: number; cost: number | null;
    start: string | null; finish: string | null; notes: string | null;
  }>;
  baselines: Array<{
    baselineNumber: number; id: string; name: string;
    recordedDate: string | null; projectStart: string | null;
    projectFinish: string | null;
    activities: Array<{
      activityId: string; plannedStart: string | null;
      plannedFinish: string | null; durationDays: number;
      workDays: number; cost: number | null;
    }>;
  }>;
  issues: Array<{
    code: string; severity: IssueSeverity; entityType: string | null;
    externalId: string | null; field: string | null; message: string;
    resolution: string | null;
  }>;
}

export interface MpxjConversionResult {
  project: Project | null;
  report: ConversionReport;
}

/**
 * Converts the adapter envelope into the BuildPlan canonical model.
 * Missing WBS links are retained under a clearly identified synthetic WBS;
 * missing project start dates block project creation rather than inventing one.
 */
export function convertMpxjEnvelope(
  envelope: MpxjImportEnvelope,
  createdAt = new Date().toISOString()
): MpxjConversionResult {
  if (envelope.schemaVersion !== 1) {
    throw new Error(`Unsupported MPXJ envelope schema version: ${envelope.schemaVersion}`);
  }
  if (!envelope.project || !Array.isArray(envelope.activities) ||
      !Array.isArray(envelope.wbs) || !Array.isArray(envelope.relationships) ||
      !Array.isArray(envelope.calendars) || !Array.isArray(envelope.resources) ||
      !Array.isArray(envelope.assignments) || !Array.isArray(envelope.baselines) ||
      !Array.isArray(envelope.issues)) {
    throw new Error("MPXJ envelope is incomplete or malformed");
  }

  const issues: CompatibilityIssue[] = envelope.issues.map(issue => ({
    code: issue.code,
    severity: issue.severity,
    entityType: issue.entityType === "task" ? "activity" : (issue.entityType as MappedEntityType | null) ?? undefined,
    externalId: issue.externalId ?? undefined,
    field: issue.field ?? undefined,
    message: issue.message,
    resolution: issue.resolution ?? undefined
  }));
  const mappings: ExternalIdMapping[] = [];
  const addMapping = (entityType: MappedEntityType, buildPlanId: string, externalId: string) => {
    mappings.push({ entityType, buildPlanId, externalId });
  };

  addMapping("project", envelope.project.id, envelope.project.externalId ?? envelope.sourceFileName);
  const wbs: WbsNode[] = envelope.wbs.map(node => {
    addMapping("wbs", node.id, node.externalId);
    return {
      id: node.id, code: node.code, name: node.name,
      parentId: node.parentId ?? undefined, sortOrder: node.sortOrder
    };
  });

  const unassignedWbsId = `unassigned-wbs-${envelope.sourceSha256.slice(0, 16)}`;
  const missingWbsActivities = envelope.activities.filter(activity => !activity.wbsId);
  if (missingWbsActivities.length > 0) {
    wbs.push({
      id: unassignedWbsId, code: "UNASSIGNED", name: "Unassigned imported activities",
      sortOrder: wbs.length
    });
    issues.push({
      code: "ACTIVITIES_ASSIGNED_TO_IMPORT_WBS",
      severity: "warning",
      entityType: "activity",
      message: `${missingWbsActivities.length} activities had no source WBS and were grouped under a review node.`,
      resolution: "Assign these activities to the correct WBS before approving the imported programme."
    });
  }

  const calendarIdByExternalId = new Map(envelope.calendars.map(calendar => [calendar.externalId, calendar.id]));
  const activityIds = new Set(envelope.activities.map(activity => activity.id));
  const resourceIds = new Set(envelope.resources.map(resource => resource.id));
  const wbsIds = new Set(envelope.wbs.map(node => node.id));
  const calendarIds = new Set(envelope.calendars.map(calendar => calendar.id));

  for (const activity of envelope.activities) {
    if (activity.wbsId && !wbsIds.has(activity.wbsId)) {
      issues.push({
        code: "ACTIVITY_WBS_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "activity", externalId: activity.externalId, field: "wbsId",
        message: "An activity refers to a WBS node that is not present in the import envelope.",
        resolution: "Repair the source hierarchy or map the activity to a valid WBS node."
      });
    }
    if (activity.calendarExternalId && !calendarIdByExternalId.has(activity.calendarExternalId)) {
      issues.push({
        code: "ACTIVITY_CALENDAR_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "activity", externalId: activity.externalId, field: "calendarExternalId",
        message: "An activity refers to a calendar that is not present in the import envelope.",
        resolution: "Restore the missing source calendar or assign a valid calendar during import review."
      });
    }
  }
  for (const node of envelope.wbs) {
    if (node.parentId && !wbsIds.has(node.parentId)) {
      issues.push({
        code: "WBS_PARENT_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "wbs", externalId: node.externalId, field: "parentId",
        message: "A WBS node refers to a parent node that is not present in the import envelope.",
        resolution: "Repair the source WBS hierarchy before approving the import."
      });
    }
  }
  for (const calendar of envelope.calendars) {
    if (calendar.parentId && !calendarIds.has(calendar.parentId)) {
      issues.push({
        code: "CALENDAR_PARENT_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "calendar", externalId: calendar.externalId, field: "parentId",
        message: "A calendar refers to a base calendar that is not present in the import envelope.",
        resolution: "Restore the missing base calendar or review the calendar inheritance before approving the import."
      });
    }
  }
  for (const resource of envelope.resources) {
    if (resource.parentId && !resourceIds.has(resource.parentId)) {
      issues.push({
        code: "RESOURCE_PARENT_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "resource", externalId: resource.externalId, field: "parentId",
        message: "A resource refers to a parent resource that is not present in the import envelope.",
        resolution: "Restore the missing parent resource or repair the resource hierarchy."
      });
    }
    if (resource.calendarId && !calendarIds.has(resource.calendarId)) {
      issues.push({
        code: "RESOURCE_CALENDAR_REFERENCE_UNRESOLVED", severity: "error",
        entityType: "resource", externalId: resource.externalId, field: "calendarId",
        message: "A resource refers to a calendar that is not present in the import envelope.",
        resolution: "Restore the missing resource calendar or assign a valid calendar during import review."
      });
    }
  }

  const activities: Activity[] = envelope.activities.map(activity => {
    addMapping("activity", activity.id, activity.externalId);
    return {
      id: activity.id,
      externalIds: { [envelope.sourceFormat]: activity.externalId },
      wbsId: activity.wbsId ?? unassignedWbsId,
      code: activity.code,
      name: activity.name,
      duration: activity.durationDays,
      durationUnit: "day",
      sourceDuration: activity.sourceDurationValue == null || !activity.sourceDurationUnit
        ? undefined : { value: activity.sourceDurationValue, unit: activity.sourceDurationUnit },
      plannedCost: activity.cost ?? undefined,
      calendarId: activity.calendarExternalId ? calendarIdByExternalId.get(activity.calendarExternalId) : undefined,
      plannedStart: activity.plannedStart ?? undefined,
      plannedFinish: activity.plannedFinish ?? undefined,
      actualStart: activity.actualStart ?? undefined,
      actualFinish: activity.actualFinish ?? undefined,
      percentComplete: activity.percentComplete,
      physicalPercentComplete: 0,
      remainingDuration: activity.remainingDurationDays,
      progressMethod: "duration",
      notes: activity.notes ?? undefined
    };
  });

  for (const relation of envelope.relationships) {
    if (!activityIds.has(relation.predecessorId) || !activityIds.has(relation.successorId)) {
      issues.push({
        code: "RELATIONSHIP_ENDPOINT_UNRESOLVED", severity: "error",
        entityType: "relationship", externalId: relation.externalId,
        field: "predecessorId/successorId",
        message: "A relationship endpoint does not resolve to an imported activity.",
        resolution: "Review links to summary tasks or missing activities in the source schedule."
      });
    }
  }

  const relationships: ActivityRelationship[] = envelope.relationships.map(relation => {
    addMapping("relationship", relation.id, relation.externalId);
    return {
      id: relation.id, predecessorId: relation.predecessorId,
      successorId: relation.successorId, type: relation.type,
      lag: relation.lagDays, lagUnit: "day",
      sourceLag: relation.sourceLagValue == null || !relation.sourceLagUnit
        ? undefined : { value: relation.sourceLagValue, unit: relation.sourceLagUnit }
    };
  });

  const dayNumber: Record<string, number> = {
    SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3,
    THURSDAY: 4, FRIDAY: 5, SATURDAY: 6
  };
  const calendars: WorkCalendar[] = envelope.calendars.map(calendar => {
    addMapping("calendar", calendar.id, calendar.externalId);
    const workingWeekdays = calendar.weeklyPattern
      .filter(day => day.dayType === "WORKING")
      .map(day => dayNumber[day.dayOfWeek])
      .filter((day): day is number => day !== undefined);
    const dateRanges = calendar.exceptions.map(exception => ({
      name: exception.name ?? undefined,
      fromDate: exception.fromDate ?? undefined,
      toDate: exception.toDate ?? undefined,
      working: exception.working,
      workingHours: exception.workingHours
    }));
    const holidays = calendar.exceptions
      .filter(exception => !exception.working && exception.fromDate && exception.fromDate === exception.toDate)
      .map(exception => exception.fromDate as string);
    return {
      id: calendar.id,
      name: calendar.name,
      workingWeekdays,
      holidays,
      exceptions: calendar.exceptions
        .filter(exception => exception.fromDate && exception.fromDate === exception.toDate)
        .map(exception => ({ date: exception.fromDate as string, working: exception.working })),
      baseCalendarId: calendar.parentId ?? undefined,
      defaultCalendar: calendar.defaultCalendar,
      weeklyPattern: calendar.weeklyPattern,
      dateRanges
    };
  });

  const resources: Resource[] = envelope.resources.map(resource => {
    addMapping("resource", resource.id, resource.externalId);
    const sourceType = resource.type?.toUpperCase();
    const type: Resource["type"] =
      sourceType === "WORK" ? "work" :
      sourceType === "MATERIAL" ? "material" :
      sourceType === "COST" ? "cost" : "unknown";
    return {
      id: resource.id,
      externalIds: { [envelope.sourceFormat]: resource.externalId },
      parentId: resource.parentId ?? undefined,
      code: resource.code ?? undefined,
      name: resource.name,
      type,
      defaultUnits: resource.defaultUnits,
      maxUnits: resource.maxUnits,
      standardRateAmount: resource.standardRateAmount ?? undefined,
      calendarId: resource.calendarId ?? undefined,
      notes: resource.notes ?? undefined
    };
  });

  for (const assignment of envelope.assignments) {
    if (!activityIds.has(assignment.taskId) || !resourceIds.has(assignment.resourceId)) {
      issues.push({
        code: "ASSIGNMENT_ENDPOINT_UNRESOLVED", severity: "error",
        entityType: "assignment", externalId: assignment.externalId,
        field: "taskId/resourceId",
        message: "A resource assignment refers to a missing activity or resource.",
        resolution: "Restore the missing source entity or repair the assignment before approving the import."
      });
    }
  }

  const assignments: ResourceAssignment[] = envelope.assignments.map(assignment => {
    addMapping("assignment", assignment.id, assignment.externalId);
    return {
      id: assignment.id,
      externalIds: { [envelope.sourceFormat]: assignment.externalId },
      activityId: assignment.taskId,
      resourceId: assignment.resourceId,
      units: assignment.units,
      workDays: assignment.workDays,
      actualWorkDays: assignment.actualWorkDays,
      remainingWorkDays: assignment.remainingWorkDays,
      cost: assignment.cost ?? undefined,
      start: assignment.start ?? undefined,
      finish: assignment.finish ?? undefined,
      notes: assignment.notes ?? undefined
    };
  });

  for (const baseline of envelope.baselines) {
    for (const item of baseline.activities) {
      if (!activityIds.has(item.activityId)) {
        issues.push({
          code: "BASELINE_ACTIVITY_REFERENCE_UNRESOLVED", severity: "error",
          entityType: "baseline", externalId: String(baseline.baselineNumber),
          field: "activityId",
          message: "A baseline record refers to an activity that is not present in the import envelope.",
          resolution: "Restore the missing activity or exclude the orphan baseline record during import review."
        });
      }
    }
  }

  const baselines: Baseline[] = envelope.baselines.map(baseline => {
    addMapping("baseline", baseline.id, String(baseline.baselineNumber));
    return {
      id: baseline.id,
      name: baseline.name,
      baselineNumber: baseline.baselineNumber,
      recordedDate: baseline.recordedDate ?? undefined,
      data: baseline.activities.map(item => ({
        activityId: item.activityId,
        start: item.plannedStart ?? undefined,
        finish: item.plannedFinish ?? undefined,
        duration: item.durationDays,
        work: item.workDays,
        cost: item.cost ?? undefined
      }))
    };
  });

  const startDate = envelope.project.startDate ??
    envelope.activities.map(activity => activity.plannedStart).filter((date): date is string => !!date).sort()[0];
  if (!startDate) {
    issues.push({
      code: "PROJECT_START_REQUIRED",
      severity: "error",
      entityType: "project",
      field: "startDate",
      message: "The source schedule has no project or activity start date.",
      resolution: "Set the project start date in the source file and import again."
    });
  }

  const project: Project | null = startDate ? {
    schemaVersion: 1,
    id: envelope.project.id,
    code: envelope.project.code,
    name: envelope.project.name,
    status: activities.some(activity => activity.percentComplete > 0 || activity.actualStart)
      ? "active" : "planned",
    startDate,
    dataDate: envelope.project.dataDate ?? undefined,
    scheduleProfile: envelope.sourceFormat === "xer" || envelope.sourceFormat === "pmxml"
      ? "primavera-p6"
      : envelope.sourceFormat === "mpp" || envelope.sourceFormat === "mspdi" || envelope.sourceFormat === "mpx"
        ? "microsoft-project" : "buildplan-native",
    wbs, activities, relationships, calendars, resources, assignments, baselines,
    statusUpdates: []
  } : null;

  const report: ConversionReport = validateConversionReport({
    direction: "import",
    sourceFormat: envelope.sourceFormat,
    targetFormat: "buildplan",
    createdAt,
    sourceFileName: envelope.sourceFileName,
    sourceSha256: envelope.sourceSha256,
    mappings,
    issues,
    counts: {
      project: project ? 1 : 0,
      wbs: wbs.length,
      activity: activities.length,
      relationship: relationships.length,
      calendar: calendars.length,
      resource: resources.length,
      assignment: assignments.length,
      baseline: baselines.length
    }
  });
  return { project, report };
}
