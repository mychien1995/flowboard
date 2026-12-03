import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import sql from 'mssql';
import { dbQuery, getPool } from '../db.js';
import { asyncHandler } from '../async.js';
import { UPLOADS_DIR, TASK_STATUSES, TASK_COLUMN_LIMIT, TASK_PAGE_SIZE } from '../config.js';
import { sanitizeHtml } from '../sanitize.js';

const router = Router();

const ATTACHMENT_COLUMNS = 'id, filename, original_name, mimetype, size';

function withUrl(attachment) {
  return { ...attachment, url: `/uploads/${attachment.filename}` };
}

async function getAttachments(taskId) {
  const result = await dbQuery(
    `SELECT ${ATTACHMENT_COLUMNS} FROM dbo.attachments
     WHERE task_id = @taskId ORDER BY id ASC`,
    { taskId }
  );
  return result.recordset.map(withUrl);
}

async function getTask(id) {
  const result = await dbQuery('SELECT * FROM dbo.tasks WHERE id = @id', {
    id,
  });
  const task = result.recordset[0];
  if (!task) return null;
  return { ...task, attachments: await getAttachments(task.id) };
}

async function firstPosition(status) {
  const result = await dbQuery(
    'SELECT ISNULL(MIN(position), 0) AS minPosition FROM dbo.tasks WHERE status = @status',
    { status }
  );
  return Number(result.recordset[0]?.minPosition ?? 0) - 1000;
}

function normalizeIds(ids) {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
}

async function attachToTask(taskId, ids) {
  for (const attachmentId of normalizeIds(ids)) {
    await dbQuery(
      `UPDATE dbo.attachments SET task_id = @taskId
       WHERE id = @attachmentId AND (task_id IS NULL OR task_id = @taskId)`,
      { taskId, attachmentId }
    );
  }
}

async function removeAttachment(attachment) {
  try {
    fs.unlinkSync(path.join(UPLOADS_DIR, attachment.filename));
  } catch {
    /* file already gone */
  }
  await dbQuery('DELETE FROM dbo.attachments WHERE id = @id', {
    id: attachment.id,
  });
}

// ---------------------------------------------------------------------------
// GET /api/tasks[?status=todo&offset=0&limit=10]
//
// Without ?status the full list is returned (used by older clients/tests).
// With ?status the request is paginated; the board loads 10 cards per batch
// and the server never returns more than 50 cards per column.
// ---------------------------------------------------------------------------
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { status } = req.query;

    if (status === undefined) {
      const [tasksResult, attachmentsResult] = await Promise.all([
        dbQuery('SELECT * FROM dbo.tasks ORDER BY position ASC, id ASC'),
        dbQuery(
          `SELECT ${ATTACHMENT_COLUMNS}, task_id FROM dbo.attachments
           WHERE task_id IS NOT NULL ORDER BY id ASC`
        ),
      ]);

      const byTask = new Map();
      for (const attachment of attachmentsResult.recordset) {
        const list = byTask.get(attachment.task_id) || [];
        list.push(withUrl(attachment));
        byTask.set(attachment.task_id, list);
      }

      return res.json(
        tasksResult.recordset.map((task) => ({
          ...task,
          attachments: byTask.get(task.id) || [],
        }))
      );
    }

    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const parsedOffset = Number.parseInt(req.query.offset, 10);
    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
    const requestedLimit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? parsedLimit
        : TASK_PAGE_SIZE;
    const limit = Math.min(requestedLimit, TASK_COLUMN_LIMIT);

    const totalResult = await dbQuery(
      'SELECT COUNT(*) AS total FROM dbo.tasks WHERE status = @status',
      { status }
    );
    const total = Number(totalResult.recordset[0]?.total ?? 0);

    if (offset >= TASK_COLUMN_LIMIT || offset >= total) {
      return res.json({
        tasks: [],
        total,
        offset,
        limit: 0,
        hasMore: false,
        capped: total > TASK_COLUMN_LIMIT,
      });
    }

    const take = Math.min(limit, TASK_COLUMN_LIMIT - offset, total - offset);
    const tasksResult = await dbQuery(
      `SELECT * FROM dbo.tasks
       WHERE status = @status
       ORDER BY position ASC, id ASC
       OFFSET @offset ROWS FETCH NEXT @take ROWS ONLY`,
      { status, offset, take },
      { offset: sql.Int, take: sql.Int }
    );

    const tasks = tasksResult.recordset;
    if (tasks.length > 0) {
      const ids = tasks.map((task) => Number(task.id)).join(',');
      const attachmentsResult = await dbQuery(
        `SELECT ${ATTACHMENT_COLUMNS}, task_id FROM dbo.attachments
         WHERE task_id IN (${ids}) ORDER BY id ASC`
      );

      const byTask = new Map();
      for (const attachment of attachmentsResult.recordset) {
        const list = byTask.get(attachment.task_id) || [];
        list.push(withUrl(attachment));
        byTask.set(attachment.task_id, list);
      }
      for (const task of tasks) {
        task.attachments = byTask.get(task.id) || [];
      }
    }

    res.json({
      tasks,
      total,
      offset,
      limit: take,
      hasMore: offset + tasks.length < Math.min(total, TASK_COLUMN_LIMIT),
      capped: total > TASK_COLUMN_LIMIT,
    });
  })
);

// ---------------------------------------------------------------------------
// PUT /api/tasks/reorder  { status, ids: [...] }
// ---------------------------------------------------------------------------
router.put(
  '/reorder',
  asyncHandler(async (req, res) => {
    const { status, ids } = req.body || {};

    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    if (!Array.isArray(ids)) {
      return res.status(400).json({ error: 'ids must be an array.' });
    }

    const idsToOrder = normalizeIds(ids);

    const pool = await getPool();
    const transaction = new sql.Transaction(pool);

    await transaction.begin();
    try {
      // The board only holds a window of each column (up to 50 cards). Merge
      // the submitted order with the cards that are not loaded yet so hidden
      // tasks keep their relative order behind the visible window.
      const existing = await new sql.Request(transaction)
        .input('status', sql.NVarChar(32), status)
        .query(
          `SELECT id FROM dbo.tasks WITH (UPDLOCK, HOLDLOCK)
           WHERE status = @status ORDER BY position ASC, id ASC`
        );

      const submitted = new Set(idsToOrder);
      const remaining = existing.recordset
        .map((row) => row.id)
        .filter((id) => !submitted.has(id));
      const ordered = [...idsToOrder, ...remaining];

      for (let index = 0; index < ordered.length; index += 1) {
        await new sql.Request(transaction)
          .input('status', sql.NVarChar(32), status)
          .input('position', sql.Float, (index + 1) * 1000)
          .input('id', sql.Int, Number(ordered[index]))
          .query(
            `UPDATE dbo.tasks
             SET status = @status, position = @position, updated_at = SYSUTCDATETIME()
             WHERE id = @id`
          );
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// POST /api/tasks
// ---------------------------------------------------------------------------
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const {
      title,
      description = '',
      status = 'todo',
      attachmentIds = [],
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'A task title is required.' });
    }
    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const position = await firstPosition(status);
    const result = await dbQuery(
      `INSERT INTO dbo.tasks (title, description, status, position)
       OUTPUT INSERTED.id
       VALUES (@title, @description, @status, @position)`,
      {
        title: String(title).trim(),
        description: sanitizeHtml(description),
        status,
        position,
      },
      { description: sql.NVarChar(sql.MAX) }
    );

    const taskId = result.recordset[0].id;
    await attachToTask(taskId, attachmentIds);

    res.status(201).json(await getTask(taskId));
  })
);

// ---------------------------------------------------------------------------
// PUT /api/tasks/:id
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existingResult = await dbQuery(
      'SELECT * FROM dbo.tasks WHERE id = @id',
      { id }
    );
    const existing = existingResult.recordset[0];
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const body = req.body || {};
    const updates = [];
    const params = { id };
    const types = {};

    if ('title' in body) {
      if (!body.title || !String(body.title).trim()) {
        return res.status(400).json({ error: 'A task title is required.' });
      }
      updates.push('title = @title');
      params.title = String(body.title).trim();
    }

    if ('description' in body) {
      updates.push('description = @description');
      params.description = sanitizeHtml(body.description);
      types.description = sql.NVarChar(sql.MAX);
    }

    if ('status' in body) {
      if (!TASK_STATUSES.includes(body.status)) {
        return res.status(400).json({ error: 'Invalid status.' });
      }
      if (body.status !== existing.status) {
        updates.push('status = @status', 'position = @position');
        params.status = body.status;
        params.position = await firstPosition(body.status);
      }
    }

    if (updates.length > 0) {
      updates.push('updated_at = SYSUTCDATETIME()');
      await dbQuery(
        `UPDATE dbo.tasks SET ${updates.join(', ')} WHERE id = @id`,
        params,
        types
      );
    }

    if (Array.isArray(body.attachmentIds)) {
      const keep = new Set(normalizeIds(body.attachmentIds));
      const currentResult = await dbQuery(
        'SELECT id, filename FROM dbo.attachments WHERE task_id = @id',
        { id }
      );

      for (const attachment of currentResult.recordset) {
        if (!keep.has(attachment.id)) await removeAttachment(attachment);
      }
      await attachToTask(id, [...keep]);
    }

    res.json(await getTask(id));
  })
);

// ---------------------------------------------------------------------------
// DELETE /api/tasks?status=done
//
// Empties a whole column ("Delete all" on the Done header). Attachment files
// are unlinked first; the attachment rows go with the ON DELETE CASCADE.
// ---------------------------------------------------------------------------
router.delete(
  '/',
  asyncHandler(async (req, res) => {
    const { status } = req.query;

    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const filesResult = await dbQuery(
      `SELECT a.filename
       FROM dbo.attachments a
       INNER JOIN dbo.tasks t ON t.id = a.task_id
       WHERE t.status = @status`,
      { status }
    );

    const deletedResult = await dbQuery(
      'DELETE FROM dbo.tasks WHERE status = @status',
      { status }
    );

    const deleted = Number(deletedResult.rowsAffected?.[0] ?? 0);
    for (const { filename } of filesResult.recordset) {
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, filename));
      } catch {
        /* file already gone */
      }
    }

    res.json({ ok: true, deleted });
  })
);

// ---------------------------------------------------------------------------
// DELETE /api/tasks/:id
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existingResult = await dbQuery(
      'SELECT id FROM dbo.tasks WHERE id = @id',
      { id }
    );
    if (existingResult.recordset.length === 0) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const attachmentsResult = await dbQuery(
      'SELECT id, filename FROM dbo.attachments WHERE task_id = @id',
      { id }
    );

    for (const attachment of attachmentsResult.recordset) {
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, attachment.filename));
      } catch {
        /* file already gone */
      }
    }

    // attachments are removed by the ON DELETE CASCADE foreign key
    await dbQuery('DELETE FROM dbo.tasks WHERE id = @id', { id });
    res.json({ ok: true });
  })
);

export default router;
