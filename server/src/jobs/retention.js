import fs from 'node:fs';
import path from 'node:path';
import { dbQuery } from '../db.js';
import {
  TASK_RETENTION_CHECK_MINUTES,
  TASK_RETENTION_MONTHS,
  UPLOADS_DIR,
} from '../config.js';

const CUTOFF_SQL = 'DATEADD(month, -@months, SYSUTCDATETIME())';

/**
 * Delete tasks created more than TASK_RETENTION_MONTHS ago, together with
 * their attachment rows (ON DELETE CASCADE) and physical files.
 */
export async function purgeOldTasks() {
  if (!TASK_RETENTION_MONTHS || TASK_RETENTION_MONTHS <= 0) return 0;

  const filesResult = await dbQuery(
    `SELECT a.filename
     FROM dbo.attachments a
     INNER JOIN dbo.tasks t ON t.id = a.task_id
     WHERE t.created_at < ${CUTOFF_SQL}`,
    { months: TASK_RETENTION_MONTHS }
  );

  const deletedResult = await dbQuery(
    `DELETE FROM dbo.tasks WHERE created_at < ${CUTOFF_SQL}`,
    { months: TASK_RETENTION_MONTHS }
  );

  const removed = Number(deletedResult.rowsAffected?.[0] ?? 0);
  if (removed === 0) return 0;

  for (const { filename } of filesResult.recordset) {
    try {
      fs.unlinkSync(path.join(UPLOADS_DIR, filename));
    } catch {
      /* file already gone */
    }
  }

  console.log(
    `[retention] Deleted ${removed} task(s) older than ${TASK_RETENTION_MONTHS} month(s)`
  );
  return removed;
}

/** Run the cleanup once at startup and then on a fixed interval. */
export function startRetentionJob() {
  if (!TASK_RETENTION_MONTHS || TASK_RETENTION_MONTHS <= 0) {
    console.log('[retention] Old-task cleanup is disabled (TASK_RETENTION_MONTHS=0).');
    return null;
  }

  const run = () => {
    purgeOldTasks().catch((error) => {
      console.error('[retention] Cleanup failed:', error.message);
    });
  };

  run();
  const timer = setInterval(run, TASK_RETENTION_CHECK_MINUTES * 60_000);
  // Do not keep the process alive just for the timer.
  timer.unref?.();
  console.log(
    `[retention] Deleting tasks older than ${TASK_RETENTION_MONTHS} month(s); checking every ${TASK_RETENTION_CHECK_MINUTES} minute(s).`
  );
  return timer;
}
