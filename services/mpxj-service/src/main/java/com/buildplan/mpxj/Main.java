package com.buildplan.mpxj;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.mpxj.ProjectFile;
import org.mpxj.reader.UniversalProjectReader;

/** Command-line boundary for the isolated MPXJ import adapter. */
public final class Main {
    private Main() {
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && "--version".equals(args[0])) {
            System.out.println("BuildPlan MPXJ adapter 0.2.0-SNAPSHOT (MPXJ 16.12.2)");
            return;
        }
        if (args.length != 3 || !"import".equals(args[0])) {
            System.err.println("Usage: mpxj-service --version | import <schedule-file> <mpp|xer|mspdi|pmxml|mpx|p3|asta-pp|ganttproject>");
            System.exit(2);
        }

        Path input = Path.of(args[1]).toAbsolutePath().normalize();
        if (!Files.isRegularFile(input) || !Files.isReadable(input)) {
            System.err.println("Input file is missing or unreadable: " + input);
            System.exit(2);
        }

        String format = args[2].toLowerCase();
        if (!java.util.Set.of("mpp", "xer", "mspdi", "pmxml", "mpx", "p3", "asta-pp", "ganttproject").contains(format)) {
            System.err.println("Unsupported or ambiguous input format: " + format);
            System.exit(2);
        }

        String sha256 = HexFormat.of().formatHex(
            MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(input))
        );
        ProjectFile project = new UniversalProjectReader().read(input.toString());
        if (project == null) throw new IllegalStateException("MPXJ returned no project for " + input);

        ScheduleImporter.ImportEnvelope envelope = ScheduleImporter.importProject(
            project, format, input.getFileName().toString(), sha256
        );
        new ObjectMapper().findAndRegisterModules().writeValue(System.out, envelope);
        System.out.println();
    }
}
