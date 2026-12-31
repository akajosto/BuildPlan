# Calendar inheritance and scheduling readiness

The scheduling package exposes `resolveWorkCalendars()` to turn canonical `WorkCalendar` records into complete weekly calendars before calling the calendar-aware CPM functions. It resolves parent calendars recursively, inherits `DEFAULT` weekday definitions, applies explicit child day overrides, and carries forward date exceptions.

Child exceptions take precedence over parent exceptions when their date ranges match. Overlapping ranges are retained in precedence order, with the last matching range taking effect during calendar arithmetic.

The resolver rejects missing parents, cycles, duplicate calendar IDs, invalid weekdays, unsupported day types, inverted exception ranges, and malformed exception dates. A root calendar with an explicit `DEFAULT` day is not assigned invented hours; a review issue is returned and that day is treated as non-working until the source definition is repaired.

## Deliberate limitations

- This does not claim full Microsoft Project or Primavera calendar parity.
- MPXJ date-ranged work-week definitions are expanded into explicit calendar exceptions during import. Recurrence expansion and date ranges are retained as concrete exceptions for the scheduler; source-specific recurrence semantics still require fixture-based verification.
- Project-level minutes-per-day, minutes-per-week and days-per-month settings, plus each calendar effective minutes-per-day, are preserved during import.
- The MPXJ envelope now preserves LocalDateTime values, including task start/finish and baseline timestamps. This is covered by adapter regression tests; source time-zone semantics still require validation.
- The canonical-project scheduling adapter converts project-day durations and relationship lags to working hours using the imported project minutes-per-day setting. It requires the caller to supply a UTC project-start timestamp after resolving the source local time zone; it does not guess a time zone.
- The supplied MPP/XML sample pair has not yet been parsed and compared through MPXJ. No fidelity claim is made from static XML inspection alone.

## Canonical project scheduling adapter

`calculateProjectCalendarCpm(project, projectStartUtc)` resolves inherited calendars and converts the canonical project activities and relationships into the calendar-aware CPM engine input. The source project's `minutesPerDay` setting is mandatory; the adapter deliberately refuses to assume an eight-hour day. Activities without an explicit calendar use the calendar marked as the project's default. The caller must provide `projectStartUtc` after resolving the source file's local-time zone; no zone is inferred.

MPXJ date-ranged work weeks are expanded using `getExpandedCalendarExceptionsWithWorkWeeks()` and retained as date-specific working-hour exceptions. This avoids dropping custom work-week patterns when passing into a scheduler that represents date overrides rather than named work-week objects.

The MPXJ adapter reads each calendar's raw weekday flags and locally defined working hours, preserving `DEFAULT` rather than flattening inherited values. Regression fixtures cover a derived calendar, a date-ranged Saturday work week, and the project/calendar duration settings. The calendar resolver then performs inheritance in BuildPlan's own model.
