const router = require('express').Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { loadUserAccess } = require('../utils/user-access');

const loginSchema = z.object({
  phone: z.string().min(10).max(15),
  pin: z.string().min(4).max(6),
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION', message: 'Phone and PIN required' } });
    }
    const { phone, pin } = parsed.data;
    const [rows] = await db.query(
      'SELECT id, name, phone, pin_hash, role FROM users WHERE phone = ? AND is_active = 1',
      [phone]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(pin, user.pin_hash))) {
      return res.status(401).json({ error: { code: 'BAD_LOGIN', message: 'Phone or PIN incorrect' } });
    }
    const profile = await loadUserAccess(user.id);
    if (!profile || !profile.apps.length) {
      return res.status(403).json({ error: { code: 'APP_ACCESS', message: 'No application access assigned. Contact your administrator.' } });
    }
    const token = jwt.sign(
      { id: user.id, name: user.name, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES || '8h' }
    );
    res.json({ token, user: profile });
  } catch (err) { next(err); }
});

router.get('/users/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
