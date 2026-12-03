# Flowboard

A blue & white kanban to-do app with a React frontend, an Express API, **SQL
Server** storage, image attachments, voice recordings, and PWA support so it
can be installed on a phone.

Sign in, drag cards between **To Do → In Progress → Done**, write rich-text
descriptions, attach screenshots, and record voice notes. Uploaded files are
stored on disk in `server/uploads`; tasks, users and attachment metadata live
in the `Flowboard` SQL Server database.

## Features

- Username + password login (JWT session, bcrypt-hashed passwords)
- Three-column kanban board with native drag & drop and reordering
- Create / edit / delete tasks in a modal
- Rich text descriptions (bold, italic, underline, strikethrough, headings,
  lists, links, clear formatting)
- Multiple image attachments per task, uploaded immediately and served from
  `server/uploads`
- **Voice recordings** recorded in the browser (`MediaRecorder`) and stored as
  physical audio files next to the images
- **PWA**: web manifest, icons, service worker, offline app shell, and an
  install button in Settings
- **Settings dialog** to change the admin password, install the app, and see
  the active database
- **Lazy-loaded columns**: 10 cards per scroll batch, capped at 50 per column
- **Clear the Done column**: the Done header has a delete-all button with a confirmation step
- **Background retention**: tasks older than 3 months are deleted automatically
  (configurable, runs hourly)
- Live task search
- Blue & white responsive UI
- Automatic SQL Server schema + seed data on startup

## Tech stack

| Layer    | Choice                                                    |
| -------- | --------------------------------------------------------- |
| Frontend | React 19 + Vite                                           |
| Backend  | Node.js + Express                                         |
| Database | Microsoft SQL Server (`mssql` / `tedious`)                |
| Auth     | `jsonwebtoken` + `bcryptjs`                               |
| Uploads  | `multer` → `server/uploads/` (images and audio on disk)    |
| PWA      | Hand-written manifest + service worker                    |

## Requirements

- **Node.js 22.12 or newer** (tested on Node 26)
- npm 10+
- A local SQL Server instance with a database named **`Flowboard`**
- SQL Server authentication enabled (the app logs in with a SQL username and
  password)

## 1. Prepare SQL Server

The app creates its own tables and seed data, but the database and a login
must exist first. Create the database once (SQL Server Management Studio or
`sqlcmd`):

```sql
CREATE DATABASE Flowboard;
GO
```

Create a dedicated login. Using Windows authentication for this setup step:

```sql
CREATE LOGIN flowboard_app WITH PASSWORD = 'use-a-strong-password';
GO

USE Flowboard;
GO
CREATE USER flowboard_app FOR LOGIN flowboard_app;
ALTER ROLE db_owner ADD MEMBER flowboard_app;
GO
```

`db_owner` lets Flowboard create its schema. Narrower permissions
(`db_ddladmin`, `db_datareader`, `db_datawriter`) also work.

## 2. Configure the app

Copy `server/.env.example` to `server/.env` and fill it in:

```ini
SQL_SERVER=localhost
SQL_PORT=1433
SQL_DATABASE=Flowboard
SQL_USER=flowboard_app
SQL_PASSWORD=use-a-strong-password
SQL_TRUST_CERT=true

JWT_SECRET=a-long-random-string

ADMIN_USERNAME=admin
ADMIN_PASSWORD=choose-a-seed-password
ADMIN_DISPLAY_NAME=Admin
```

`server/.env` is git-ignored. Startup is idempotent: the schema is created if
missing, the admin user is seeded **only when the users table is empty**, and
five example tasks are added only when there are no tasks.

If the SQL connection fails, the server prints the server, database, login and
the exact SQL error, then exits.

### Seeding a different admin password

Set `ADMIN_PASSWORD` **before the first startup** against a fresh database.
For an existing database, change the password in the app under
**Settings → Admin password** (the gear icon in the top bar), or reset it with
SQL:

```powershell
# Generate a bcrypt hash
node -e "console.log(require('./server/node_modules/bcryptjs').hashSync('new-password', 10))"
```

```sql
UPDATE dbo.users
SET password_hash = '<paste-the-hash-here>'
WHERE username = 'admin';
```

## 3. Install and run

```bash
npm install
npm run dev
```

Open **http://localhost:5173** and sign in with the `ADMIN_USERNAME` /
`ADMIN_PASSWORD` from `server/.env`. The API runs on
**http://localhost:4000**; Vite proxies `/api` and `/uploads` to it.

If port 5173 is taken, Vite picks the next free port. The dev server listens on
all interfaces (`host: true`), so the terminal also prints a network URL for
testing from a phone on the same Wi-Fi.

## PWA and phone access

Flowboard is installable and works offline as an app shell when served over
**HTTPS**. Installation, the service worker, and the microphone API all require
a secure context.

- **Deployed on IIS:** open `https://flowboard.stackfolio.cloud`, then use
  **Settings → Install Flowboard** (Android/Chrome) or **Share → Add to Home
  Screen** (iPhone/Safari).
- **LAN development:** `http://<pc-ip>:5173` opens the app on a phone, but the
  browser will not install it and voice recording will be blocked. Use HTTPS
  (the IIS deployment, or a tunnel such as `cloudflared tunnel --url
  http://localhost:4000`) to test those features on a phone.

The service worker is registered only in production builds, so run
`npm run build` (or use the IIS package) when testing PWA behavior.

## Voice recordings

In the task modal, choose **Record voice note**, allow the microphone, and tap
**Stop & attach**. The recording is uploaded as a real file to
`server/uploads/` and linked to the task like an image.

- Maximum recording length: 10 minutes
- Upload limit: 25 MB per file
- Accepted audio: WebM/Opus (Chrome, Edge, Firefox), M4A/AAC (Safari)
- Recordings can be played in the task modal and are deleted from disk when
  removed from a task or when the task is deleted

## Production build (without IIS)

```bash
npm run build
npm start
```

`npm start` serves both the API and the built React app from
**http://localhost:4000**.

## Deploy to IIS

The included packer builds a self-contained zip for IIS:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\pack-deploy.ps1 `
  -AdminPassword "your-seed-password"
```

It reads defaults from `server/.env`, builds the client, installs production
server dependencies into a staging folder, writes `server/.env` and
`web.config`, and produces:

```
dist\flowboard-deploy-<timestamp>.zip
```

Copy that zip to the IIS server and follow **`README-DEPLOY.md` inside the
zip**. The package uses **HttpPlatformHandler**, so IIS starts and proxies the
Node process automatically. The deployment guide covers the app pool, HTTPS
binding, folder permissions, SQL login, and updates.

Useful packer options:

| Option | Purpose |
| --- | --- |
| `-SqlServer`, `-SqlPort`, `-SqlDatabase`, `-SqlUser`, `-SqlPassword` | Override the database connection |
| `-AdminUsername`, `-AdminPassword` | Seed admin credentials for a fresh database |
| `-JwtSecret` | Signing secret (a random one is generated if unset) |
| `-NodePath` | Node executable path written into `web.config` |
| `-SkipBuild` | Reuse the existing `client/dist` |
| `-KeepStaging` | Keep the staging folder for inspection |

## Project layout

```
flowboard/
├── client/                     React + Vite frontend
│   ├── public/
│   │   ├── manifest.webmanifest  PWA manifest
│   │   ├── sw.js                 Service worker
│   │   └── icons/                PWA / Apple touch icons
│   ├── src/
│   │   ├── components/         Board, Column, TaskCard, TaskModal,
│   │   │                       SettingsModal, rich text editor, login…
│   │   ├── api.js              Fetch wrapper + token storage
│   │   ├── AuthContext.jsx     Login/session state
│   │   └── styles.css          Blue & white theme
│   └── vite.config.js          Dev proxy + LAN host
├── server/                     Express API
│   ├── src/
│   │   ├── routes/             auth, tasks, uploads
│   │   ├── db.js               SQL Server pool, schema + seed data
│   │   ├── auth.js             JWT middleware
│   │   ├── config.js           Environment configuration
│   │   └── index.js            App entry point
│   ├── .env                    Local secrets (git-ignored)
│   └── uploads/                Uploaded images and recordings
├── deploy/
│   ├── web.config.template     IIS HttpPlatformHandler config
│   └── README-DEPLOY.md        Deployment steps copied into the zip
├── scripts/
│   ├── pack-deploy.ps1         Build the IIS deployment zip
│   └── generate-icons.ps1      Regenerate PWA icons
└── package.json                npm workspaces + dev scripts
```

## Configuration

Set these in `server/.env` (or the process environment):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | API / production server port (IIS supplies this automatically) |
| `SQL_SERVER` | `localhost` | SQL Server host |
| `SQL_PORT` | `1433` | SQL Server TCP port |
| `SQL_DATABASE` | `Flowboard` | Database name |
| `SQL_USER` | `flowboard_app` | SQL login |
| `SQL_PASSWORD` | — | SQL login password |
| `SQL_ENCRYPT` | `false` | Set `true` if the server requires encryption |
| `SQL_TRUST_CERT` | `true` | Trust a local/self-signed certificate |
| `JWT_SECRET` | dev key | Secret used to sign login tokens |
| `ADMIN_USERNAME` | `admin` | Seed admin username |
| `ADMIN_PASSWORD` | `123456` | Seed admin password (first run only) |
| `ADMIN_DISPLAY_NAME` | `Admin` | Display name for the seed admin |
| `TASK_RETENTION_MONTHS` | `3` | Delete tasks older than this many months (`0` disables) |
| `TASK_RETENTION_CHECK_MINUTES` | `60` | How often the cleanup job runs |

> **Quoting:** dotenv treats an unquoted `#` as the start of a comment. Wrap
> values containing `#`, spaces or quotes in double quotes, for example
> `ADMIN_PASSWORD="P@ssw0rd#1"`.

## Column paging

Each board column loads **10 cards per batch** as you scroll and stops at
**50 cards**, even when more tasks exist. Search only filters the cards that
are currently loaded. The API enforces the same cap, so the client cannot load
more than 50 cards per column.

## Data & uploads

- Tables: `dbo.users`, `dbo.tasks`, `dbo.attachments` in **`Flowboard`**
- Files: `server/uploads/` (images and audio, 25 MB max each)
- Deleting a task deletes its attachment rows (cascade) and physical files
- A background job deletes tasks older than `TASK_RETENTION_MONTHS` (default
  `3`) on startup and every `TASK_RETENTION_CHECK_MINUTES` (default `60`),
  including their attachment files
- Unattached uploads older than one day are cleaned up at startup

To reset the app, stop the server and run:

```sql
USE Flowboard;
DELETE FROM dbo.attachments;
DELETE FROM dbo.tasks;
DELETE FROM dbo.users;
```

Delete the files in `server/uploads/` too. On the next start the schema stays,
and the admin user plus demo tasks are seeded again. (Identity values keep
counting; that is harmless.)

## API overview

All task and upload routes require `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/login` | `{ username, password }` → token + user |
| GET | `/api/auth/me` | Current user |
| PUT | `/api/auth/password` | `{ currentPassword, newPassword }` |
| GET | `/api/health` | API + database info |
| GET | `/api/tasks` | All tasks with attachments |
| GET | `/api/tasks?status=todo&offset=0&limit=10` | Paginated column: `{ tasks, total, hasMore }`, max 50 per column |
| POST | `/api/tasks` | Create a task |
| PUT | `/api/tasks/:id` | Update a task (title, description, status, attachments) |
| DELETE | `/api/tasks/:id` | Delete a task and its files |
| DELETE | `/api/tasks?status=done` | Delete every task in a column (used by “delete all” in Done) |
| PUT | `/api/tasks/reorder` | Persist drag & drop order `{ status, ids }` |
| POST | `/api/uploads` | Multipart file upload (`file` field; images and audio) |

Task descriptions are stored as sanitized HTML, so rich text survives
round-trips through the API.
