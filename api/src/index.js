require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { requireAuth, requireApplication } = require('./middleware/auth');

const app = express();

/**
 * In production the app is served from a different origin (Vercel) to the API
 * (Railway), so only the known front-end origins are allowed. CORS_ORIGIN takes
 * a comma-separated list. Local development ports are always permitted.
 */
const allowed = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  ...(process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
];

app.use(cors({
  origin(origin, cb) {
    // Requests with no origin (curl, health checks, mobile webviews) are fine.
    if (!origin || allowed.includes(origin)) return cb(null, true);
    cb(new Error('Origin not allowed'));
  },
  credentials: true,
}));

app.use(express.json({ limit: '1mb' }));

// Railway polls this to decide whether the deployment is healthy.
app.get('/api/v1/health', (req, res) =>
  res.json({ ok: true, app: 'BRO API', env: process.env.NODE_ENV || 'development' }));

app.use('/api/v1', require('./routes/auth'));
app.use('/api/v1/tms', requireAuth, requireApplication('tms'), require('./routes/temple'));
// All existing BRO routes share an application guard in addition to their role checks.
app.use('/api/v1', requireAuth, requireApplication('bro'));
app.use('/api/v1', require('./routes/masters'));
app.use('/api/v1', require('./routes/sales'));
app.use('/api/v1', require('./routes/expenses'));
app.use('/api/v1', require('./routes/dashboard'));
app.use('/api/v1', require('./routes/export'));
app.use('/api/v1', require('./routes/money'));

app.use((req, res) =>
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint' } }));

app.use((err, req, res, next) => {
  console.error(err);
  const isCors = err.message === 'Origin not allowed';
  res.status(isCors ? 403 : 500).json({
    error: {
      code: isCors ? 'CORS' : 'SERVER',
      message: isCors ? 'This site is not allowed to call the API' : 'Something went wrong',
    },
  });
});

// Railway supplies PORT; binding 0.0.0.0 is required for it to route traffic.
const port = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(port, '0.0.0.0', () => console.log(`BRO API listening on ${port}`));
}
module.exports = app;
