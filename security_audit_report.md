# Security Audit Report

Date: 2026-12-20  
Scope: static, client-side Groupify app in this repository (`index.html`, `src/app.js`, `src/css/styles.css`). The app has no application server, auth boundary, or runtime package dependencies in `package.json`.

## Executive summary

One low-severity data export issue was verified and fixed: participant names beginning with spreadsheet formula characters could be interpreted as formulas after CSV export. History rendering was also hardened to avoid an untrusted string HTML sink. No critical or high-severity issue was confirmed in the reviewed client-side paths.

## Phase 1 — Reconnaissance

- Static HTML/CSS/vanilla JavaScript app, served as static files.
- User data and preferences are stored in browser `localStorage`.
- Main flows: paste/type names, import a file, generate groups, view history, export CSV, print/copy results.
- No authentication, backend API, cookies, message bridge, or server middleware exists in the project.

## Phase 2 — Hunting

Reviewed local storage reads/writes, file import, DOM HTML sinks, dynamic toast/history/results rendering, CSV output, inline event handlers, and network/API primitives.

| Finding | Severity | Status |
| --- | --- | --- |
| CSV formula injection from imported participant names | Low | Fixed and regression-tested |
| Unescaped stored `groupCount` in history `innerHTML` | Hardening issue; exploit reachability not established | Fixed by DOM text rendering |
| Inline toast close handler and interpolated toast markup | Hardening issue | Fixed by DOM APIs and `textContent` |

The history value is written by this app to same-origin `localStorage`; no external write path was found. It was not reported as an exploitable XSS vulnerability because a realistic attacker path was not established. The sink was still removed.

## Phase 3 — Validation

PoC/regression cases are in [`tests/app.test.js`](tests/app.test.js):

- Spreadsheet names beginning with `=`, `+`, `-`, or `@` (including leading whitespace) must get a literal prefix before spreadsheet evaluation.
- Embedded commas, quotes, and newlines remain correctly quoted in CSV cells.
- Stored HTML payloads in history remain text; malformed history storage is treated as empty.
- Common HTML/script payloads are escaped by the existing HTML text helper.

Threat model for the CSV issue: a user imports a shared participant file containing a formula-like name, exports the resulting groups, and opens that CSV in spreadsheet software. Spreadsheet evaluation behavior depends on the application and settings, so severity is low; the export now prefixes formula-like values with an apostrophe and doubles embedded quotes.

## Phase 4 — Reporting

- No critical/high findings validated.
- CSV formula injection: Low; reproducible through imported names followed by CSV export; mitigated in `escapeCsvCell`.
- Stored history DOM injection: sink removed. Exploit requires an untrusted actor to write this origin's `localStorage`; no such actor-controlled write path was found in scope.
- Results cards still use `innerHTML`, but participant names are passed through `escapeHtml` and the other interpolated values are generated numeric group indices.

## Phase 5 — Structured output

This Markdown file is the structured audit artifact. Scope is limited to repository code; deployment headers (CSP, HSTS, framing, and related policies) are configured at the static hosting layer, which is not present here and was not changed.

## Phase 6 — Patch and independent verification

- `src/app.js`: use DOM nodes and `textContent` for toasts and history; validate history shape and numeric/date display; encode CSV quotes and neutralize formula prefixes.
- `src/css/styles.css`: give compact icon, stepper, small action, and toast-close controls 44 px targets; reset the toast close button styling.
- Regression suite: `npm test` passed; syntax check and `git diff --check` passed.

