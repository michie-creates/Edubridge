/**
 * Auth Routes — /api/auth
 * Register, Login, Refresh Token, Logout
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { audit } = require('../middleware/audit');
const router = express.Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────
const generateTokens = (userId, role) => {
  const accessToken = jwt.sign(
    { id: userId, role },
    process.env.JWT_SECRET,
    { expiresIn: '15m', issuer: 'edubridge-api', audience: 'edubridge-client' }
  );
  const refreshToken = jwt.sign(
    { id: userId },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d', issuer: 'edubridge-api' }
  );
  return { accessToken, refreshToken };
};

const sanitizeUser = (user) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  is_verified: user.is_verified,
});

// ─── REGISTER ─────────────────────────────────────────────────────────────────
router.post(
  '/register',
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
    body('password')
      .isLength({ min: 8 })
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/)
      .withMessage('Password must be 8+ chars with uppercase, lowercase, number, and special char'),
    body('first_name').trim().isLength({ min: 2, max: 100 }).escape(),
    body('last_name').trim().isLength({ min: 2, max: 100 }).escape(),
    body('country_of_origin').trim().isLength({ min: 2, max: 100 }).escape(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json({ errors: errors.array() });
      }

      const { email, password, first_name, last_name, country_of_origin } = req.body;
      const db = req.app.get('db');

      // Check existing user
      const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      // Hash password
      const password_hash = await bcrypt.hash(password, 12);

      // Create user + profile in transaction
      const client = await db.connect();
      try {
        await client.query('BEGIN');

        const userResult = await client.query(
          `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING *`,
          [email, password_hash]
        );
        const user = userResult.rows[0];

        await client.query(
          `INSERT INTO student_profiles (user_id, first_name, last_name, country_of_origin)
           VALUES ($1, $2, $3, $4)`,
          [user.id, first_name, last_name, country_of_origin]
        );

        await client.query('COMMIT');

        const { accessToken, refreshToken } = generateTokens(user.id, user.role);

        // Store refresh token
        await db.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [refreshToken, user.id]);

        // Audit log
        await audit(db, user.id, 'USER_REGISTER', 'user', user.id, req);

        res
          .cookie('refreshToken', refreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000,
          })
          .status(201)
          .json({
            message: 'Account created successfully!',
            accessToken,
            user: sanitizeUser(user),
          });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      next(err);
    }
  }
);

// ─── LOGIN ────────────────────────────────────────────────────────────────────
router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail(),
    body('password').notEmpty(),
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json({ errors: errors.array() });
      }

      const { email, password } = req.body;
      const db = req.app.get('db');

      const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
      const user = result.rows[0];

      // Constant time comparison to prevent timing attacks
      const passwordValid = user
        ? await bcrypt.compare(password, user.password_hash)
        : await bcrypt.compare(password, '$2a$12$placeholder.hash.to.prevent.timing');

      if (!user || !passwordValid) {
        await audit(db, null, 'LOGIN_FAILED', 'auth', null, req, { email });
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const { accessToken, refreshToken } = generateTokens(user.id, user.role);

      await db.query(
        'UPDATE users SET refresh_token = $1, last_login = NOW() WHERE id = $2',
        [refreshToken, user.id]
      );

      await audit(db, user.id, 'USER_LOGIN', 'auth', user.id, req);

      res
        .cookie('refreshToken', refreshToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'strict',
          maxAge: 7 * 24 * 60 * 60 * 1000,
        })
        .json({ accessToken, user: sanitizeUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

// ─── REFRESH TOKEN ────────────────────────────────────────────────────────────
router.post('/refresh', async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken;
    if (!token) return res.status(401).json({ error: 'No refresh token provided.' });

    const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    const db = req.app.get('db');

    const result = await db.query(
      'SELECT * FROM users WHERE id = $1 AND refresh_token = $2',
      [decoded.id, token]
    );

    if (!result.rows.length) {
      return res.status(403).json({ error: 'Invalid or expired refresh token.' });
    }

    const user = result.rows[0];
    const { accessToken, refreshToken: newRefreshToken } = generateTokens(user.id, user.role);

    await db.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [newRefreshToken, user.id]);

    res
      .cookie('refreshToken', newRefreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      })
      .json({ accessToken });
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(403).json({ error: 'Invalid or expired refresh token.' });
    }
    next(err);
  }
});

// ─── LOGOUT ───────────────────────────────────────────────────────────────────
router.post('/logout', async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken;
    if (token) {
      const db = req.app.get('db');
      await db.query('UPDATE users SET refresh_token = NULL WHERE refresh_token = $1', [token]);
    }
    res.clearCookie('refreshToken').json({ message: 'Logged out successfully.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
