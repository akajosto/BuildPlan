package com.buildplan.mpxj;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.mpxj.Duration;
import org.mpxj.ProjectFile;
import org.mpxj.Relation;
import org.mpxj.RelationType;
import org.mpxj.Task;
import org.mpxj.TimeUnit;

/**
 * Converts the common planning subset of an MPXJ ProjectFile into a
 * versioned, loss-aware interchange envelope. This is deliberately not a
 * direct serializer for the BuildPlan domain model.
 */
public final class ScheduleImporter {
    private ScheduleImporter() {
    }

    public record ImportEnvelope(
        int schemaVersion,
        String adapterVersion,
        String sourceFormat,
        String sourceFileName,
        String sourceSha256,
        ImportedProject project,
        List<ImportedWbs> wbs,
        List<ImportedActivity> activities,
        List<ImportedRelationship> relationships,
        List<ImportIssue> issues
    ) {}

    public record ImportedProject(
        String id,
        String externalId,
        String code,
        String name,
        String startDate,
        String dataDate
    ) {}

    public record ImportedWbs(
        String id,
        String externalId,
        String parentId,
        String code,
        String name,
        int sortOrder
    ) {}

    public record ImportedActivity(
        String id,
        String externalId,
        String wbsId,
        String code,
        String name,
        double durationDays,
        String plannedStart,
        String plannedFinish,
        String actualStart,
        String actualFinish,
        double percentComplete,
        double remainingDurationDays,
        String notes
    ) {}

    public record ImportedRelationship(
        String id,
        String externalId,
        String predecessorId,
        String successorId,
        String type,
        double lagDays
    ) {}

    public record ImportIssue(
        String code,
        String severity,
        String entityType,
        String externalId,
        String field,
        String message,
        String resolution
    ) {}

    public static ImportEnvelope importProject(
        ProjectFile file,
        String sourceFormat,
        String sourceFileName,
        String sourceSha256
    ) {
        List<ImportIssue> issues = new ArrayList<>();
        Map<Integer, String> ids = new LinkedHashMap<>();
        Map<Integer, String> wbsIds = new LinkedHashMap<>();
        List<ImportedWbs> wbs = new ArrayList<>();
        List<ImportedActivity> activities = new ArrayList<>();
        List<ImportedRelationship> relationships = new ArrayList<>();

        for (Task task : file.getTasks()) {
            Integer uid = task.getUniqueID();
            if (uid != null) ids.put(uid, stableId(sourceSha256, "task", uid.toString()));
            if (task.getSummary() && uid != null) {
                wbsIds.put(uid, stableId(sourceSha256, "wbs", uid.toString()));
            }
        }

        int order = 0;
        for (Task task : file.getTasks()) {
            Integer uid = task.getUniqueID();
            if (uid == null) {
                issues.add(issue("TASK_WITHOUT_UNIQUE_ID", "error", "task", null, "uniqueId",
                    "A source task has no stable external unique ID and cannot be safely linked.",
                    "Repair the source schedule before importing."));
                continue;
            }
            String externalId = uid.toString();
            if (task.getSummary()) {
                Task parent = task.getParentTask();
                String parentId = parent == null ? null : wbsIds.get(parent.getUniqueID());
                wbs.add(new ImportedWbs(
                    wbsIds.get(uid), externalId, parentId,
                    valueOr(task.getWBS(), task.getOutlineNumber(), externalId),
                    valueOr(task.getName(), "Unnamed WBS " + externalId),
                    order++
                ));
            } else {
                Task parent = task.getParentTask();
                while (parent != null && !parent.getSummary()) parent = parent.getParentTask();
                String wbsId = parent == null ? null : wbsIds.get(parent.getUniqueID());
                if (wbsId == null) {
                    issues.add(issue("ACTIVITY_WITHOUT_WBS", "warning", "activity", externalId, "wbsId",
                        "The activity is not nested under a summary/WBS task.",
                        "Assign it to a BuildPlan WBS node during import review."));
                }
                double duration = durationDays(task.getDuration(), file);
                double remaining = durationDays(task.getRemainingDuration(), file);
                double percent = percent(task.getPercentageComplete());
                activities.add(new ImportedActivity(
                    ids.get(uid), externalId, wbsId,
                    valueOr(task.getActivityID(), task.getWBS(), externalId),
                    valueOr(task.getName(), "Unnamed activity " + externalId),
                    duration,
                    date(task.getStart()),
                    date(task.getFinish()),
                    date(task.getActualStart()),
                    date(task.getActualFinish()),
                    percent,
                    remaining,
                    task.getNotes()
                ));
            }
        }

        for (Task task : file.getTasks()) {
            for (Relation relation : task.getPredecessors()) {
                Task predecessor = relation.getPredecessorTask();
                Task successor = relation.getSuccessorTask();
                if (predecessor == null || successor == null ||
                    predecessor.getUniqueID() == null || successor.getUniqueID() == null) {
                    issues.add(issue("RELATIONSHIP_ENDPOINT_UNRESOLVED", "error", "relationship",
                        relation.getUniqueID() == null ? null : relation.getUniqueID().toString(),
                        "predecessorId/successorId",
                        "A relationship endpoint could not be resolved to a stable task ID.",
                        "Repair the source relationship before importing."));
                    continue;
                }
                String type = relationType(relation.getType());
                if (type == null) {
                    issues.add(issue("UNSUPPORTED_RELATIONSHIP_TYPE", "error", "relationship",
                        relation.getUniqueID() == null ? null : relation.getUniqueID().toString(),
                        "type", "The source relationship type is not recognised.",
                        "Review this relationship in the source scheduling application."));
                    continue;
                }
                String externalRelationId = relation.getUniqueID() == null
                    ? predecessor.getUniqueID() + "->" + successor.getUniqueID() + ":" + type
                    : relation.getUniqueID().toString();
                relationships.add(new ImportedRelationship(
                    stableId(sourceSha256, "relationship", externalRelationId),
                    externalRelationId,
                    ids.get(predecessor.getUniqueID()),
                    ids.get(successor.getUniqueID()),
                    type,
                    durationDays(relation.getLag(), file)
                ));
            }
        }

        if (!file.getResources().isEmpty()) {
            issues.add(issue("RESOURCE_MAPPING_PENDING", "warning", "resource", null, null,
                "Source resources and assignments are not yet mapped into the BuildPlan resource model.",
                "Retain the source file; complete resource mapping in a subsequent adapter increment."));
        }
        if (!file.getCalendars().isEmpty()) {
            issues.add(issue("CALENDAR_MAPPING_PENDING", "warning", "calendar", null, null,
                "Source working calendars are not yet mapped; durations are represented as MPXJ-converted days.",
                "Do not recalculate the imported schedule until calendar mapping is completed."));
        }
        if (!file.getBaselines().isEmpty()) {
            issues.add(issue("BASELINE_MAPPING_PENDING", "warning", "baseline", null, null,
                "Source baseline projects are not yet mapped into BuildPlan baselines.",
                "Keep the original schedule file and do not treat this import as baseline-complete."));
        }

        var properties = file.getProjectProperties();
        LocalDateTime projectStart = properties == null ? null : properties.getStartDate();
        LocalDateTime statusDate = properties == null ? null : properties.getStatusDate();
        if (projectStart == null) {
            projectStart = activities.stream().map(a -> parseDate(a.plannedStart()))
                .filter(d -> d != null).min(LocalDateTime::compareTo).orElse(null);
        }
        if (projectStart == null) {
            issues.add(issue("PROJECT_START_MISSING", "error", "project", null, "startDate",
                "No project or activity start date was available.",
                "Set a valid project start date in the source schedule before completing the import."));
        }
        String projectExternalId = properties == null || properties.getProjectID() == null
            ? sourceFileName : properties.getProjectID();
        String projectName = properties == null ? null : properties.getProjectTitle();
        if (projectName == null || projectName.isBlank()) projectName = stripExtension(sourceFileName);

        ImportedProject project = new ImportedProject(
            stableId(sourceSha256, "project", projectExternalId == null ? "project" : projectExternalId),
            projectExternalId,
            valueOr(projectExternalId, stripExtension(sourceFileName)),
            valueOr(projectName, "Imported project"),
            date(projectStart),
            date(statusDate)
        );

        return new ImportEnvelope(1, "0.2.0-SNAPSHOT", sourceFormat, sourceFileName,
            sourceSha256, project, wbs, activities, relationships, issues);
    }

    public static String stableId(String sourceSha256, String entityType, String externalId) {
        String key = valueOr(sourceSha256, "unknown-source") + ":" + entityType + ":" + externalId;
        return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private static String relationType(RelationType type) {
        if (type == null) return null;
        return switch (type) {
            case FINISH_START -> "FS";
            case START_START -> "SS";
            case FINISH_FINISH -> "FF";
            case START_FINISH -> "SF";
        };
    }

    private static double durationDays(Duration duration, ProjectFile file) {
        if (duration == null) return 0.0;
        Duration converted = duration.convertUnits(TimeUnit.DAYS, file.getProjectProperties());
        return converted == null ? 0.0 : converted.getDuration();
    }

    private static double percent(Number value) {
        if (value == null) return 0.0;
        double result = value.doubleValue();
        return Math.max(0.0, Math.min(100.0, result));
    }

    private static String date(LocalDateTime value) {
        return value == null ? null : value.toLocalDate().toString();
    }

    private static LocalDateTime parseDate(String value) {
        return value == null ? null : LocalDate.parse(value).atStartOfDay();
    }

    private static String valueOr(String first, String fallback) {
        return first == null || first.isBlank() ? fallback : first;
    }

    private static String valueOr(String first, String second, String fallback) {
        return first == null || first.isBlank()
            ? valueOr(second, fallback) : first;
    }

    private static String stripExtension(String fileName) {
        if (fileName == null || fileName.isBlank()) return "Imported project";
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot) : fileName;
    }

    private static ImportIssue issue(String code, String severity, String entityType,
        String externalId, String field, String message, String resolution) {
        return new ImportIssue(code, severity, entityType, externalId, field, message, resolution);
    }
}
