# BuildPlan MPXJ adapter

This is an isolated Java adapter for schedule-file interoperability. It is
not the BuildPlan scheduler and does not own the canonical project model.

## Pinned dependency

- MPXJ: `net.sf.mpxj:mpxj:16.12.2`
- License: LGPL-2.1-or-later (review bundled dependency notices before distributing binaries).
- Java: 21
- Build: Maven

## Current capability

The adapter reads supported schedule files through MPXJ and emits a versioned
JSON interchange envelope. It currently maps:

- Project name, project ID, start date and status/data date.
- Summary tasks into WBS nodes, retaining parent hierarchy and source IDs.
- Non-summary tasks into activities, including duration, planned/actual dates,
  percent complete, remaining duration and notes.
- FS, SS, FF and SF relationships, including lag converted to days.
- Calendar identities, parent calendars, default-calendar flag, weekly day
  types and working-hour intervals, plus expanded dated exceptions.
- Resource hierarchy, type, availability, standard-rate amount and assigned
  calendar.
- Task/resource assignments, units, planned/actual/remaining work, cost and
  start/finish dates.
- Multiple indexed baseline snapshots, kept separate from current activity
  dates and progress, including baseline dates, duration, work and cost.
- Deterministic BuildPlan UUIDs derived from source SHA-256, entity type and
  external ID.

Example:

```sh
mvn -q exec:java -Dexec.args="--version"
mvn -q exec:java -Dexec.args="import /path/to/programme.mpp mpp"
mvn -q exec:java -Dexec.args="import /path/to/programme.xer xer"
```

The interchange envelope is not yet a complete BuildPlan project import.
Date-ranged custom calendar work-week overrides remain explicitly reported as
pending compatibility issues. Source dates and relationship
values are retained in the envelope; no BuildPlan schedule recalculation is
performed. The original input file must be retained by the calling application.

## Current import boundary

- Formats accepted by the CLI: MPP, XER, MSPDI, PMXML, MPX, P3, Asta PP and
  GanttProject. A format label is required; the MPXJ reader still determines
  actual file parsing.
- Unknown file extensions are not guessed.
- JSON is written to standard output; diagnostics are written to standard error.
- Input files are read-only.
- The caller must verify the SHA-256 and preserve the original source file.

## Explicit limitations

The BuildPlan domain model does not yet represent every source field. In
particular, resource assignments, full working-time calendar rules, multiple
baseline sets, custom fields, activity codes, constraints and detailed
Primavera semantics require additional mapping and compatibility tests.
The adapter emits issues for known unmapped areas; this is not a claim that
all possible source metadata has been detected.

Duration conversion to days uses MPXJ project time-unit defaults. This is
not equivalent to applying each task's full working calendar. Do not use
these values to recalculate or certify a schedule until calendar conversion
and reference-schedule comparisons are complete.

## Required fixture coverage before claiming interoperability

WBS hierarchy, activity IDs/codes, all four relationship types and lag,
calendars/holidays, constraints, deadlines, resources/assignments, baselines,
actual dates, physical progress, custom fields, notes, and unsupported-field
diagnostics. Test imported values against MS Project/P6 reference exports.

No real schedule fixture is committed yet. A successful build or a valid JSON
envelope is not proof of complete field fidelity.
