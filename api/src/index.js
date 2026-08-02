require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/v1/health', (req, res) => res.json({ ok: true, app: 'BRO API' }));

app.use('/api/v1', require('./routes/auth'));
app.use('/api/v1', require('./routes/masters'));
app.use('/api/v1', require('./routes/sales'));
app.use('/api/v1',require('./routes/expenses'));
app.use('/api/v1',require('./routes/dashboard'));
app.use('/api/v1', require('./routes/export'));
app.use('/api/v1', require('./routes/money'));
// Next: routes/sales.js, routes/expenses.js, routes/funds.js, routes/dashboard.js

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: { code: 'SERVER', message: 'Something went wrong' } });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`BRO API running on http://localhost:${port}`));
