package com.buildplan.mpxj;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.DayOfWeek;
import java.time.LocalDateTime;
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
        String calendarExternalId,
        String code,
        String name,
        double durationDays,
        Double sourceDurationValue,
        String sourceDurationUnit,
        Double cost,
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
        double lagDays,
        Double sourceLagValue,
        String sourceLagUnit
    ) {}

    public record ImportedCalendar(
        String id,
        String externalId,
        String name,
        String parentId,
        boolean defaultCalendar,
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
                if (task.getDuration() == null) {
                    issues.add(issue("TASK_DURATION_MISSING", "warning", "activity", externalId, "duration",
                        "The source activity has no duration value; the adapter represents it as zero pending review.",
                        "Confirm whether this is a milestone or restore the intended activity duration before recalculating."));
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
                    task.getDuration() == null ? null : task.getDuration().getDuration(),
                    task.getDuration() == null || task.getDuration().getUnits() == null ? null : task.getDuration().getUnits().name(),
                    task.getCost() == null ? null : task.getCost().doubleValue(),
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
                if (predecessor.getSummary() || successor.getSummary()) {
                    String summaryRelationId = relation.getUniqueID() == null
                        ? predecessor.getUniqueID() + "->" + successor.getUniqueID()
                        : relation.getUniqueID().toString();
                    issues.add(issue("SUMMARY_TASK_RELATIONSHIP_NOT_IMPORTED", "warning", "relationship",
                        summaryRelationId, "predecessorId/successorId",
                        "A relationship involving a summary task was not converted into an activity dependency.",
                        "Review the summary-level link in the source schedule and, if required, replace it with explicit links between the relevant activities."));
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
                    durationDays(relation.getLag(), file),
                    relation.getLag() == null ? null : relation.getLag().getDuration(),
                    relation.getLag() == null || relation.getLag().getUnits() == null ? null : relation.getLag().getUnits().name()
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
                ProjectCalendarHours hours = calendar.getHours(day);
                List<ImportedTimeRange> ranges = timeRanges(hours);
                days.add(new ImportedCalendarDay(day.name(), calendar.getDayType(day).name(), ranges));
            }
            List<ImportedCalendarException> exceptions = new ArrayList<>();
            for (ProjectCalendarException exception : calendar.getCalendarExceptions()) {
                for (ProjectCalendarException expanded : exception.getExpandedExceptions()) {
                    exceptions.add(new ImportedCalendarException(
                        expanded.getName(),
                        expanded.getFromDate() == null ? null : expanded.getFromDate().toString(),
                        expanded.getToDate() == null ? null : expanded.getToDate().toString(),
                        expanded.getWorking(),
                        timeRanges(expanded)
                    ));
                }
            }
            calendars.add(new ImportedCalendar(
                calendarIds.get(uid), uid.toString(), calendar.getName(),
                calendar.getParentUniqueID() == null ? null : calendarIds.get(calendar.getParentUniqueID()),
                calendar.getDefault(), days, exceptions
            ));
            if (!calendar.getWorkWeeks().isEmpty()) {
                issues.add(issue("CUSTOM_CALENDAR_WORKWEEKS_PENDING", "warning", "calendar", uid.toString(),
                    "workWeeks", "Date-ranged custom work-week definitions are not yet mapped.",
                    "Review the source calendar's work-week overrides before recalculating this schedule."));
            }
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
            if (taskUid == null || resourceUid == null ||
                !ids.containsKey(taskUid) || !resourceIds.containsKey(resourceUid)) {
                issues.add(issue("ASSIGNMENT_ENDPOINT_UNRESOLVED", "warning", "assignment",
                    assignment.getUniqueID() == null ? null : assignment.getUniqueID().toString(),
                    "taskId/resourceId", "A resource assignment has an unresolved task or resource endpoint.",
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
            boolean hasBaselineData = baselineProject != null;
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
                if (baselineStart != null || baselineFinish != null || baselineDuration != null ||
                    baselineWork != null || baselineCost != null) {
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

    private static double number(Number value) {
        return value == null ? 0.0 : value.doubleValue();
    }

    private static List<ImportedTimeRange> timeRanges(Iterable<LocalTimeRange> hours) {
        List<ImportedTimeRange> result = new ArrayList<>();
        if (hours == null) return result;
        for (LocalTimeRange range : hours) {
            if (range != null && range.getStart() != null && range.getEnd() != null) {
                result.add(new ImportedTimeRange(range.getStart().toString(), range.getEnd().toString()));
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
