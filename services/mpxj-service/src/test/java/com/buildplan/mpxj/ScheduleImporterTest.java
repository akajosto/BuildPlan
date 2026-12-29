package com.buildplan.mpxj;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDateTime;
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
}
