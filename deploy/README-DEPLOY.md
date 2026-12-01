# Flowboard — IIS deployment

This folder is the ready-to-copy deployment for IIS. It contains the built
React app, the Express API, production `node_modules`, the SQL Server
configuration, and a `web.config` that hosts Node through
**HttpPlatformHandler**.

Target URL: **https://flowboard.stackfolio.cloud**

## 1. Server prerequisites

1. **Node.js 22 or newer** (x64) installed on the IIS server. Confirm with:
   ```powershell
   node --version
   ```
2. **IIS** with the **HttpPlatformHandler** module installed.
   Download: <https://www.iis.net/downloads/microsoft/httpplatformhandler>
   (or install it with the Web Platform Installer).
3. **SQL Server** reachable from the IIS server, with a database named
   `Flowboard` and SQL authentication enabled.
4. A TLS certificate for `flowboard.stackfolio.cloud` (for example a
   Let's Encrypt / win-acme certificate) bound to the IIS site.

## 2. Create the SQL Server login

Run this once on SQL Server (Windows authentication is fine for setup):

```sql
CREATE LOGIN flowboard_app WITH PASSWORD = 'use-a-strong-password';
GO

USE Flowboard;
GO
CREATE USER flowboard_app FOR LOGIN flowboard_app;
ALTER ROLE db_owner ADD MEMBER flowboard_app;
GO
```

`db_owner` lets Flowboard create its tables and seed the admin user on first
start. If you prefer a narrower account, grant `db_ddladmin`, `db_datareader`
and `db_datawriter` instead.

Make sure **SQL Server Authentication** is enabled, TCP/IP is enabled, and
port 1433 is reachable from the web server.

## 3. Extract the zip

Extract the contents of the zip to the IIS site root, for example:

```
C:\inetpub\flowboard\
├── web.config
├── server\
│   ├── src\
│   ├── node_modules\
│   ├── uploads\
│   └── .env
├── client\
│   └── dist\
├── logs\
└── README-DEPLOY.md
```

Do not extract it into a subfolder unless you point the IIS site at that
subfolder.

## 4. Configure the app

Open `server\.env` and confirm:

| Variable | Meaning |
| --- | --- |
| `SQL_SERVER` | SQL Server host, e.g. `localhost` or `sql.internal` |
| `SQL_PORT` | SQL Server port, normally `1433` |
| `SQL_DATABASE` | Database name, `Flowboard` |
| `SQL_USER` | SQL login, e.g. `flowboard_app` |
| `SQL_PASSWORD` | Password for that login |
| `JWT_SECRET` | Long random string used to sign login tokens |
| `ADMIN_USERNAME` | Seed admin username (default `admin`) |
| `ADMIN_PASSWORD` | Seed admin password, used **only** when the users table is empty |
| `TASK_RETENTION_MONTHS` | Delete tasks older than this many months (`0` disables) |
| `TASK_RETENTION_CHECK_MINUTES` | How often the retention job runs (default `60`) |
| `SQL_TRUST_CERT` | `true` for a local server with a self-signed certificate |

If a password contains `#`, wrap it in double quotes — dotenv treats an
unquoted `#` as the start of a comment. The pack script quotes values
automatically.

`server\.env` contains secrets. Restrict access to it:

```powershell
icacls "C:\inetpub\flowboard\server\.env" /inheritance:r `
  /grant "Administrators:F" `
  /grant "SYSTEM:F" `
  /grant "IIS AppPool\Flowboard:R"
```

The seed admin is created **once**, on the first successful startup. After
that, change the password in the app under **Settings → Admin password**, or
by setting `ADMIN_PASSWORD` before pointing the app at a fresh database.

## 5. Check the Node path

`web.config` starts Node with the path that was used when the zip was packed,
normally:

```xml
processPath="C:\Program Files\nodejs\node.exe"
```

If Node is installed somewhere else on the server, edit the `processPath`
attribute in `web.config` to point at the correct `node.exe`.

## 6. Create the IIS site and app pool

In IIS Manager:

1. Create an application pool named **Flowboard** with
   **.NET CLR Version = No Managed Code**.
2. Set **Start Mode = AlwaysRunning** and **Idle Time-out = 0** (recommended so
   the Node process and service worker stay warm).
3. Add a website named **Flowboard**:
   - Physical path: `C:\inetpub\flowboard`
   - Application pool: `Flowboard`
   - Binding: `https`, port `443`, host name `flowboard.stackfolio.cloud`,
     select the TLS certificate.
4. Grant the app pool identity write access to uploads and logs:

```powershell
icacls "C:\inetpub\flowboard\server\uploads" /grant "IIS AppPool\Flowboard:(OI)(CI)M"
icacls "C:\inetpub\flowboard\logs" /grant "IIS AppPool\Flowboard:(OI)(CI)M"
```

5. Browse to **https://flowboard.stackfolio.cloud**.

The first request starts Node, connects to SQL Server, creates the `users`,
`tasks` and `attachments` tables, and seeds the admin user plus five example
tasks. Log in with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` from
`server\.env`.

## 7. Verify and troubleshoot

- **API health:** <https://flowboard.stackfolio.cloud/api/health> returns
  `{"ok":true,"database":{...}}` when the API and database are reachable.
- **Node log:** `logs\node_*.log` contains startup output. If the SQL
  connection fails, the log shows the server, database, login and the exact
  reason, and the process exits.
- **Blank page / 500:** check that the app pool is **No Managed Code**, that
  `HttpPlatformHandler` is installed, and that `web.config` points at the
  correct `node.exe`.
- **Uploads fail with 413:** confirm `maxAllowedContentLength` in `web.config`
  is at least `31457280`.
- **PWA install:** installation and offline support need HTTPS. They work at
  `https://flowboard.stackfolio.cloud`; a plain HTTP LAN address does not
  register the service worker.
- **Microphone / voice notes:** `getUserMedia` also requires a secure context.
  Use the HTTPS site.

## 8. Updating the app

1. Pack a new zip with `scripts\pack-deploy.ps1`.
2. Stop the **Flowboard** site or app pool.
3. Replace `client\dist`, `server\src`, `server\package.json` and
   `server\node_modules`.
4. **Keep** `server\.env` and everything in `server\uploads`.
5. Start the site again. Startup is idempotent: existing tables and users are
   left untouched.

## Alternative: ARR reverse proxy

If HttpPlatformHandler cannot be installed, run Flowboard as a Windows service
(for example with NSSM or PM2) on `http://127.0.0.1:4000`, install **ARR** and
**URL Rewrite**, and proxy the IIS site to that port. Set `PORT=4000` in
`server\.env` in that case.
