# Architecture decision record — initial

## Product boundary
BuildPlan is an independent construction planning and project controls product. It is separate from GridScalr/OpenTakeoff. Future quantity/BOQ integration will use a documented adapter/API and will not couple the two applications' internal models.

## Canonical data
BuildPlan owns a versioned project model. MPP, MSPDI XML, Primavera XER/PMXML and IFC are import/export formats. Importers must preserve original source files, source identifiers and conversion diagnostics.

## Scheduling
The project model stores the schedule profile and authoritative calculation engine. The first native engine is an explicitly limited implementation used to establish domain contracts and tests. MPXJ and other candidate engines remain adapters until interoperability and schedule-parity tests pass.

## Application
Planned: React + TypeScript shared UI, Tauri 2 desktop shell, browser deployment, SQLite local persistence and PostgreSQL hosted persistence. These are target decisions, not implemented components in this scaffold.

## Data integrity
- Stable UUIDs for native entities.
- Explicit project schema version.
- Baselines and status updates are immutable snapshots/revisions.
- Actuals, remaining duration, physical progress and forecast dates are separate fields.
- Unsupported import/export fields must appear in a conversion report.
