# Schedule import fidelity and review rules

## Purpose

BuildPlan must not present an imported schedule as fully equivalent merely because its tasks and links were read. The original source file remains the authoritative record of what was supplied. The MPXJ envelope and conversion report describe the subset BuildPlan has extracted and any known losses.

## Current mapping status

| Source concept | Current handling | Import review requirement |
|---|---|---|
| Project identity and dates | Project title/ID, start and status date are extracted | Missing project start is blocking |
| WBS / summary tasks | Summary tasks become WBS nodes; activities are attached to the nearest summary ancestor | Missing or unresolved WBS references require review |
| Activity duration | Converted to days using MPXJ project properties | Treat as provisional until checked against the activity's effective calendar |
| Activity dates and progress | Planned/actual dates, percent complete and remaining duration are extracted | Verify date-only conversion where source times are significant |
| FS / SS / FF / SF links | Relationship type and converted lag are extracted | Review summary-task links and all non-zero lags |
| Calendars | Weekly day types, working-hour ranges, exceptions and parent IDs are extracted | Custom work-week definitions are flagged as pending |
| Resources and assignments | Resource hierarchy, rates, calendars, units, work and costs are extracted | Resolve every endpoint and verify unit/rate semantics |
| Baselines | Baseline dates, durations, work and costs are extracted where exposed by MPXJ | Verify each baseline slot against the source application |
| Constraints, deadlines and custom fields | Not yet comprehensively mapped | Do not assume preservation; add explicit loss warnings before production import |

## Duration and lag policy

The current adapter converts MPXJ durations and relationship lags to days using the project properties. MPXJ documents this conversion as approximate and explicitly states that it does not account for calendar details. BuildPlan now also retains the original MPXJ numeric value and unit beside the normalised day value, so the source representation is not discarded. The normalised value is still not proof that it is equivalent to a working-day duration under every activity calendar.

An 8-hour project day and a 10-hour activity calendar can produce different day-equivalent values. Resource calendars, exceptions, shifts and custom work weeks can also affect the interpretation of work and lag.

Until calendar-aware conversion is implemented and tested:

1. Keep the original source file with the imported project.
2. Treat converted duration, work and lag values as provisional.
3. Flag schedules containing non-zero lags, non-standard calendars, custom work weeks or calendar exceptions for review.
4. Do not silently run the BuildPlan scheduler against imported values and describe the result as the original MS Project or P6 calculation.
5. Preserve the imported dates separately from any dates recalculated by BuildPlan.

## Import approval

An import report containing one or more errors is blocking. Warnings do not automatically block conversion, but they must remain visible to the reviewer. A successful CI run tests the implemented code; it does not certify interoperability with every version or feature of Microsoft Project or Primavera P6.

## Validation fixtures still required

Before claiming production-grade fidelity, test representative source files containing:

- Different project and task calendars, including non-eight-hour working days.
- Calendar exceptions, split shifts and date-ranged work weeks.
- FS, SS, FF and SF links with positive, negative and non-zero lags.
- Summary-task links, constraints, deadlines and imposed dates.
- Actual dates, status date, remaining duration and multiple baselines.
- Resource calendars, units, work, overtime, rates and assignment costs.
- Large schedules and round-trip comparisons against the source application.

Do not commit customer or project schedule files as public repository fixtures. Use synthetic fixtures or sanitised files with permission.
