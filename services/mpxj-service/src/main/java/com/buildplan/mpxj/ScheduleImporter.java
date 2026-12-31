package com.buildplan.mpxj;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.DayOfWeek;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.mpxj.Duration;
import org.mpxj.ProjectCalendar;
import org.mpxj.ProjectCalendarException;
import org.mpxj.ProjectFile;
import org.mpxj.ProjectCalendarHours;
import org.mpxj.LocalTimeRange;
import org.mpxj.Resource;
import org.mpxj.ResourceAssignment;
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
        List<ImportedCalendar> calendars,
        List<ImportedResource> resources,
        List<ImportedAssignment> assignments,
        List<ImportedBaseline> baselines,
        List<ImportIssue> issues
    ) {}

    public record ImportedProject(
        String id,
        String externalId,
        String code,
        String name,
        String startDate,
        String dataDate,
        Integer minutesPerDay,
        Integer minutesPerWeek,
        Integer daysPerMonth,
        String currencyCode,
        String currencySymbol,
        Integer currencyDigits,
        String currencySymbolPosition
    ) {}

    public record ImportedWbs(
        String id,
        String externalId,
        String parentId,
        String code,
        String name,
        int sortOrder,
        Double plannedCost
    ) {}

    public record ImportedActivity(
        String id,
        String externalId,
        String wbsId,
        String calendarExternalId,
        String code,
        String name,
        double durationDays,
        String plannedStart,
        String plannedFinish,
        Double plannedCost,
        Double totalSlackDays,
        Double freeSlackDays,
        boolean sourceCritical,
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

    public record ImportedCalendar(
        String id,
        String externalId,
        String name,
        String parentId,
        boolean defaultCalendar,
        Integer minutesPerDay,
        List<ImportedCalendarDay> weeklyPattern,
        List<ImportedCalendarException> exceptions
    ) {}

    public record ImportedCalendarDay(
        String dayOfWeek,
        String dayType,
        List<ImportedTimeRange> workingHours
    ) {}

    public record ImportedTimeRange(String start, String end) {}

    public record ImportedCalendarException(
        String name,
        String fromDate,
        String toDate,
        boolean working,
        List<ImportedTimeRange> workingHours
    ) {}

    public record ImportedResource(
        String id,
        String externalId,
        String parentId,
        String code,
        String name,
        String type,
        double defaultUnits,
        double maxUnits,
        Double standardRateAmount,
        String calendarId,
        String notes
    ) {}

    public record ImportedAssignment(
        String id,
        String externalId,
        String taskId,
        String resourceId,
        double units,
        double workDays,
        double actualWorkDays,
        double remainingWorkDays,
        Double cost,
        String start,
        String finish,
        String notes
    ) {}

    public record ImportedBaseline(
        int baselineNumber,
        String id,
        String name,
        String recordedDate,
        String projectStart,
        String projectFinish,
        List<ImportedActivityBaseline> activities
    ) {}

    public record ImportedActivityBaseline(
        String activityId,
        String plannedStart,
        String plannedFinish,
        double durationDays,
        double workDays,
        Double cost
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
        List<ImportedCalendar> calendars = new ArrayList<>();
        List<ImportedResource> resources = new ArrayList<>();
        List<ImportedAssignment> assignments = new ArrayList<>();
        List<ImportedBaseline> baselines = new ArrayList<>();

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
                    order++,
                    nonZeroCost(task.getCost())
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
                    task.getCalendarUniqueID() == null ? null : task.getCalendarUniqueID().toString(),
                    valueOr(task.getActivityID(), task.getWBS(), externalId),
                    valueOr(task.getName(), "Unnamed activity " + externalId),
                    duration,
                    date(task.getStart()),
                    date(task.getFinish()),
                    nonZeroCost(task.getCost()),
                    nullableDurationDays(task.getTotalSlack(), file),
                    nullableDurationDays(task.getFreeSlack(), file),
                    task.getCritical(),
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

        Map<Integer, String> calendarIds = new LinkedHashMap<>();
        for (ProjectCalendar calendar : file.getCalendarsForProject()) {
            Integer uid = calendar.getUniqueID();
            if (uid != null) calendarIds.put(uid,
                stableId(sourceSha256, "calendar", uid.toString()));
        }
        for (ProjectCalendar calendar : file.getCalendarsForProject()) {
            Integer uid = calendar.getUniqueID();
            if (uid == null) {
                issues.add(issue("CALENDAR_WITHOUT_UNIQUE_ID", "warning", "calendar", null, "uniqueId",
                    "A source calendar has no stable unique ID.",
                    "Review this calendar manually before relying on its assignments."));
                continue;
            }
            List<ImportedCalendarDay> days = new ArrayList<>();
            for (DayOfWeek day : DayOfWeek.values()) {
                // Preserve only this calendar's own weekday definition.
                // DEFAULT must remain DEFAULT so BuildPlan can resolve the
                // inheritance chain without flattening away source semantics.
                ProjectCalendarHours hours = calendar.getCalendarHours(day);
                List<ImportedTimeRange> ranges = timeRanges(hours);
                days.add(new ImportedCalendarDay(day.name(), calendar.getCalendarDayType(day).name(), ranges));
            }
            List<ImportedCalendarException> exceptions = new ArrayList<>();
            for (ProjectCalendarException expanded : calendar.getExpandedCalendarExceptionsWithWorkWeeks()) {
                    exceptions.add(new ImportedCalendarException(
                        expanded.getName(),
                        expanded.getFromDate() == null ? null : expanded.getFromDate().toString(),
                        expanded.getToDate() == null ? null : expanded.getToDate().toString(),
                        expanded.getWorking(),
                        timeRanges(expanded)
                    ));
            }
            calendars.add(new ImportedCalendar(
                calendarIds.get(uid), uid.toString(), calendar.getName(),
                calendar.getParentUniqueID() == null ? null : calendarIds.get(calendar.getParentUniqueID()),
                calendar.getDefault(), calendar.getMinutesPerDay(), days, exceptions
            ));
        }

        Map<Integer, String> resourceIds = new LinkedHashMap<>();
        for (Resource resource : file.getResources()) {
            Integer uid = resource.getUniqueID();
            if (uid != null) resourceIds.put(uid,
                stableId(sourceSha256, "resource", uid.toString()));
        }
        for (Resource resource : file.getResources()) {
            Integer uid = resource.getUniqueID();
            if (uid == null) {
                issues.add(issue("RESOURCE_WITHOUT_UNIQUE_ID", "warning", "resource", null, "uniqueId",
                    "A source resource has no stable unique ID.",
                    "Assign a stable resource identity during import review."));
                continue;
            }
            if (resource.getName() == null || resource.getName().isBlank()) {
                issues.add(issue("RESOURCE_NAME_MISSING", "warning", "resource", uid.toString(), "name",
                    "The source contains a resource record without a name.",
                    "Identify the resource or retain it as an explicitly unnamed placeholder; do not infer a trade or crew."));
            }
            var rate = resource.getStandardRate();
            resources.add(new ImportedResource(
                resourceIds.get(uid), uid.toString(),
                resource.getParentResourceUniqueID() == null ? null : resourceIds.get(resource.getParentResourceUniqueID()),
                resource.getCode(), valueOr(resource.getName(), "Unnamed resource " + uid),
                resource.getType() == null ? null : resource.getType().name(),
                number(resource.getDefaultUnits()), number(resource.getMaxUnits()),
                rate == null ? null : rate.getAmount(),
                resource.getCalendarUniqueID() == null ? null : calendarIds.get(resource.getCalendarUniqueID()),
                resource.getNotes()
            ));
        }

        for (ResourceAssignment assignment : file.getResourceAssignments()) {
            Integer taskUid = assignment.getTaskUniqueID();
            Integer resourceUid = assignment.getResourceUniqueID();
            Task assignedTask = assignment.getTask();
            Resource assignedResource = assignment.getResource();

            // Some source readers populate the linked entity references before
            // populating the redundant UID fields. Prefer the linked object
            // identity when the UID is absent or does not resolve.
            if (assignedTask != null &&
                (taskUid == null || !ids.containsKey(taskUid))) {
                taskUid = assignedTask.getUniqueID();
            }
            if (assignedResource != null &&
                (resourceUid == null || !resourceIds.containsKey(resourceUid))) {
                resourceUid = assignedResource.getUniqueID();
            }

            if (taskUid == null || resourceUid == null ||
                !ids.containsKey(taskUid) || !resourceIds.containsKey(resourceUid)) {
                String details = "Unresolved assignment endpoints: taskUID=" + taskUid +
                    ", resourceUID=" + resourceUid +
                    ", taskObject=" + (assignedTask == null ? "null" : assignedTask.getName()) +
                    ", resourceObject=" + (assignedResource == null ? "null" : assignedResource.getName()) +
                    ", taskMapped=" + (taskUid != null && ids.containsKey(taskUid)) +
                    ", resourceMapped=" + (resourceUid != null && resourceIds.containsKey(resourceUid)) + ".";
                issues.add(issue("ASSIGNMENT_ENDPOINT_UNRESOLVED", "warning", "assignment",
                    assignment.getUniqueID() == null ? null : assignment.getUniqueID().toString(),
                    "taskId/resourceId", details,
                    "Repair or map the missing endpoint before using resource-loaded reports."));
                continue;
            }
            String externalId = assignment.getUniqueID() == null
                ? taskUid + ":" + resourceUid : assignment.getUniqueID().toString();
            assignments.add(new ImportedAssignment(
                stableId(sourceSha256, "assignment", externalId), externalId,
                ids.get(taskUid), resourceIds.get(resourceUid),
                number(assignment.getUnits()),
                durationDays(assignment.getWork(), file),
                durationDays(assignment.getActualWork(), file),
                durationDays(assignment.getRemainingWork(), file),
                assignment.getCost() == null ? null : assignment.getCost().doubleValue(),
                date(assignment.getStart()), date(assignment.getFinish()), assignment.getNotes()
            ));
        }
        Map<Integer, ProjectFile> baselineProjects = file.getBaselines();
        for (int baselineNumber = 0; baselineNumber <= 10; baselineNumber++) {
            ProjectFile baselineProject = baselineProjects.get(baselineNumber);
            List<ImportedActivityBaseline> baselineActivities = new ArrayList<>();
            boolean hasBaselineData = false;
            for (Task task : file.getTasks()) {
                if (task.getSummary() || task.getUniqueID() == null || !ids.containsKey(task.getUniqueID())) continue;
                LocalDateTime baselineStart = baselineNumber == 0
                    ? task.getBaselineStart() : task.getBaselineStart(baselineNumber);
                LocalDateTime baselineFinish = baselineNumber == 0
                    ? task.getBaselineFinish() : task.getBaselineFinish(baselineNumber);
                Duration baselineDuration = baselineNumber == 0
                    ? task.getBaselineDuration() : task.getBaselineDuration(baselineNumber);
                Duration baselineWork = baselineNumber == 0
                    ? task.getBaselineWork() : task.getBaselineWork(baselineNumber);
                Number baselineCost = baselineNumber == 0
                    ? task.getBaselineCost() : task.getBaselineCost(baselineNumber);

                Task baselineTask = baselineProject == null ? null :
                    baselineProject.getTaskByUniqueID(task.getUniqueID());
                if (baselineTask != null) {
                    if (baselineStart == null) baselineStart = baselineTask.getStart();
                    if (baselineFinish == null) baselineFinish = baselineTask.getFinish();
                    if (baselineDuration == null) baselineDuration = baselineTask.getDuration();
                    if (baselineWork == null) baselineWork = baselineTask.getWork();
                    if (baselineCost == null) baselineCost = baselineTask.getCost();
                }
                boolean hasBaselineValues = baselineStart != null || baselineFinish != null ||
                    (baselineDuration != null && baselineDuration.getDuration() != 0.0) ||
                    (baselineWork != null && baselineWork.getDuration() != 0.0) ||
                    (baselineCost != null && baselineCost.doubleValue() != 0.0);
                if (hasBaselineValues) {
                    hasBaselineData = true;
                    baselineActivities.add(new ImportedActivityBaseline(
                        ids.get(task.getUniqueID()), date(baselineStart), date(baselineFinish),
                        durationDays(baselineDuration, file), durationDays(baselineWork, file),
                        baselineCost == null ? null : baselineCost.doubleValue()
                    ));
                }
            }
            LocalDateTime recordedDate = file.getProjectProperties() == null ? null :
                (baselineNumber == 0
                    ? file.getProjectProperties().getBaselineDate()
                    : file.getProjectProperties().getBaselineDate(baselineNumber));
            if (hasBaselineData || recordedDate != null) {
                String baselineName = baselineProject == null ? "Baseline " + baselineNumber :
                    valueOr(baselineProject.getProjectProperties().getProjectTitle(), "Baseline " + baselineNumber);
                LocalDateTime baselineStart = baselineProject == null ? null :
                    baselineProject.getProjectProperties().getStartDate();
                LocalDateTime baselineFinish = baselineProject == null ? null :
                    baselineProject.getProjectProperties().getFinishDate();
                baselines.add(new ImportedBaseline(
                    baselineNumber,
                    stableId(sourceSha256, "baseline", Integer.toString(baselineNumber)),
                    baselineName, date(recordedDate), date(baselineStart), date(baselineFinish),
                    baselineActivities
                ));
            }
        }

        var properties = file.getProjectProperties();
        LocalDateTime projectStart = properties == null ? null : properties.getStartDate();
        LocalDateTime statusDate = properties == null ? null : properties.getStatusDate();
        LocalDateTime earliestActivityStart = activities.stream()
            .map(activity -> parseDate(activity.plannedStart()))
            .filter(value -> value != null)
            .min(LocalDateTime::compareTo)
            .orElse(null);
        if (projectStart == null) {
            projectStart = earliestActivityStart;
        } else if (earliestActivityStart != null && projectStart.isBefore(earliestActivityStart)) {
            long gapDays = ChronoUnit.DAYS.between(projectStart.toLocalDate(), earliestActivityStart.toLocalDate());
            issues.add(issue("PROJECT_START_PRECEDES_FIRST_ACTIVITY", "warning", "project", null, "startDate",
                "The source project start is " + gapDays +
                    " days before the earliest activity start; retain both values and review the source schedule metadata.",
                "Confirm whether this is an intentional pre-construction period or a stale project start date."));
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
            date(statusDate),
            properties == null ? null : properties.getMinutesPerDay(),
            properties == null ? null : properties.getMinutesPerWeek(),
            properties == null ? null : properties.getDaysPerMonth(),
            properties == null ? null : properties.getCurrencyCode(),
            properties == null ? null : properties.getCurrencySymbol(),
            properties == null ? null : properties.getCurrencyDigits(),
            properties == null || properties.getSymbolPosition() == null
                ? null : properties.getSymbolPosition().name().toLowerCase().replace('_', '-')
        );

        return new ImportEnvelope(1, "0.4.0-SNAPSHOT", sourceFormat, sourceFileName,
            sourceSha256, project, wbs, activities, relationships, calendars, resources, assignments, baselines, issues);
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

    private static Double nullableDurationDays(Duration duration, ProjectFile file) {
        return duration == null ? null : durationDays(duration, file);
    }

    private static double number(Number value) {
        return value == null ? 0.0 : value.doubleValue();
    }

    private static Double nonZeroCost(Number value) {
        if (value == null) return null;
        double cost = value.doubleValue();
        return cost == 0.0 ? null : cost;
    }

    private static List<ImportedTimeRange> timeRanges(Iterable<LocalTimeRange> hours) {
        List<ImportedTimeRange> result = new ArrayList<>();
        if (hours == null) return result;
        for (LocalTimeRange range : hours) {
            if (range != null && range.getStart() != null && range.getEnd() != null) {
                String start = range.getStart().toString();
                String end = range.getEnd().toString();
                // MPXJ uses 00:00 as the end-of-day boundary for ranges
                // ending at midnight; 00:00-00:00 represents a full day.
                // BuildPlan uses the explicit 24:00 boundary to avoid
                // mistaking these intervals for zero-length ranges.
                if ("00:00".equals(end) || "00:00:00".equals(end)) end = "24:00";
                result.add(new ImportedTimeRange(start, end));
            }
        }
        return result;
    }

    private static double percent(Number value) {
        if (value == null) return 0.0;
        double result = value.doubleValue();
        return Math.max(0.0, Math.min(100.0, result));
    }

    private static String date(LocalDateTime value) {
        // Preserve the source clock time; truncating to LocalDate shifts the
        // imported schedule and makes calendar-aware scheduling unreliable.
        return value == null ? null : value.toString();
    }

    private static LocalDateTime parseDate(String value) {
        if (value == null) return null;
        try {
            return LocalDateTime.parse(value);
        } catch (java.time.format.DateTimeParseException ignored) {
            return LocalDate.parse(value).atStartOfDay();
        }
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
