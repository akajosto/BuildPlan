import { describe, expect, it } from "vitest";
import { assessConversion, validateConversionReport } from "./index";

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
