import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load server/.env regardless of the current working directory (IIS may
// launch the app from the site root rather than from server/).
export const SERVER_ROOT = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

export const UPLOADS_DIR = path.join(SERVER_ROOT, 'uploads');
export const CLIENT_DIST = path.resolve(SERVER_ROOT, '..', 'client', 'dist');

export const PORT = Number(process.env.PORT) || 4000;
export const JWT_SECRET =
  process.env.JWT_SECRET || 'flowboard-local-dev-secret-change-me';

export const TASK_STATUSES = ['todo', 'in-progress', 'done'];

// Board columns load lazily: 10 cards per request, never more than 50 per column.
export const TASK_PAGE_SIZE = 10;
export const TASK_COLUMN_LIMIT = 50;

// Background retention: tasks older than this many months are deleted.
// Set TASK_RETENTION_MONTHS=0 (or a negative number) to disable the job.
export const TASK_RETENTION_MONTHS = Number.isFinite(
  Number(process.env.TASK_RETENTION_MONTHS)
)
  ? Number(process.env.TASK_RETENTION_MONTHS)
  : 3;
export const TASK_RETENTION_CHECK_MINUTES =
  Math.max(1, Number(process.env.TASK_RETENTION_CHECK_MINUTES) || 60);

// ---------------------------------------------------------------------------
// SQL Server (local instance, database "Flowboard")
// ---------------------------------------------------------------------------

export const SQL_CONFIG = {
  server: process.env.SQL_SERVER || 'localhost',
  port: Number(process.env.SQL_PORT) || 1433,
  database: process.env.SQL_DATABASE || 'Flowboard',
  user: process.env.SQL_USER || 'flowboard_app',
  password: process.env.SQL_PASSWORD || '',
  options: {
    encrypt: process.env.SQL_ENCRYPT === 'true',
    trustServerCertificate: process.env.SQL_TRUST_CERT !== 'false',
    enableArithAbort: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30_000,
  },
  connectionTimeout: 15_000,
  requestTimeout: 30_000,
};

// ---------------------------------------------------------------------------
// Seed admin account. Used only when the users table is empty.
// Set ADMIN_PASSWORD in server/.env before the first run to pick the password.
// ---------------------------------------------------------------------------

export const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '123456';
export const ADMIN_DISPLAY_NAME = process.env.ADMIN_DISPLAY_NAME || 'Admin';

// Uploads: images and audio recordings share one folder and one size limit.
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
