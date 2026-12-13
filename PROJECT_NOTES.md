# BRO Project Notes

Last updated: 2026-12-13 (Africa/Johannesburg).

## Purpose and Structure

BRO (Business Records & Operations) is the business records application for
Solai Aqua Farms. The Git repository is `D:\BRO\APP`.

- `app/`: React 18 frontend, Vite, PWA configuration, and Recharts reports.
- `app/src/screens/`: Application pages.
- `app/src/App.jsx`: Login state, screen navigation, and role-based tabs.
- `app/src/api.js`: API requests and session token handling.
- `api/`: Node.js / Express REST API using MySQL through mysql2.
- `api/src/routes/`: Endpoints under `/api/v1`.
- `api/migrations/`: Numbered SQL migrations for schema changes and seed data.
- `api/scripts/`: Migration runner, user creation, and historical Excel import.

The app manages sales, expenses, suppliers, reports, Excel exports, and money
movements. Login uses a phone number and PIN, with admin and staff roles.
Staff can modify their own sales/expenses only when the entry date is today;
admins can modify entries from any date. Transaction records use soft deletion.

Existing reporting queries run directly inside API route files. They are not
stored procedures. The README references Design Document v1.0, but that document
was not located during the project inspection.

## Completed: Daily Summary

Implemented and deployed. The user confirmed both local functionality and that
the change appeared in production on 2026-10-05.

- Page: `app/src/screens/DailySummary.jsx`.
- Navigation: Daily Summary tab in `app/src/App.jsx`, available to both roles.
- Styling: `app/src/styles.css`, including horizontal scrolling for navigation
  and the summary table on narrow screens.
- Endpoint: `GET /api/v1/dashboard/daily-summary?from=YYYY-MM-DD&to=YYYY-MM-DD`.
- API implementation: `api/src/routes/dashboard.js`, protected by `requireAuth`
  without `requireAdmin`.

Filters: Current Month (default), Today, Last Month, Last 30 Days, Current Year,
Last Year, and Custom Range. Current Month and Current Year run through today,
matching the existing dashboard convention.

The table shows Date, Sales, Expenses, and Net (Sales minus Expenses), plus a
period totals row. Dates are inclusive. Days without activity appear as zero
rows. Both roles see business-wide totals, not just their own entries. Deleted
sales and expenses are excluded.

The API aggregates sales and expenses separately and combines them with
`UNION ALL` before grouping by date, avoiding multiplication of totals from
joining transaction tables. It returns:

```json
{
  "from": "2026-10-01",
  "to": "2026-10-01",
  "daily": [{ "date": "2026-10-01", "sales": 100, "expenses": 25, "net": 75 }],
  "totals": { "sales": 100, "expenses": 25, "net": 75 }
}
```

Date validation rejects missing, invalid, or reversed dates. The page has loading,
error/retry, and empty-period states, and cancels superseded requests. No new
database table, migration, or stored procedure was needed.

Verification: frontend production build passed; focused endpoint checks with a
mocked database and component checks passed. Automated browser screenshots and
agent-run live MySQL verification were not performed. The user confirmed the
feature worked locally and that it appeared in production.

## Running Locally

Start MySQL and ensure the API environment configuration points to the intended
database. Then use separate PowerShell terminals:

```powershell
cd D:\BRO\APP\api
npm run dev
```

```powershell
cd D:\BRO\APP\app
npm run dev
```

Default addresses: API `http://localhost:3000`, frontend `http://localhost:5173`.
Vite proxies `/api` to the local API. Build the frontend with `npm run build`
from `app/`.

## Deployment and Git

Frontend configuration targets Vercel; API configuration targets Railway.
Production API requests use `VITE_API_URL`; the API allows frontend origins via
`CORS_ORIGIN`.

The user pushed the Daily Summary changes, observed Railway building, and
confirmed the feature appeared in production. Deployment settings and the exact
production branch/URLs were not independently inspected.

At the notes checkpoint, Git reported only this existing untracked file:
`api/migrations/005_suppliers_seed.sql`. It was intentionally excluded from the
Daily Summary commit instructions. Do not include or run it automatically;
its release is a separate decision.

## Login Recovery

The user confirmed a local PIN reset worked. PINs are bcrypt hashes and the
original PIN cannot be recovered from the stored hash. A reset updates only
`users.pin_hash` for the matching phone, preserving the account and role.
`api/scripts/create-user.js` inserts a new account and is not a reset command.
No reset script was added to the repository. No PIN, phone number, or hash is
recorded in these notes. Production credential changes were not verified.

## Next Session

### Daily Transaction Expansion (Local Change)

Added clickable dates to Daily Summary. One date expands at a time to show
read-only sales and expenses, including descriptions, payment modes, entered-by
names, expense categories/suppliers, notes, and amounts. Both roles use the same
view. The existing `/sales` and `/expenses` endpoints accept identical `from`
and `to` dates and already exclude deleted records. The page loads every page
of results (100 per request), supports retry and empty lists, and cancels requests
when details close or the selection changes. Period changes close the details.
No API or migration changes were needed. The user subsequently confirmed that
transaction expansion was working in production.

Verification: production build and focused component checks passed, covering
multi-page loading, empty results, pagination errors, expand/collapse, rendered
transaction details, retry, and cancellation. Browser and live-data verification
are still pending. The frontend preview was started at `http://127.0.0.1:5173/`;
the API must be running separately to log in and load records.

Daily Summary and transaction expansion are deployed. Read these
notes and check the current files and Git status before continuing. Earlier chat
history was unavailable, so these notes record only this session's findings and
confirmed work. Update this file after future meaningful changes or deployments.

## Temple Management: Database Foundation

The user requested a simple temple module in the same app and database, with
separate temple records and login-based screens. Existing BRO workflows must
continue unchanged. Required masters: expense types (Flower, Oil, etc.), expense
categories (Daily Pooja, Weekly, Pournami, Annual Celebration, Deepavali),
contributors, and employees. Required transactions: contributions received,
regular expenses including salaries, and periodic pooja expenses. Required
reports: category-wise expenses and month-wise trends, with month/year/custom
period views.

Added `api/migrations/006_temple_schema.sql` with ten temple-prefixed tables:
`temple_user_access`, `temple_expense_types`, `temple_expense_categories`,
`temple_payment_modes`, `temple_contributors`, `temple_employees`,
`temple_events`, `temple_contributions`, `temple_expenses`, `temple_audit_log`.
Only the existing `users` table is referenced, for shared login identity. Temple
access uses admin and manager roles, explicitly assigned and independent of BRO's
admin/staff roles. The default temple role is manager. No access is
granted automatically. This migration does not modify existing tables or data.

The migration seeds initial expense types/categories and separate temple payment
modes. Contributions store payment date separately from contribution month;
multiple receipts in a month support partial or advance payments. Optional
employee/month references support salary payments. Event expenses must match
their event's category. Money uses DECIMAL(12,2), transactions/events use soft
deletion, and reporting date/category indexes are included. Master records are
deactivated with `is_active` rather than deleted. Month fields represent the
first day of a month.

The user reported successfully applying migrations 006/007 and granting their
existing login TMS admin access locally, then confirmed admin login and app
switching worked. Production deployment of TMS has not been confirmed. Shared login,
application access checks, switching, and a read-only TMS dashboard were later
implemented locally (see below). The four master APIs/screens and temple master
audit writes were subsequently added. Transaction APIs and entry screens still
need implementation. The schema stores actual payments, not
automatically generated monthly expenses. Historical commitment/salary rates,
scheduled expense templates, and account balances/transfers are not implemented.
Reports must exclude deleted transactions and count each event-linked payment
once. The API must validate positive amounts, valid date ranges, month fields,
and monthly contribution requirements.

Validation: structural checks passed for table count, foreign-key creation order
and referenced columns, unique constraint names, soft-delete fields, event/category
references, seeds, and absence of writes to BRO tables. MySQL execution and runtime
constraint checks remain pending; structural checks are not a SQL syntax test.

Do not run the full migration chain without reviewing pending
`005_suppliers_seed.sql`: the current runner applies all unapplied SQL files,
including that separate BRO supplier change. Railway currently starts the API
with `npm start`; the release configuration now runs selected migrations 006/007
as a pre-deploy step before starting the new API.

## Shared Login and Application Switching (Local Changes)

Application names:
- BRO - Solai Aqua Farms
- TMS - Nagarani Temple Management

One shared phone/PIN login now returns app memberships.
The login screen retains the original BRO name and Solai Aqua Farms caption,
as requested; TMS branding appears only after login.
Dual-access users get an
Application dropdown in the header and can switch without signing in again.
Single-app users go directly to their app and have no selector. The last selected
authorized app is remembered per user in sessionStorage; unauthorized stored
selections are ignored. BRO screens and master-data requests mount only in BRO.

Added `007_bro_user_access.sql`. It creates explicit BRO memberships for users
present at that migration checkpoint, preserving their existing BRO access.
Temple memberships remain explicit in `temple_user_access`, with admin/manager
roles independent of BRO admin/staff roles. Existing admins are not automatically
granted TMS access: grant it to the intended account with the script below.

Authentication middleware reloads active user status and memberships from the
database on every request, including requests carrying older JWTs. All BRO route
groups have a central BRO membership guard. `/api/v1/tms/*` requires TMS membership
and is handled separately. App membership and role revocation apply to existing
tokens. Public health and login remain accessible. `/users/me` returns the current
profile and app memberships. Deploying this code before the migrations will break
authenticated requests; there is deliberately no permissive missing-table fallback.

TMS has an initial read-only dashboard at `app/src/screens/TempleDashboard.jsx`,
using `/api/v1/tms/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD`. It shows contributions,
expenses, net, expenses by category, and monthly trends, with Current Month,
Current Year, and Custom Range filters. It reads only temple transaction tables,
excludes deleted records, and fills missing months with zeros. Net is not an
account balance. Master entry screens were subsequently added; transaction entry
screens remain future work.

### Local Setup / Deployment Order

Check that API database configuration targets the intended database, with the
existing BRO schema already migrated. Take the usual database backup before
applying migrations. The migration runner now supports selecting exact files:

```powershell
cd D:\BRO\APP\api
npm run migrate -- --only 006_temple_schema.sql 007_bro_user_access.sql
npm run grant-app-access -- YOUR_PHONE tms admin
```

Replace YOUR_PHONE with the existing administrator's login number. The grant
does not change their PIN or BRO role/access. Selected migrations run in filename
order and are recorded normally in schema_migrations; pending 005 is skipped.
No flags retains the runner's original apply-all behavior. The SQL migration runner
now accepts MYSQL_URL or DATABASE_URL, matching the API's production connection
configuration, and falls back to DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME locally.

Apply migrations before restarting/deploying the updated API, then deploy the
frontend and sign in again or reload. No migration or access grant was executed
by the agent. The user subsequently reported running the setup commands successfully
and verified admin login and switching locally. Production deployment has not been
confirmed.

`create-user` now grants the requested app memberships in the same transaction
as user creation. Its original four-argument usage still creates a BRO user.
Optional final argument: bro (default), tms, or both. Use manager for TMS-only
accounts; existing shared users.role stores staff for those accounts, but they
receive no BRO membership. The effective TMS role comes from temple_user_access.
`grant-app-access` grants/reactivates an existing user's membership; it does not
provide revocation or a user-management screen.

Validation: frontend production build passed. API tests passed for login,
independent app access, cross-app endpoint denial, roles, revocation, inactive or
missing accounts, dashboard date validation, and database failures. A migration
selection test verifies that only requested SQL files run. Frontend component
checks passed for dual-app switching, single-app restrictions, remembered choices,
app-specific roles, and logout. These tests use mocked database/component
boundaries. Live database and browser verification remain pending.

```powershell
# From api/
npm test
# From app/
node --test tests/application-switch.test.cjs
npm run build
```

## TMS Master Entry Screens (Local Changes)

Added TMS navigation for Dashboard, Expense Types, Expense Categories,
Contributors, and Employees. The four master views have search, Active/Inactive/All
filters, add/edit forms, and an Active checkbox. Contributor fields include phone,
address, optional monthly commitment/start month, and notes. Employee fields
include designation, phone, salary, joining/leaving dates, and notes. Types and
categories have names and display order. Deactivation preserves transaction
references; no hard-delete endpoint exists. Expense Types, Expense Categories,
and Employees are now admin-only. Admins and managers can maintain Contributors.
The login screen retains the original BRO branding.

Implementation:
- `app/src/screens/TempleWorkspace.jsx`: TMS navigation.
- `app/src/screens/TempleMasters.jsx`: four master views and forms.
- `api/src/routes/temple-masters.js`: whitelist-based master endpoints, mounted
  from `temple.js` under the existing TMS application guard.
- `api/src/utils/temple-audit.js`: audit writes only to temple_audit_log.

Endpoints: GET/POST `/api/v1/tms/masters/:kind` and PUT
`/api/v1/tms/masters/:kind/:id`, where kind is expense-types, expense-categories,
contributors, or employees. List responses contain `records`; saves return
`record`. Lists include inactive records so they can be reactivated. Writes use
validation and fixed SQL identifiers, with data and old/new audit snapshots
committed atomically. Duplicate expense type/category names return 409. Dates,
phones, amounts, IDs, and unknown body fields are validated. No new migration is
required beyond the existing temple schema and access migrations.

Validation: frontend production build, 19 API checks, and 11 frontend component
checks passed. Coverage includes all master workflows, validation, deactivation
and reactivation, cross-app access denial, duplicate names, audit rollback,
search/filtering, form payloads, save errors, and app switching. Database/component
boundaries were mocked. Browser and real-data save verification are pending.
Local frontend and API were started on ports 5173 and 3000. These master changes
have not been pushed or deployed. The user confirmed all four master screens were
visible with their admin login; real master saves have not been confirmed.
Contributions/expenses transaction entry was subsequently implemented below.

## TMS Contributions and Expenses (Local Changes)

Added Contributions and Expenses tabs to TMS, with paginated date-filtered lists,
Current Month/Current Year/Custom Range filters, and full-period amount totals.
Each view supports add, edit, and confirmed soft deletion with an optional reason.
The dashboard queries the same temple tables and refreshes when reopened.
No additional migration was needed.

Contributions capture received date, contributor, monthly/donation kind, applicable
contribution month, amount, temple payment mode, reference, and notes. Monthly
contributions require a month; donations store no contribution month. Multiple
receipts per contributor/month support partial and advance payments. Selecting
a contributor suggests their monthly commitment when amount is blank; users can
override it. Cash-flow reports use received date, not contribution month.

Expenses capture payment date, description, type, category, amount, payment mode,
optional employee/payment month, payee, reference, and notes. Salary requires an
employee and payment month. Selecting an employee suggests the master salary when
amount is blank. These are actual payments, not scheduled/automatically generated
monthly expenses. Existing pooja events can optionally be linked and must match
the expense category. A pooja-event creation screen has not been built yet;
category-based pooja expenses work without an event.

APIs are in `api/src/routes/temple-transactions.js`, mounted under the TMS guard:
- GET `/api/v1/tms/transactions/bootstrap` returns temple master options/server date.
- GET `/api/v1/tms/transactions/contributions` or `/expenses` accepts inclusive
  from/to dates and page/limit (50 default, 100 maximum). It returns records, total
  record count, and total amount across the entire period, not just the page.
- POST creates; PUT `/:id` edits; DELETE `/:id` soft-deletes.

Writes validate amounts, dates/months, identifiers, and master references. New
transactions cannot select inactive masters; historical entries may keep their
original inactive references while editing. No record is hard-deleted. Changes
and temple audit snapshots commit or roll back together. Admins can edit/delete
any entry; managers can edit/delete only their own entries dated today, matching
BRO's policy. Managers cannot move those entries to a different date. Creating a
backdated entry remains possible, as in BRO, but subsequent changes require admin.
Deleted records are excluded from lists and dashboard totals. No restore UI has
been added for temple transactions.

Frontend: `app/src/screens/TempleTransactions.jsx`, mounted by TempleWorkspace
with the effective TMS user role. Original BRO login branding is retained.
Validation: production build passed, along with 28 API checks and 17 frontend
checks. Coverage includes monthly/one-time receipts, separate payment/month
dates, partial receipts, salary requirements, inactive selections, event-category
matching, full-period pagination totals, role/ownership rules, confirmed soft
deletion, audit rollback, form payloads, and existing masters/app switching.
Tests use mocked database/component boundaries. The user subsequently confirmed
that contributions and expenses saved successfully and appeared in the dashboard
locally. Agent-run browser verification remains pending. Local frontend/API are
running on ports 5173/3000.

## Production Release Preparation

The user authorized moving TMS live after successful local testing. Railway's
pre-deploy configuration now runs only migrations 006/007 before the new API
starts, skipping unrelated supplier migration 005. The migration runner supports
the same MYSQL_URL/DATABASE_URL connection settings as the API. Repeated deploys
skip recorded migrations. An added test verifies production URL selection and
already-applied migration behavior. Final release API checks and frontend build
passed. Existing BRO users are backfilled into bro_user_access; the intended
administrator still needs an explicit production temple_user_access grant.

Release completed on 2026-12-10 from main at commit f8c0084
(`Add Nagarani TMS with shared login and isolated temple records`). The user
renewed Railway CLI authentication; this checkout is linked to the existing BRO
project's production/BRO API service.

Production results:
- Railway deployment 343f3d5f-7cbd-4939-a295-40d2d9327ca4 reported SUCCESS.
- Deployment logs confirmed migrations 006 and 007 applied successfully before
  the API started. Migration 005 was excluded and remains locally untracked.
- Vercel serves the new bundle with TMS branding, master screens, and transactions.
- Frontend: https://bro-eight-teal.vercel.app
- API: https://bro-production-9130.up.railway.app
- The grant-app-access script ran inside the deployed API over Railway SSH and
  granted TMS admin to the user's existing production login. A read-only
  `/users/me` check confirmed BRO admin and TMS admin memberships.
- Authenticated read-only checks returned HTTP 200 for BRO masters/sales, all four
  TMS masters, transaction bootstrap, dashboard, contributions, and expenses.
  Public health and the Vercel-origin CORS preflight also passed.

No production PIN was changed or printed. Smoke checks used a short-lived token
generated inside the API container, never printed. No test financial transactions
were written to production. Local contributors, employees, and test entries were
not copied; the deployment creates schema/seeds and the explicit admin grant.
Users should reload or sign out/in to refresh application memberships. Visual
browser checks and the user's final production confirmation remain pending.

The initial release result was recorded after f8c0084 and is included in the
subsequent manager-permission update.

## Manager Master Permissions

The user requested that managers not have access to Expense Types, Expense
Categories, or Employees. Those three master tabs are hidden from managers and
their master APIs reject GET/POST/PUT requests from non-admins with HTTP 403.
Contributors, Contributions, Expenses, and Dashboard remain available to managers.
Expense entry still receives the type/category/employee options it needs through
transaction bootstrap; this does not grant master-management access. A previously
selected restricted master view falls back to Dashboard after losing admin role.
Admin access and BRO behavior are unchanged. No migration is required.

Validation: production build and 49 automated checks passed (30 API, 19 frontend),
including denied manager reads/writes and navigation restrictions. Released as
commit d4e75e0. Railway deployment c0ab1238-a843-4b56-8cf7-a04fd8ace856 reported
SUCCESS, and Vercel served the updated frontend bundle.

Read-only production checks confirmed Siva Saravanan's active TMS manager account
exists and receives 403 for the three restricted master endpoints, 200 for
Contributors, and 200 for expense-entry bootstrap. The existing TMS admin retains
200 access to all four masters. No PIN was read or changed. This final verification
note is a local documentation update after the permission release push.

## Monthly Account Book and PDF (Local Changes)

Added Account Book in TMS navigation for admins and managers. A native month
selector defaults to the current month. The report displays an account-notebook
table with Date, Particulars, Credit (INR), Debit (INR), monthly totals, and net for
the month. Contributions/donations are credits by received_date; expenses are
debits by exp_date. Contribution month appears in the particulars but does not
change cash-flow dating. Deleted transactions are excluded, and all entries are
included, not just a page of the transaction lists. Net is receipts minus
payments for the month, not an opening/closing account balance.

Endpoints under the existing TMS application guard:
- GET `/api/v1/tms/reports/monthly-book?month=YYYY-MM`: JSON report.
- GET `/api/v1/tms/reports/monthly-book/pdf?month=YYYY-MM`: PDF attachment named
  `TMS-Account-Book-YYYY-MM.pdf`, downloaded with the existing authenticated helper.

Both outputs use `api/src/utils/temple-account-book.js` and one UNION ALL query
over temple transactions, sorted by date/creation time/kind/id. Date boundaries
handle leap years. Integer cents are used when totaling returned amounts. The PDF
renderer is `api/src/utils/temple-account-book-pdf.js`, using PDFKit 0.17.2 for
production Node 18 compatibility. A4 portrait pages have ruled columns, repeated
temple/month headings, page numbers, and wrapped particulars; normal rows and the
final totals are kept together where possible. Empty months still produce a PDF.

The bundled Google Fonts Noto Sans Tamil variable font supports English, Tamil,
and currency glyphs. Font and matching OFL license are in `api/assets/fonts/`.
Source: https://github.com/google/fonts/tree/main/ofl/notosanstamil
Only this font is required at runtime; no system font or network lookup is used.

Frontend: `app/src/screens/TempleAccountBook.jsx`. The download uses the currently
selected month, has a preparing/error state, and keeps a visible report on PDF
download failure. Month changes cancel stale report requests. No schema migration
or BRO business logic change was required.

Validation: production frontend build passed; 37 API checks and 24 frontend checks
passed. Tests cover month validation/leap years, exact totals, full-month queries,
deleted-record filtering, PDF headers/filename, admin/manager access, empty/negative
months, Tamil font coverage, long multi-page output, month selection, and download
failure. A read-only check against the configured database successfully queried
the report and generated a PDF. A synthetic 24-entry, two-page sample was rendered
to images using a temporary PyMuPDF 1.26.7 installation outside the repo; first and
last pages were visually inspected for headings, columns, Tamil rendering, page
numbers, and totals. Preview artifacts are in the OS temp directory and are not
part of the release. Browser verification of the new page remains pending.

Published on 2026-12-10 after the user's authorization, as commit fe31148
(`Add monthly temple account book with PDF download`). Railway deployment
4a70eb35-06c0-4922-b3cf-24fcf73320d3 reported SUCCESS. Vercel's public bundle
included the monthly account-book and PDF endpoints.

Read-only production checks for the existing admin and Siva's manager account
returned HTTP 200 for the JSON report and PDF attachment. Credit/debit totals
matched the returned entries, the attachment filename matched the selected month,
the output started with a valid PDF signature and included an embedded font.
An unauthenticated report request returned 401. No production records were added
or changed for verification. The final deployment note is a local documentation
update after the release push. User browser confirmation remains pending.

Both local frontend/API are available on ports 5173/3000. The unrelated supplier
migration 005 remains excluded.

## Dashboard Expense Insights and Financial-Year Book

The user approved implementing and deploying expense-type breakdown and
previous-period comparison. Dashboard now includes horizontal bars with amounts
and percentage shares by expense type (Flower, Oil, Salary, etc.). The Expenses
Paid KPI shows previous-period spending, absolute change, and percentage change.
The comparison uses the immediately preceding equal-length inclusive date range;
its exact dates and day count are displayed. Zero previous expenses produce no
percentage rather than an infinite or misleading increase. Reports include
historical expenses against deactivated masters and exclude deleted entries.
The existing category report and monthly trend remain. Contribution outstanding
and event budget KPIs were not implemented; those require additional rules.

The dashboard yearly preset is Current Financial Year, starting April 1 (the
preceding year's April when today is in January-March). The pending annual
account-book work was completed in the same release. Account Book now offers
Monthly or Annual (Apr-Mar), with a financial-year starting-year field. For 2026,
the annual report covers 2026-04-01 through 2027-03-31 and is labelled FY 2026-27.
The PDF repeats the FY label and full date range, and uses Annual Totals and Net
for Financial Year. Existing monthly endpoints/output remain supported.

Annual endpoints: `/api/v1/tms/reports/annual-book?year=2026` and
`/api/v1/tms/reports/annual-book/pdf?year=2026`. The year parameter is the starting
year, not a calendar-year range. Annual attachment:
`TMS-Account-Book-FY-2026-27.pdf`. Admin and manager access is retained. No schema
migration or production record changes are needed.

Validation: frontend production build, 41 API checks, and 29 frontend checks
passed. Coverage includes type shares, deleted filtering, comparison date windows,
zero baselines, fiscal year defaults, leap-day inclusion, April/March boundaries,
adjacent-year exclusion, annual PDF names, and existing monthly report behavior.
A synthetic financial-year PDF was rendered and visually checked for heading,
date range, totals, and layout. Browser visual checks remain pending.

Released on 2026-12-13 as commit a6fcffd (`Add temple expense insights and
financial-year account book`). Railway deployment
10e6832c-8f3c-4da0-a81f-4a601894a5e2 reported SUCCESS, and the public Vercel bundle
included expense-type bars, comparison labels, and Annual (Apr-Mar) controls.
Read-only production checks passed for both the existing admin and manager:
dashboard returned 200, expense-type amounts reconciled with total spending,
previous-period amounts matched a direct SQL sum, and FY 2026-27 covered exactly
2026-04-01 through 2027-03-31. Annual PDFs returned 200 with correct FY filenames
and PDF signatures. Monthly report access and manager employee-master denial
were also verified. No production financial records were changed for these
checks. This deployment verification note is a local update after the push.

## Browser Update Handling

The user reported an old dashboard on the correct production URL even after a
hard refresh. The active API was a6fcffd and a read-only fetch from the production
container confirmed the public Vercel bundle and service-worker precache contained
the new expense-type/comparison/FY controls. The user's browser state could not be
inspected directly. Local-machine direct requests to Vercel timed out, so the
public checks were performed from the production container.

Found that VitePWA's bare automatic registration was being injected without the
client update listener that reloads an already-open JavaScript application.
Added `app/src/PwaUpdateNotice.jsx` using the installed plugin's React registration
hook. It checks for updates on registration, window focus, and visibility return.
When a newer worker activates, it shows New version available / Update App and
waits for the user's click before reloading, avoiding interruption of financial
entry forms. The original login branding remains unchanged. Importing the
registration hook replaces the plugin's bare injected registerSW script.

Vercel now serves /, /index.html, /sw.js, and the legacy /registerSW.js entry point
with Cache-Control: no-store. Hashed static assets retain normal caching. New
users and refreshed sessions load the new registration code; an older already-open
session may require closing/reopening the site or a private-window visit once.
User confirmation of the original stale-browser issue is still pending.

Validation: frontend production build and two focused checks passed for update
callbacks, explicit reload only, focus/visibility checks, offline failures, and
cache-header configuration. No API or data changes. Deploying this fix next.
