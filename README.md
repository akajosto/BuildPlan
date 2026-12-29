# BuildPlan

Independent construction project planning and controls application.

## Current status
Foundation scaffold — Phase 0/1 starting point. This is not yet a production scheduler and does not claim MPP/XER round-trip compatibility.

## Initial principles
- Canonical, versioned BuildPlan project model; source formats are adapters, not the database.
- Preserve imported source files and report unsupported fields rather than silently dropping them.
- Keep scheduling engine authority explicit by profile.
- Track baseline, data date, actual progress and forecast separately.
- Desktop and browser share the TypeScript domain packages.
- No upstream repository is modified by this project.

## Structure
- `packages/project-model`: core project, WBS, activity, relationship, calendar and progress types.
- `packages/scheduling`: initial CPM calculation for finish-to-start networks on a single continuous working-time axis. Calendar-aware scheduling is a later milestone.
- `packages/tracking`: status update and progress variance calculations.
- `docs`: architecture, roadmap and interoperability policy.

## Requirements
- Node.js 22+
- npm 10+

## Run
```bash
npm install
npm test
npm run typecheck
```

## Important scheduling limitation
The initial CPM implementation supports FS dependencies and a single duration unit. It is a testable domain foundation only. SS/FF/SF, leads/lags, calendars, constraints, resource levelling, split tasks and native-format fidelity are not yet implemented.
