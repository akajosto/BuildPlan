# BuildPlan MPXJ adapter

This is an isolated Java adapter for schedule-file interoperability. It is
not the BuildPlan scheduler and does not own the canonical project model.

## Pinned dependency

- MPXJ: `net.sf.mpxj:mpxj:16.12.2`
- License: LGPL-2.1-or-later (review bundled dependency notices before distributing binaries).
- Java: 21
- Build: Maven

## Current capability

The first vertical slice compiles against MPXJ and provides a read-only
inspection command:

```sh
mvn -q package
java -jar target/mpxj-service-0.1.0-SNAPSHOT.jar --version
```

The executable JAR manifest is not yet configured; run the CLI using Maven
exec or the project classpath until packaging is added. The source entry point
supports:

```sh
mvn -q exec:java -Dexec.args="inspect /path/to/schedule.mpp"
```

It uses MPXJ's universal reader and reports the imported task count. This is
a smoke-test only: it does not yet produce a BuildPlan project or claim field
fidelity.

## Adapter contract (next implementation slice)

1. Input: one schedule file, format hint (optional), source filename and
   SHA-256.
2. Output: versioned neutral JSON envelope, source format, imported entities,
   stable external-ID mappings, and a complete compatibility issue list.
3. Import must preserve the original file outside the adapter.
4. Unknown or unsupported fields must be reported, never silently dropped.
5. Export accepts a validated BuildPlan interchange payload and target format.
6. Conversion must not calculate or silently alter the authoritative schedule.
7. File operations must use caller-provided temporary paths; never accept
   arbitrary remote paths from an untrusted browser request.

## Planned first formats

- Read: MPP and Primavera XER, followed by MSPDI XML and PMXML.
- Write: MSPDI XML and Primavera XER/PMXML.
- Native MPP writing is not provided by MPXJ.

## Required fixture coverage before claiming interoperability

WBS hierarchy, activity IDs/codes, all four relationship types and lag,
calendars/holidays, constraints, deadlines, resources/assignments, baselines,
actual dates, physical progress, custom fields, notes, and unsupported-field
diagnostics. Test imported values against MS Project/P6 reference exports.

No real schedule fixture is committed yet. Do not treat a successful library
build or a task count as proof of a correct import.
