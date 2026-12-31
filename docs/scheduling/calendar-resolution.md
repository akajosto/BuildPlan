# Calendar inheritance and scheduling readiness

The scheduling package exposes `resolveWorkCalendars()` to turn canonical `WorkCalendar` records into complete weekly calendars before calling the calendar-aware CPM functions. It resolves parent calendars recursively, inherits `DEFAULT` weekday definitions, applies explicit child day overrides, and carries forward date exceptions.

Child exceptions take precedence over parent exceptions when their date ranges match. Overlapping ranges are retained in precedence order, with the last matching range taking effect during calendar arithmetic.

The resolver rejects missing parents, cycles, duplicate calendar IDs, invalid weekdays, unsupported day types, inverted exception ranges, and malformed exception dates. A root calendar with an explicit `DEFAULT` day is not assigned invented hours; a review issue is returned and that day is treated as non-working until the source definition is repaired.

## Deliberate limitations

- This does not claim full Microsoft Project or Primavera calendar parity.
- Source-specific work-week rules and time-zone interpretation still require dedicated mapping and validation.
- The MPXJ envelope now preserves LocalDateTime values, including task start/finish and baseline timestamps. This is covered by adapter regression tests; source time-zone semantics still require validation.
- The calendar-aware scheduler expects durations and lags in working hours and UTC timestamps. Conversion from imported duration units and source project calendars must be explicit.
- The supplied MPP/XML sample pair has not yet been parsed and compared through MPXJ. No fidelity claim is made from static XML inspection alone.
