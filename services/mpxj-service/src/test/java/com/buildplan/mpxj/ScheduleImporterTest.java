package com.buildplan.mpxj;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDateTime;
import org.mpxj.Duration;
import org.mpxj.Resource;
import org.mpxj.TimeUnit;
import org.mpxj.LocalDateRange;
import java.time.LocalDate;
import java.time.LocalTime;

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
        source.getProjectProperties().setCurrencyCode("USD");
        source.getProjectProperties().setCurrencySymbol("$");
        source.getProjectProperties().setCurrencyDigits(2);
        source.getProjectProperties().setSymbolPosition(org.mpxj.CurrencySymbolPosition.BEFORE);

        var imported = ScheduleImporter.importProject(
            source, "mpp", "test-programme.mpp", "abc123"
        );

        assertEquals(1, imported.schemaVersion());
        assertEquals("Test Construction Programme", imported.project().name());
        assertEquals("TEST-001", imported.project().code());
        assertEquals("USD", imported.project().currencyCode());
        assertEquals("$", imported.project().currencySymbol());
        assertEquals(2, imported.project().currencyDigits());
        assertEquals("before", imported.project().currencySymbolPosition());
        assertEquals("2026-01-05T08:00", imported.project().startDate());
        assertTrue(imported.activities().isEmpty());
        assertTrue(imported.wbs().isEmpty());
        assertTrue(imported.relationships().isEmpty());
        assertTrue(imported.baselines().isEmpty());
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
        assertEquals(imported.activities().get(0).id(), imported.assignments().get(0).taskId());
        assertEquals(imported.resources().get(0).id(), imported.assignments().get(0).resourceId());
        assertTrue(imported.issues().stream().noneMatch(i ->
            i.code().equals("RESOURCE_MAPPING_PENDING") ||
            i.code().equals("CALENDAR_MAPPING_PENDING")));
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
        assertEquals("2025-12-20T09:00", imported.baselines().get(0).recordedDate());
        assertEquals(1, imported.baselines().get(1).baselineNumber());
        assertEquals("2025-12-22T09:00", imported.baselines().get(1).recordedDate());
        assertEquals("2026-01-07T08:00", imported.baselines().get(0).activities().get(0).plannedStart());
        assertEquals("2026-01-10T08:00", imported.activities().get(0).plannedStart());
        assertEquals("2026-01-14T17:00", imported.activities().get(0).plannedFinish());
    }


    @Test
    void importsDateRangedCustomWorkWeeksAsCalendarExceptions() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Custom work-week test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));
        source.getProjectProperties().setMinutesPerDay(480);
        source.getProjectProperties().setMinutesPerWeek(2400);

        var calendar = source.addDefaultBaseCalendar();
        calendar.setDefault();
        var customWeek = calendar.addWorkWeek();
        customWeek.setName("Saturday working week");
        customWeek.setDateRange(new LocalDateRange(
            LocalDate.of(2026, 1, 10), LocalDate.of(2026, 1, 10)
        ));
        customWeek.setWorkingDay(java.time.DayOfWeek.SATURDAY, true);
        customWeek.addCalendarHours(java.time.DayOfWeek.SATURDAY)
            .add(new org.mpxj.LocalTimeRange(LocalTime.of(8, 0), LocalTime.of(12, 0)));

        var imported = ScheduleImporter.importProject(
            source, "mspdi", "custom-work-week.xml", "custom-work-week-fixture"
        );

        assertEquals(480, imported.project().minutesPerDay());
        assertEquals(2400, imported.project().minutesPerWeek());
        assertEquals(480, imported.calendars().get(0).minutesPerDay());
        assertTrue(imported.calendars().get(0).exceptions().stream().anyMatch(exception ->
            "2026-01-10".equals(exception.fromDate()) &&
            "2026-01-10".equals(exception.toDate()) &&
            exception.working() &&
            exception.workingHours().stream().anyMatch(range ->
                "08:00".equals(range.start()) && "12:00".equals(range.end()))
        ));
        assertTrue(imported.issues().stream().noneMatch(issue ->
            issue.code().equals("CUSTOM_CALENDAR_WORKWEEKS_PENDING")
        ));
    }


    @Test
    void preservesDefaultWeekdayFlagsForDerivedCalendars() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Derived calendar test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));
        var base = source.addDefaultBaseCalendar();
        base.setDefault();
        var child = source.addDefaultDerivedCalendar();
        child.setParent(base);
        child.setName("Night shift override");

        var imported = ScheduleImporter.importProject(
            source, "mpp", "derived-calendar.mpp", "derived-calendar-fixture"
        );

        var importedChild = imported.calendars().stream()
            .filter(calendar -> "Night shift override".equals(calendar.name()))
            .findFirst().orElseThrow();
        var importedBase = imported.calendars().stream()
            .filter(calendar -> "Standard".equals(calendar.name()))
            .findFirst().orElseThrow();
        assertEquals(importedBase.id(), importedChild.parentId());
        assertTrue(importedChild.weeklyPattern().stream().allMatch(day ->
            "DEFAULT".equals(day.dayType()) && day.workingHours().isEmpty()
        ));
    }


    @Test
    void doesNotCreateEmptyBaselineSlotsAndFlagsProjectStartMismatch() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Stale project start test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 5, 12, 8, 0));
        var task = source.getTasks().addTask();
        task.setName("Mobilization");
        task.setDuration(Duration.getInstance(7, TimeUnit.DAYS));
        task.setStart(LocalDateTime.of(2026, 10, 18, 8, 0));
        task.setFinish(LocalDateTime.of(2026, 10, 26, 17, 0));

        var imported = ScheduleImporter.importProject(
            source, "mpp", "stale-project-start.mpp", "stale-project-start-fixture"
        );

        assertTrue(imported.baselines().isEmpty());
        assertTrue(imported.issues().stream().anyMatch(issue ->
            issue.code().equals("PROJECT_START_PRECEDES_FIRST_ACTIVITY") &&
            issue.message().contains("159 days")
        ));
    }


    @Test
    void normalizesMpXjMidnightAndTwentyFourHourCalendarRanges() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("Midnight calendar test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 0, 0));
        var calendar = source.addDefaultBaseCalendar();
        calendar.setDefault();
        calendar.removeCalendarHours(java.time.DayOfWeek.MONDAY);
        calendar.addCalendarHours(java.time.DayOfWeek.MONDAY)
            .add(new org.mpxj.LocalTimeRange(LocalTime.MIDNIGHT, LocalTime.MIDNIGHT));
        calendar.removeCalendarHours(java.time.DayOfWeek.TUESDAY);
        calendar.addCalendarHours(java.time.DayOfWeek.TUESDAY)
            .add(new org.mpxj.LocalTimeRange(LocalTime.of(23, 0), LocalTime.MIDNIGHT));

        var imported = ScheduleImporter.importProject(
            source, "mpp", "midnight-calendar.mpp", "midnight-calendar-fixture"
        );
        var importedCalendar = imported.calendars().get(0);

        assertTrue(importedCalendar.weeklyPattern().stream()
            .filter(day -> "MONDAY".equals(day.dayOfWeek()))
            .flatMap(day -> day.workingHours().stream())
            .anyMatch(range -> "00:00".equals(range.start()) && "24:00".equals(range.end())));
        assertTrue(importedCalendar.weeklyPattern().stream()
            .filter(day -> "TUESDAY".equals(day.dayOfWeek()))
            .flatMap(day -> day.workingHours().stream())
            .anyMatch(range -> "23:00".equals(range.start()) && "24:00".equals(range.end())));
    }


    @Test
    void importsPlannedCostRecordedOnWbsSummaryTasks() {
        ProjectFile source = new ProjectFile();
        source.getProjectProperties().setProjectTitle("WBS cost test");
        source.getProjectProperties().setStartDate(LocalDateTime.of(2026, 1, 5, 8, 0));
        var summary = source.getTasks().addTask();
        summary.setName("Building works");
        summary.setSummary(true);
        summary.setCost(1250.50);
        var activity = summary.addTask();
        activity.setName("Concrete works");
        activity.setDuration(Duration.getInstance(2, TimeUnit.DAYS));
        activity.setCost(750.25);
        activity.setTotalSlack(Duration.getInstance(1.5, TimeUnit.DAYS));
        activity.setFreeSlack(Duration.getInstance(0.5, TimeUnit.DAYS));
        activity.setCritical(false);

        var imported = ScheduleImporter.importProject(
            source, "mpp", "wbs-cost.mpp", "wbs-cost-fixture"
        );

        assertEquals(1, imported.wbs().size());
        assertEquals(1250.50, imported.wbs().get(0).plannedCost());
        assertEquals(750.25, imported.activities().get(0).plannedCost());
        assertEquals(1.5, imported.activities().get(0).totalSlackDays());
        assertEquals(0.5, imported.activities().get(0).freeSlackDays());
        assertEquals(false, imported.activities().get(0).sourceCritical());
    }

}
