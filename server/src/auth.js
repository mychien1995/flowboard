import jwt from 'jsonwebtoken';
import { JWT_SECRET } from './config.js';
import { dbQuery } from './db.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: '7d',
  });
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const result = await dbQuery(
      'SELECT id, username, display_name FROM dbo.users WHERE id = @id',
      { id: payload.sub }
    );
    const user = result.recordset[0];

    if (!user) {
      return res.status(401).json({ error: 'Account no longer exists' });
    }

    req.user = {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}
