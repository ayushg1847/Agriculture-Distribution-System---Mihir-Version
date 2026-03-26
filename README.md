# KisanSetu — Agriculture Distribution Network

A full-stack Node.js + SQLite web platform connecting Indian farmers with exporters for crop trade matching, contract generation, and trade analytics.

---

## Project Structure

```
agriculture-distribution-network/
├── server.js           ← Express backend (NEW — was missing)
├── package.json        ← Node.js dependencies (NEW — was missing)
├── app.js              ← Frontend JS for dashboard.html / analytics.html
├── role-login.js       ← Frontend JS for login pages
├── index.html          ← Main SPA (farmer/exporter/admin portals)
├── dashboard.html      ← Operations dashboard
├── analytics.html      ← Analytics page
├── farmer-login.html   ← Farmer login portal
├── exporter-login.html ← Exporter login portal
├── admin-login.html    ← Admin login portal
├── styles.css          ← Shared styles
├── store.json          ← Seed data (auto-loaded into SQLite on first run)
├── app.db              ← SQLite database (auto-created)
└── uploads/            ← Uploaded files directory (auto-created)
```

---

## Quick Start

### Prerequisites
- Node.js v18+  →  https://nodejs.org

### Install & Run

```bash
npm install
npm start
# open http://localhost:3000
```

---

## Demo Accounts

| Role     | Email                 | Password    |
|----------|-----------------------|-------------|
| Admin    | admin@example.com     | admin123    |
| Farmer   | farmer@example.com    | farmer123   |
| Exporter | exporter@example.com  | exporter123 |

---

## What Was Fixed / Added

The original project ZIP was frontend-only — the backend was completely missing.

### Added: server.js
Complete Express + better-sqlite3 backend with:
- Session-based auth (register / login / logout)
- SQLite schema auto-created on first run
- store.json seed data auto-imported on first run
- All API routes for farmers, exporters, matches, contracts, chat, files, profile, admin
- Dual route support: /api/... (used by app.js) AND short paths like /login, /farmer-listings (used by index.html)
- Auto-matching engine (score-based) triggers when listings are approved
- Admin approve/reject with auto-match and notification
- File upload via multipart and base64
- Rule-based AI assistant for KisanAI chat

### Added: package.json
Dependencies: express, express-session, better-sqlite3, multer, uuid

### Added: .gitignore
Excludes node_modules, uploads, .env, SQLite WAL files

---

## Environment Variables

| Variable       | Default                   | Description           |
|----------------|---------------------------|-----------------------|
| PORT           | 3000                      | HTTP server port      |
| SESSION_SECRET | kisansetu-dev-secret-2026 | Session cookie secret |

```bash
PORT=8080 SESSION_SECRET=mysecret node server.js
```
