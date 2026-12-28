/**
 * Applications Routes — /api/applications
 */
const express = require('express');
const { body, validationResult } = require('express-validator');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

// Add university to application list
router.post('/', authenticate, [
  body('university_id').isUUID(),
  body('program').trim().isLength({ min: 2, max: 200 }).escape(),
  body('deadline').optional().isDate(),
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const db = req.app.get('db');
    const profileResult = await db.query(
      'SELECT id FROM student_profiles WHERE user_id = $1', [req.user.id]
    );
    const profile = profileResult.rows[0];
    if (!profile) return res.status(404).json({ error: 'Complete your profile first.' });

    const result = await db.query(
      `INSERT INTO applications (student_id, university_id, program, deadline)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (student_id, university_id, program) DO NOTHING
       RETURNING *`,
      [profile.id, req.body.university_id, req.body.program, req.body.deadline || null]
    );

    if (!result.rows.length) {
      return res.status(409).json({ error: 'You already added this program.' });
    }

    res.status(201).json({ application: result.rows[0] });
  } catch (err) { next(err); }
});

// Update application status
router.patch('/:id', authenticate, [
  body('status').isIn(['draft','submitted','under_review','accepted','rejected','waitlisted','deferred']),
], async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const result = await db.query(
      `UPDATE applications a SET status = $1, notes = COALESCE($2, a.notes)
       FROM student_profiles sp
       WHERE a.id = $3 AND a.student_id = sp.id AND sp.user_id = $4
       RETURNING a.*`,
      [req.body.status, req.body.notes || null, req.params.id, req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Application not found.' });
    res.json({ application: result.rows[0] });
  } catch (err) { next(err); }
});

// Delete application
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');
    await db.query(
      `DELETE FROM applications a
       USING student_profiles sp
       WHERE a.id = $1 AND a.student_id = sp.id AND sp.user_id = $2`,
      [req.params.id, req.user.id]
    );
    res.json({ message: 'Application removed.' });
  } catch (err) { next(err); }
});

module.exports = router;
