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
  if (report.sourceFormat === report.targetFormat) {
    throw new Error("Source and target formats must differ");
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
