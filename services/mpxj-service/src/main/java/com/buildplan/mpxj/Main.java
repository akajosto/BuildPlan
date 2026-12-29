package com.buildplan.mpxj;

import java.nio.file.Files;
import java.nio.file.Path;

import org.mpxj.ProjectFile;
import org.mpxj.reader.UniversalProjectReader;

/**
 * Minimal, read-only MPXJ adapter entry point.
 *
 * This first slice verifies that BuildPlan can invoke MPXJ in an isolated
 * process. It deliberately does not map third-party fields into the native
 * BuildPlan model yet; that requires fixture-backed compatibility tests.
 */
public final class Main {
    private Main() {
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && "--version".equals(args[0])) {
            System.out.println("BuildPlan MPXJ adapter 0.1.0-SNAPSHOT (MPXJ 16.12.2)");
            return;
        }

        if (args.length != 2 || !"inspect".equals(args[0])) {
            System.err.println("Usage: mpxj-service --version | inspect <schedule-file>");
            System.exit(2);
        }

        Path input = Path.of(args[1]).toAbsolutePath().normalize();
        if (!Files.isRegularFile(input) || !Files.isReadable(input)) {
            System.err.println("Input file is missing or unreadable: " + input);
            System.exit(2);
        }

        ProjectFile project = new UniversalProjectReader().read(input.toString());
        if (project == null) {
            throw new IllegalStateException("MPXJ did not return a project for " + input);
        }

        // Keep output intentionally small until the canonical mapping and
        // conversion-report contract are implemented and tested.
        System.out.println("file=" + input.getFileName());
        System.out.println("tasks=" + project.getTasks().size());
    }
}
