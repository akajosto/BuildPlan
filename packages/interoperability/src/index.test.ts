import { describe, expect, it } from "vitest";
import { assessConversion, convertMpxjEnvelope, validateConversionReport } from "./index";

describe("conversion reports", () => {
  const report = {
    direction: "import" as const,
    sourceFormat: "mpp" as const,
    targetFormat: "buildplan" as const,
    createdAt: "2026-12-29T12:00:00.000Z",
    sourceFileName: "programme.mpp",
    sourceSha256: "a".repeat(64),
    mappings: [
      { entityType: "activity" as const, buildPlanId: "bp-001", externalId: "1001" }
    ],
    issues: [
      { code: "FIELD_UNSUPPORTED", severity: "warning" as const, field: "Text30",
        message: "A custom field could not be mapped.", resolution: "Review the source file." },
      { code: "TASK_INVALID", severity: "error" as const, entityType: "activity" as const,
        externalId: "1002", message: "An activity has an invalid duration." }
    ],
    counts: { activity: 12, wbs: 3 }
  };

  it("validates a report and preserves the supplied details", () => {
    expect(validateConversionReport(report)).toBe(report);
  });

  it("counts compatibility issues and marks errors as blocking", () => {
    expect(assessConversion(report)).toEqual({
      blocking: true, errorCount: 1, warningCount: 1, infoCount: 0
    });
  });

  it("does not block export for warnings alone", () => {
    const warningOnly = { ...report, issues: [report.issues[0]] };
    expect(assessConversion(warningOnly).blocking).toBe(false);
  });

  it("rejects duplicate source IDs for the same entity type", () => {
    expect(() => validateConversionReport({
      ...report,
      mappings: [report.mappings[0], { ...report.mappings[0], buildPlanId: "bp-002" }]
    })).toThrow(/duplicate external ID/i);
  });

  it("rejects invalid counts and missing issue descriptions", () => {
    expect(() => validateConversionReport({
      ...report, counts: { activity: -1 }
    })).toThrow(/entity count/i);
    expect(() => validateConversionReport({
      ...report, issues: [{ code: "", severity: "warning" as const, message: " " }]
    })).toThrow(/code and message/i);
  });
});


describe("MPXJ canonical conversion", () => {
  it("converts imported activities, calendars, resources, assignments and baselines", () => {
    const envelope = {
      schemaVersion: 1,
      adapterVersion: "0.4.0-SNAPSHOT",
      sourceFormat: "mpp" as const,
      sourceFileName: "building.mpp",
      sourceSha256: "b".repeat(64),
      project: {
        id: "project-id", externalId: "P-1", code: "P-1",
        name: "Building project", startDate: "2026-01-05", dataDate: "2026-02-01",
        minutesPerDay: 480, minutesPerWeek: 2400, daysPerMonth: 30,
        currencyCode: "USD", currencySymbol: "$", currencyDigits: 2, currencySymbolPosition: "before"
      },
      wbs: [{ id: "wbs-id", externalId: "10", parentId: null, code: "10", name: "Substructure", sortOrder: 0, plannedCost: 2500 }],
      activities: [{
        id: "activity-id", externalId: "100", wbsId: "wbs-id",
        code: "A100", name: "Excavate", durationDays: 5, calendarExternalId: "1",
        plannedStart: "2026-01-05", plannedFinish: "2026-01-09", plannedCost: 1250.5,
        totalSlackDays: 1.5, freeSlackDays: 0.5, sourceCritical: false,
        actualStart: "2026-01-05", actualFinish: null,
        percentComplete: 60, remainingDurationDays: 2, notes: "Test activity"
      }],
      relationships: [],
      calendars: [{
        id: "calendar-id", externalId: "1", name: "Standard", parentId: null,
        defaultCalendar: true, minutesPerDay: 480,
        weeklyPattern: [
          { dayOfWeek: "MONDAY", dayType: "WORKING", workingHours: [{ start: "08:00", end: "17:00" }] },
          { dayOfWeek: "SUNDAY", dayType: "NON_WORKING", workingHours: [] }
        ],
        exceptions: [{ name: "Holiday", fromDate: "2026-01-12", toDate: "2026-01-12", working: false, workingHours: [] }]
      }],
      resources: [{
        id: "resource-id", externalId: "R1", parentId: null, code: "LAB",
        name: "Concrete gang", type: "WORK", defaultUnits: 100, maxUnits: 200,
        standardRateAmount: 12, calendarId: "calendar-id", notes: null
      }],
      assignments: [{
        id: "assignment-id", externalId: "RA1", taskId: "activity-id", resourceId: "resource-id",
        units: 100, workDays: 2, actualWorkDays: 1, remainingWorkDays: 1,
        cost: 240, start: "2026-01-05", finish: "2026-01-09", notes: null
      }],
      baselines: [{
        baselineNumber: 0, id: "baseline-id", name: "Original",
        recordedDate: "2025-12-20", projectStart: null, projectFinish: null,
        activities: [{
          activityId: "activity-id", plannedStart: "2026-01-04",
          plannedFinish: "2026-01-08", durationDays: 5, workDays: 2, cost: 200
        }]
      }],
      issues: [{
        code: "TASK_WITHOUT_UNIQUE_ID", severity: "warning" as const,
        entityType: "task", externalId: null, field: "uniqueId",
        message: "A source task has no ID.", resolution: "Repair source data."
      }]
    };

    const result = convertMpxjEnvelope(envelope, "2026-12-29T12:00:00.000Z");
    expect(result.project?.activities[0].calendarId).toBe("calendar-id");
    expect(result.project?.minutesPerDay).toBe(480);
    expect(result.project?.minutesPerWeek).toBe(2400);
    expect(result.project?.daysPerMonth).toBe(30);
    expect(result.project?.currencyCode).toBe("USD");
    expect(result.project?.currencySymbol).toBe("$");
    expect(result.project?.currencyDigits).toBe(2);
    expect(result.project?.currencySymbolPosition).toBe("before");
    expect(result.project?.calendars[0].minutesPerDay).toBe(480);
    expect(result.project?.wbs[0].plannedCost).toBe(2500);
    expect(result.project?.activities[0].plannedCost).toBe(1250.5);
    expect(result.project?.activities[0].sourceTotalSlackDays).toBe(1.5);
    expect(result.project?.activities[0].sourceFreeSlackDays).toBe(0.5);
    expect(result.project?.activities[0].sourceCritical).toBe(false);
    expect(result.project?.resources?.[0].type).toBe("work");
    expect(result.project?.assignments?.[0].activityId).toBe("activity-id");
    expect(result.project?.baselines[0].data[0].start).toBe("2026-01-04");
    expect(result.project?.calendars[0].workingWeekdays).toContain(1);
    expect(result.report.issues[0].entityType).toBe("activity");
    expect(assessConversion(result.report).blocking).toBe(false);
  });

  it("blocks canonical project creation when no start date can be established", () => {
    const envelope = {
      schemaVersion: 1, adapterVersion: "0.4.0-SNAPSHOT", sourceFormat: "xer" as const,
      sourceFileName: "empty.xer", sourceSha256: "c".repeat(64),
      project: { id: "p", externalId: "p", code: "p", name: "No dates", startDate: null, dataDate: null },
      wbs: [], activities: [], relationships: [], calendars: [], resources: [],
      assignments: [], baselines: [], issues: []
    };
    const result = convertMpxjEnvelope(envelope, "2026-12-29T12:00:00.000Z");
    expect(result.project).toBeNull();
    expect(assessConversion(result.report).blocking).toBe(true);
  });
});
