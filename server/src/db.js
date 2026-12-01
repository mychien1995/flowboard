import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import sql from 'mssql';
import {
  ADMIN_DISPLAY_NAME,
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  SQL_CONFIG,
  UPLOADS_DIR,
} from './config.js';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

let poolPromise = null;

/** Lazily open (and reuse) the SQL Server connection pool. */
export function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(SQL_CONFIG)
      .connect()
      .catch((error) => {
        poolPromise = null;
        throw error;
      });
  }
  return poolPromise;
}

/**
 * Run a parameterised query. `inputs` maps parameter names (without the @)
 * to values, e.g. dbQuery('SELECT * FROM dbo.tasks WHERE id = @id', { id: 1 }).
 */
export async function dbQuery(text, inputs = {}, types = {}) {
  const pool = await getPool();
  const request = pool.request();
  for (const [name, value] of Object.entries(inputs)) {
    if (types[name]) request.input(name, types[name], value);
    else request.input(name, value);
  }
  return request.query(text);
}

// ---------------------------------------------------------------------------
// Schema bootstrap
// ---------------------------------------------------------------------------

const SCHEMA_SQL = `
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.users (
    id            INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_users PRIMARY KEY,
    username      NVARCHAR(64) NOT NULL CONSTRAINT UQ_users_username UNIQUE,
    password_hash NVARCHAR(255) NOT NULL,
    display_name  NVARCHAR(120) NULL,
    created_at    DATETIME2(3) NOT NULL CONSTRAINT DF_users_created_at DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID(N'dbo.tasks', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.tasks (
    id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_tasks PRIMARY KEY,
    title       NVARCHAR(200) NOT NULL,
    description NVARCHAR(MAX) NOT NULL CONSTRAINT DF_tasks_description DEFAULT N'',
    status      NVARCHAR(32) NOT NULL CONSTRAINT DF_tasks_status DEFAULT N'todo',
    position    FLOAT NOT NULL CONSTRAINT DF_tasks_position DEFAULT 0,
    created_at  DATETIME2(3) NOT NULL CONSTRAINT DF_tasks_created_at DEFAULT SYSUTCDATETIME(),
    updated_at  DATETIME2(3) NOT NULL CONSTRAINT DF_tasks_updated_at DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID(N'dbo.attachments', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.attachments (
    id            INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_attachments PRIMARY KEY,
    task_id       INT NULL,
    filename      NVARCHAR(255) NOT NULL,
    original_name NVARCHAR(255) NULL,
    mimetype      NVARCHAR(120) NULL,
    size          BIGINT NULL,
    created_at    DATETIME2(3) NOT NULL CONSTRAINT DF_attachments_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_attachments_tasks FOREIGN KEY (task_id)
      REFERENCES dbo.tasks(id) ON DELETE CASCADE
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_tasks_status_position' AND object_id = OBJECT_ID(N'dbo.tasks')
)
  CREATE INDEX IX_tasks_status_position ON dbo.tasks (status, position);

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_attachments_task_id' AND object_id = OBJECT_ID(N'dbo.attachments')
)
  CREATE INDEX IX_attachments_task_id ON dbo.attachments (task_id);
`;

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------

async function seedAdmin() {
  const existing = await dbQuery(
    'SELECT id FROM dbo.users WHERE username = @username',
    { username: ADMIN_USERNAME }
  );
  if (existing.recordset.length > 0) return;

  const passwordHash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
  await dbQuery(
    `INSERT INTO dbo.users (username, password_hash, display_name)
     VALUES (@username, @passwordHash, @displayName)`,
    {
      username: ADMIN_USERNAME,
      passwordHash,
      displayName: ADMIN_DISPLAY_NAME,
    }
  );
  console.log(
    `[db] Seeded admin user "${ADMIN_USERNAME}" (password from ADMIN_PASSWORD or the built-in default).`
  );
}

const SEED_TASKS = [
  {
    title: 'Welcome to Flowboard 👋',
    status: 'todo',
    description:
      '<p>This is your new kanban board. Drag cards between columns, or click a card to edit it.</p>' +
      '<ul><li>Create a task with the <strong>New task</strong> button</li>' +
      '<li>Write a <em>rich text</em> description</li>' +
      '<li>Attach screenshots, images or voice recordings to any task</li></ul>',
  },
  {
    title: 'Plan the next sprint',
    status: 'todo',
    description:
      '<p>Draft goals for sprint 12 and pick the top three priorities for the team.</p>',
  },
  {
    title: 'Design the board layout',
    status: 'in-progress',
    description:
      '<p>Polish the <strong>blue &amp; white</strong> theme and double-check the responsive layout.</p>',
  },
  {
    title: 'Write API documentation',
    status: 'in-progress',
    description:
      '<p>Document the auth, tasks, and upload endpoints. Include example requests.</p>',
  },
  {
    title: 'Set up the project',
    status: 'done',
    description:
      '<p>Node.js + Express, React and SQL Server are wired up. Login works with the seeded admin account.</p>',
  },
];

async function seedTasks() {
  const countResult = await dbQuery(
    'SELECT COUNT(*) AS taskCount FROM dbo.tasks'
  );
  if (Number(countResult.recordset[0]?.taskCount) > 0) return;

  const positions = { todo: 0, 'in-progress': 0, done: 0 };
  for (const task of SEED_TASKS) {
    positions[task.status] += 1000;
    await dbQuery(
      `INSERT INTO dbo.tasks (title, description, status, position)
       VALUES (@title, @description, @status, @position)`,
      {
        title: task.title,
        description: task.description,
        status: task.status,
        position: positions[task.status],
      }
    );
  }
  console.log('[db] Seeded example tasks');
}

/** Create the schema (if needed) and seed the admin user + demo tasks. */
export async function initDb() {
  const pool = await getPool();
  await pool.request().batch(SCHEMA_SQL);
  await seedAdmin();
  await seedTasks();
}

// ---------------------------------------------------------------------------
// Housekeeping: remove upload files that were never attached to a task
// ---------------------------------------------------------------------------

export async function cleanupOrphanAttachments() {
  const result = await dbQuery(
    `SELECT id, filename FROM dbo.attachments
     WHERE task_id IS NULL AND created_at < DATEADD(day, -1, SYSUTCDATETIME())`
  );

  if (result.recordset.length === 0) return;

  for (const orphan of result.recordset) {
    try {
      fs.unlinkSync(path.join(UPLOADS_DIR, orphan.filename));
    } catch {
      /* file already gone */
    }
    await dbQuery('DELETE FROM dbo.attachments WHERE id = @id', {
      id: orphan.id,
    });
  }
  console.log(`[db] Removed ${result.recordset.length} orphaned upload(s)`);
}
