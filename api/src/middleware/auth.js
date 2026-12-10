const jwt = require('jsonwebtoken');
const { loadUserAccess } = require('../utils/user-access');

async function requireAuth(req, res, next) {
  if (req.authenticated) return next();
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: { code: 'NO_TOKEN', message: 'Login required' } });
  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: { code: 'BAD_TOKEN', message: 'Session expired, login again' } });
  }
  try {
    const user = await loadUserAccess(claims.id);
    if (!user) return res.status(401).json({ error: { code: 'BAD_TOKEN', message: 'Account is inactive or no longer exists' } });
    req.user = user;
    req.authenticated = true;
    next();
  } catch (err) { next(err); }
}

function requireApplication(appId) {
  return (req, res, next) => {
    const access = req.user?.apps.find((app) => app.id === appId);
    if (!access) return res.status(403).json({ error: { code: 'APP_ACCESS', message: 'You do not have access to this application' } });
    req.user.role = access.role;
    next();
  };
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin only' } });
  }
  next();
}

module.exports = { requireAuth, requireAdmin, requireApplication };
