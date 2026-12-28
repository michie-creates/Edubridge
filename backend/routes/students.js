/**
 * Student Routes — /api/students
 */
const express = require('express');
const { body, validationResult, param } = require('express-validator');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

// GET own profile
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const result = await db.query(
      `SELECT sp.*, u.email, u.role, u.is_verified, u.last_login
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       WHERE sp.user_id = $1`,
      [req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Profile not found.' });
    res.json({ profile: result.rows[0] });
  } catch (err) { next(err); }
});

// UPDATE profile
router.put('/me', authenticate, [
  body('current_gpa').optional().isFloat({ min: 0, max: 4.0 }),
  body('ielts_score').optional().isFloat({ min: 0, max: 9.0 }),
  body('toefl_score').optional().isInt({ min: 0, max: 120 }),
  body('field_of_study').optional().trim().isLength({ max: 150 }).escape(),
  body('degree_level').optional().isIn(['undergraduate', 'masters', 'phd', 'diploma']),
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const db = req.app.get('db');
    const allowed = [
      'first_name','last_name','date_of_birth','phone','current_gpa','gpa_scale',
      'degree_level','field_of_study','current_institution','graduation_year',
      'sat_score','act_score','gre_verbal','gre_quantitative','gmat_score',
      'ielts_score','toefl_score','duolingo_score','work_experience_years',
      'volunteer_hours','publications','awards','extracurriculars','languages',
      'personal_statement'
    ];

    const updates = [];
    const values = [];
    let idx = 1;

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates.push(`${key} = $${idx++}`);
        values.push(req.body[key]);
      }
    }

    if (!updates.length) return res.status(400).json({ error: 'No valid fields to update.' });

    values.push(req.user.id);
    const result = await db.query(
      `UPDATE student_profiles SET ${updates.join(', ')} WHERE user_id = $${idx} RETURNING *`,
      values
    );

    res.json({ profile: result.rows[0], message: 'Profile updated successfully.' });
  } catch (err) { next(err); }
});

// GET applications for student
router.get('/me/applications', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const result = await db.query(
      `SELECT a.*, u.name as university_name, u.country, u.world_ranking, u.logo_url
       FROM applications a
       JOIN universities u ON a.university_id = u.id
       JOIN student_profiles sp ON a.student_id = sp.id
       WHERE sp.user_id = $1
       ORDER BY a.created_at DESC`,
      [req.user.id]
    );
    res.json({ applications: result.rows });
  } catch (err) { next(err); }
});

module.exports = router;
