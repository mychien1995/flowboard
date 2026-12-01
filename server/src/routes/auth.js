import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { dbQuery } from '../db.js';
import { asyncHandler } from '../async.js';
import { signToken, requireAuth } from '../auth.js';

const router = Router();

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};

    if (!username || !password) {
      return res
        .status(400)
        .json({ error: 'Username and password are required.' });
    }

    const result = await dbQuery(
      'SELECT * FROM dbo.users WHERE username = @username',
      { username: String(username).trim() }
    );
    const user = result.recordset[0];

    if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    res.json({
      token: signToken(user),
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
      },
    });
  })
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ---------------------------------------------------------------------------
// Change the signed-in user's password (Settings → Admin password)
// ---------------------------------------------------------------------------
router.put(
  '/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ error: 'Current and new password are required.' });
    }

    if (String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ error: 'The new password must be at least 6 characters.' });
    }

    const result = await dbQuery('SELECT * FROM dbo.users WHERE id = @id', {
      id: req.user.id,
    });
    const user = result.recordset[0];

    if (
      !user ||
      !bcrypt.compareSync(String(currentPassword), user.password_hash)
    ) {
      return res
        .status(401)
        .json({ error: 'Your current password is incorrect.' });
    }

    const passwordHash = bcrypt.hashSync(String(newPassword), 10);
    await dbQuery(
      'UPDATE dbo.users SET password_hash = @passwordHash WHERE id = @id',
      { passwordHash, id: user.id }
    );

    res.json({ ok: true });
  })
);

export default router;
