# Calendar inheritance and scheduling readiness

The scheduling package exposes `resolveWorkCalendars()` to turn canonical `WorkCalendar` records into complete weekly calendars before calling the calendar-aware CPM functions. It resolves parent calendars recursively, inherits `DEFAULT` weekday definitions, applies explicit child day overrides, and carries forward date exceptions.

Child exceptions take precedence over parent exceptions when their date ranges match. Overlapping ranges are retained in precedence order, with the last matching range taking effect during calendar arithmetic.

The resolver rejects missing parents, cycles, duplicate calendar IDs, invalid weekdays, unsupported day types, inverted exception ranges, and malformed exception dates. A root calendar with an explicit `DEFAULT` day is not assigned invented hours; a review issue is returned and that day is treated as non-working until the source definition is repaired.

## Deliberate limitations

- This does not claim full Microsoft Project or Primavera calendar parity. Source-specific scheduling options, constraints and date semantics still require separate validation.
- MPXJ date-ranged work-week definitions are expanded into explicit calendar exceptions during import. Midnight-ending and 24-hour intervals are represented with an explicit `24:00` end boundary; recurring exception semantics still require fixture-based verification.
- Project-level minutes-per-day, minutes-per-week and days-per-month settings, currency code/symbol/precision/placement, and each calendar effective minutes-per-day are preserved during import.
- Non-zero planned costs on activities and WBS summary nodes are retained. Empty/default zero costs are not presented as genuine source cost values.
- The MPXJ envelope now preserves LocalDateTime values, including task start/finish and baseline timestamps. This is covered by adapter regression tests; source time-zone semantics still require validation.
- The canonical-project scheduling adapter converts project-day durations and relationship lags to working hours using the imported project minutes-per-day setting. It requires the caller to supply a UTC project-start timestamp after resolving the source local time zone; it does not guess a time zone.
- Unresolved resource assignments remain explicit compatibility warnings; the importer does not invent a resource identity when MPXJ cannot resolve the source endpoint.
- Empty baseline slots are not promoted into empty BuildPlan baselines. Baselines are created only when source baseline values or a recorded baseline date exist.

## Canonical project scheduling adapter

`calculateProjectCalendarCpm(project, projectStartUtc)` resolves inherited calendars and converts the canonical project activities and relationships into the calendar-aware CPM engine input. The source project's `minutesPerDay` setting is mandatory; the adapter deliberately refuses to assume an eight-hour day. Activities without an explicit calendar use the calendar marked as the project's default. The caller must provide `projectStartUtc` after resolving the source file's local-time zone; no zone is inferred.

MPXJ date-ranged work weeks are expanded using `getExpandedCalendarExceptionsWithWorkWeeks()` and retained as date-specific working-hour exceptions. This avoids dropping custom work-week patterns when passing into a scheduler that represents date overrides rather than named work-week objects.

The MPXJ adapter reads each calendar's raw weekday flags and locally defined working hours, preserving `DEFAULT` rather than flattening inherited values. Regression fixtures cover a derived calendar, a date-ranged Saturday work week, and the project/calendar duration settings. The calendar resolver then performs inheritance in BuildPlan's own model.

## Float and criticality

The calendar-aware CPM engine calculates both total float and free float in working hours. Total float is measured on each activity's own resolved calendar. Free float is the minimum working-time gap between the predecessor's lagged relationship boundary and each successor's early boundary; terminal activities use total float as free float. The engine supports FS, SS, FF and SF relationships, positive and negative lags, split shifts, overnight shifts, midnight boundaries, 24-hour calendars, and date-specific exceptions.

The MPXJ envelope also preserves source total slack, free slack and critical flags in project-day units for audit and interoperability comparison. A private local MPP integration check compared the imported programme against the calendar-aware CPM result; early starts/finishes, total float, free float and critical flags matched for the imported activities. The source MPP, its envelope and all project-specific schedule data remain outside the repository and CI artifacts.

## Import review safeguards

The importer now flags a project start that precedes the earliest activity start instead of silently replacing either date. It preserves the source project start while allowing the scheduling caller to supply an explicitly resolved UTC scheduling start. It also reports unnamed resources and unresolved assignment endpoints instead of fabricating resource names or links.
