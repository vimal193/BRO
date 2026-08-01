# BRO — Solai Aqua Farms
Business Records & Operations. React PWA + Node API + MySQL.

## First-time setup
1. MySQL running locally, database created: `CREATE DATABASE bro_dev;`
2. API:
   cd api
   copy .env.example .env     (then edit DB_PASS and JWT_SECRET)
   npm install
   npm run migrate            (creates all tables + seed data)
   npm run create-user -- "Vimalan" 9999999999 1234 admin
   npm run create-user -- "Brother" 8888888888 1234 staff
   npm run dev                (API on http://localhost:3000)
3. App (new terminal):
   cd app
   npm install
   npm run dev                (open http://localhost:5173, login with phone + PIN)

## Structure
- api/  Express REST API (/api/v1), MySQL via mysql2, JWT auth
- app/  React (Vite) PWA, proxies /api to :3000 in dev

## Conventions
- Design Document v1.0 is the source of truth for screens, endpoints, schema
- Migrations are forward-only numbered .sql files in api/migrations
- All money DECIMAL(12,2); soft deletes everywhere; audit_log on every change
