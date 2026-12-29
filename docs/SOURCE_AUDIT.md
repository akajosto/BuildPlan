# Feasibility source audit — 2026-12-29

This document records a refreshed desk audit of the candidate projects. It is not a substitute for local builds, licence counsel, or round-trip tests against Microsoft Project and Primavera P6.

## Open Planner Studio (OPS)

- Repository: https://github.com/OpenAEC-Foundation/open-planner-studio
- Current repository changelog inspected: v2026.53.0, dated 2026-12-28.
- Licence: LGPL-3.0-or-later; the repository also contains a separate GPL-3.0 licence file and third-party dependency notices. Audit each copied or bundled component separately.
- Stack: React 19, TypeScript, Tauri 2, Canvas 2D Gantt, Zustand/Immer, Vite and Tailwind CSS 4. Node 22 is required for development.
- The project now provides a headless Node 22 package, @openaec/open-planner-core, built from the same scheduling core used by the app. Its documented API opens IFC, calculates a schedule and writes IFC.
- OPS uses IFC 4.3 as its native schedule format. This is a significant architectural mismatch with BuildPlan's decision to own a canonical construction-planning model rather than make IFC the authoritative project database.
- Current README limitations include read-only MPP and XER import, no cost-management reports, fixed-anchor cross-project relationships, and loss of several fields on P6 XML export (including baselines, deadlines, activity codes, custom fields and notes).
- OPS has useful UI, Gantt, calendars, progress, resource and scheduling concepts. Reuse remains conditional on a source-level dependency/licence audit and an isolated prototype proving that the selected components can operate against BuildPlan's model without importing IFC-centric assumptions.

## MPXJ

- Project: https://www.mpxj.org/
- Current version found: 16.12.2, released 2026-12-16.
- Licence: GNU LGPL; inspect the distribution's legal folder for third-party licences and notices.
- Java library with Python/.NET integration options and a neutral schedule model.
- Reads MPP (read-only), MSPDI XML, MPX, Primavera P6 XER and PMXML, Primavera P3, SureTrak, Asta Powerproject and numerous other planning formats.
- Writes MPX, MSPDI XML, Primavera P6 XER, Primavera PMXML, Planner and SDEF. It does not write native MPP.
- This makes MPXJ the leading candidate for BuildPlan's import/export adapter, subject to fixture-based tests for field fidelity, stable IDs, calendars, baselines, actuals, relationships and round trips.
- Do not treat format support as proof of complete field preservation. Use the MPXJ field guide and conversion reports to expose missing or transformed data.

## mpptool

- Repository: https://github.com/cruiseliner/mpptool
- Rust CLI; its own code is MIT OR Apache-2.0. It depends on mpxj-rs, LGPL-2.1-or-later, so distributed binaries must account for that dependency and its relinking notices.
- Reads MPP, MPX, MSPDI XML, Primavera XER and P6 XML; writes MSPDI XML, but currently has no XER writer.
- Current README documents CPM, schedule-risk Monte Carlo, schedule comparison/variance, DCMA-style checks, resource loading, earned-value reports, Last Planner PPC, takt/flowline, WSJF and throughput forecasting.
- Resource levelling is a simple serial process that delays tasks only within available float; each resource is treated as a single unit. It does not provide the full levelling behaviour expected from Microsoft Project or P6.
- Known Primavera mappings omit or simplify secondary constraints, activity codes, UDFs, steps, expenses, baselines, resource curves, LOE/WBS-summary semantics and cross-project relationships. The project calendar is used for some imported calculations.
- Treat mpptool as a supplementary comparator, QA utility and source of useful analysis ideas, not as BuildPlan's authoritative scheduling or interoperability engine.

## Current architecture decision

1. Keep BuildPlan's own canonical project model and native storage format authoritative.
2. Prototype MPXJ as an isolated conversion service. Preserve source files and stable external identifiers; emit structured compatibility warnings.
3. Use OPS selectively as a reference or source of isolated UI components only after licence and model-coupling review. Do not embed its IFC-based core as BuildPlan's canonical engine.
4. Use mpptool as an optional secondary checker for imported schedules, risk and selected reports. Never assume its result is authoritative.
5. Do not select any candidate as the sole CPM engine until representative construction schedules have been compared against Microsoft Project and P6 reference outputs.
6. No third-party code has been copied into BuildPlan by this audit.

## Sources

- OPS repository and README: https://github.com/OpenAEC-Foundation/open-planner-studio
- OPS changelog: https://github.com/OpenAEC-Foundation/open-planner-studio/blob/main/docs/CHANGELOG.md
- MPXJ supported formats: https://www.mpxj.org/supported-formats/
- MPXJ summary/version: https://www.mpxj.org/summary.html
- MPXJ changelog: https://www.mpxj.org/CHANGELOG/
- MPXJ field guide: https://www.mpxj.org/field-guide/
- MPXJ native MPP FAQ: https://www.mpxj.org/faq/
- mpptool README and limitations: https://github.com/cruiseliner/mpptool
