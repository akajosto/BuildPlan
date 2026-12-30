package com.buildplan.mpxj;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import org.mpxj.Duration;
import org.mpxj.Resource;
import org.mpxj.TimeUnit;

import org.junit.jupiter.api.Test;
import org.mpxj.ProjectFile;

class ScheduleImporterTest {
    @Test
    void stableIdsAreRepeatableForSameSourceAndExternalIdentity() {
        String first = ScheduleImporter.stableId("abc123", "activity", "42");
        String second = ScheduleImporter.stableId("abc123", "activity", "42");
        String differentSource = ScheduleImporter.stableId("def456", "activity", "42");
        String differentEntity = ScheduleImporter.stableId("abc123", "wbs", "42");

        assertEquals(first, second);
        assertNotEquals(first, differentSource);
        assertNotEquals(first, differentEntity);
    }

    @Test
    void importsProjectMetadataIntoVersionedEnvelope() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Test Construction Programme");
        source.getProjectProperties().setProjectID("TEST-001");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));

        var imported = ScheduleImporter.importProject(
            source, "mpp", "test-programme.mpp", "abc123"
        );

        assertEquals(1, imported.schemaVersion());
        assertEquals("Test Construction Programme", imported.project().name());
        assertEquals("TEST-001", imported.project().code());
        assertEquals("2026-01-05", imported.project().startDate());
        assertTrue(imported.activities().isEmpty());
        assertTrue(imported.wbs().isEmpty());
        assertTrue(imported.relationships().isEmpty());
    }

    @Test
    void mapsCalendarsResourcesAndAssignmentsWithoutPendingWarnings() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Resource-loaded test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));

        var calendar = source.addDefaultBaseCalendar();
        calendar.setDefault();

        Resource resource = source.addResource();
        resource.setName("Concrete gang");
        resource.setCalendar(calendar);

        var task = source.getTasks().addTask();
        task.setName("Place concrete");
        task.setDuration(Duration.getInstance(2, TimeUnit.DAYS));
        task.setCost(new BigDecimal("1250.50"));
        var assignment = task.addResourceAssignment(resource);
        assignment.setWork(Duration.getInstance(16, TimeUnit.HOURS));

        var imported = ScheduleImporter.importProject(
            source, "mspdi", "resource-loaded.xml", "resource-fixture"
        );

        assertEquals(1, imported.calendars().size());
        assertEquals("Standard", imported.calendars().get(0).name());
        assertEquals(7, imported.calendars().get(0).weeklyPattern().size());
        assertEquals(1, imported.resources().size());
        assertEquals("Concrete gang", imported.resources().get(0).name());
        assertEquals(1, imported.assignments().size());
        assertEquals(1250.50, imported.activities().get(0).cost());
        assertEquals(2.0, imported.activities().get(0).sourceDurationValue());
        assertEquals("DAYS", imported.activities().get(0).sourceDurationUnit());
        assertEquals(imported.activities().get(0).id(), imported.assignments().get(0).taskId());
        assertEquals(imported.resources().get(0).id(), imported.assignments().get(0).resourceId());
        assertTrue(imported.issues().stream().noneMatch(i ->
            i.code().equals("RESOURCE_MAPPING_PENDING") ||
            i.code().equals("CALENDAR_MAPPING_PENDING")));
    }


    @Test
    void reportsMissingActivityDurationInsteadOfSilentlyTreatingItAsVerifiedZero() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Missing duration test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));

        var task = source.getTasks().addTask();
        task.setName("Unspecified duration");

        var imported = ScheduleImporter.importProject(
            source, "mpp", "missing-duration.mpp", "missing-duration-fixture"
        );

        assertEquals(1, imported.activities().size());
        assertEquals(0.0, imported.activities().get(0).durationDays());
        assertTrue(imported.issues().stream().anyMatch(i ->
            i.code().equals("TASK_DURATION_MISSING") && i.severity().equals("warning")));
    }

    @Test
    void mapsIndexedBaselineValuesSeparatelyFromCurrentActivityValues() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Baseline test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));
        source.getProjectProperties().setBaselineDate(LocalDateTime.of(2025, 12, 20, 9, 0));
        source.getProjectProperties().setBaselineDate(1, LocalDateTime.of(2025, 12, 22, 9, 0));

        var task = source.getTasks().addTask();
        task.setName("Excavate foundation");
        task.setDuration(Duration.getInstance(5, TimeUnit.DAYS));
        task.setStart(LocalDateTime.of(2026, 1, 10, 8, 0));
        task.setFinish(LocalDateTime.of(2026, 1, 14, 17, 0));
        task.setBaselineStart(LocalDateTime.of(2026, 1, 7, 8, 0));
        task.setBaselineFinish(LocalDateTime.of(2026, 1, 11, 17, 0));
        task.setBaselineDuration(Duration.getInstance(4, TimeUnit.DAYS));
        task.setBaselineStart(1, LocalDateTime.of(2026, 1, 8, 8, 0));
        task.setBaselineFinish(1, LocalDateTime.of(2026, 1, 12, 17, 0));
        task.setBaselineDuration(1, Duration.getInstance(4, TimeUnit.DAYS));

        var imported = ScheduleImporter.importProject(
            source, "mpp", "baseline-test.mpp", "baseline-fixture"
        );

        assertEquals(2, imported.baselines().size());
        assertEquals(0, imported.baselines().get(0).baselineNumber());
        assertEquals("2025-12-20", imported.baselines().get(0).recordedDate());
        assertEquals(1, imported.baselines().get(1).baselineNumber());
        assertEquals("2025-12-22", imported.baselines().get(1).recordedDate());
        assertEquals("2026-01-07", imported.baselines().get(0).activities().get(0).plannedStart());
        assertEquals("2026-01-10", imported.activities().get(0).plannedStart());
    }

}
