# BRO Project Notes

Last updated: 2026-10-05 (Asia/Calcutta).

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
No API or migration changes were needed. This addition has not been deployed or
confirmed by the user yet.

Verification: production build and focused component checks passed, covering
multi-page loading, empty results, pagination errors, expand/collapse, rendered
transaction details, retry, and cancellation. Browser and live-data verification
are still pending. The frontend preview was started at `http://127.0.0.1:5173/`;
the API must be running separately to log in and load records.

The original Daily Summary is deployed; transaction expansion is a local addition. Read these
notes and check the current files and Git status before continuing. Earlier chat
history was unavailable, so these notes record only this session's findings and
confirmed work. Update this file after future meaningful changes or deployments.
