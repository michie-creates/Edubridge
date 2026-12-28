/**
 * Universities Routes — /api/universities
 */
const express = require('express');
const { query } = require('express-validator');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const {
      country, field, min_ranking, max_tuition, africa_friendly,
      degree_level, page = 1, limit = 20, search
    } = req.query;

    const conditions = ['1=1'];
    const values = [];
    let idx = 1;

    if (search) {
      conditions.push(`(name ILIKE $${idx} OR city ILIKE $${idx})`);
      values.push(`%${search}%`);
      idx++;
    }
    if (country) { conditions.push(`country = $${idx++}`); values.push(country); }
    if (max_tuition) { conditions.push(`tuition_usd_per_year <= $${idx++}`); values.push(+max_tuition); }
    if (africa_friendly) { conditions.push(`africa_friendly_score >= $${idx++}`); values.push(+africa_friendly); }

    const offset = (page - 1) * Math.min(+limit, 50);

    const result = await db.query(
      `SELECT id, name, country, city, world_ranking, qs_ranking, acceptance_rate,
              min_gpa, min_ielts, tuition_usd_per_year, scholarships_available,
              africa_friendly_score, african_student_percentage, logo_url, programs, description
       FROM universities
       WHERE ${conditions.join(' AND ')}
       ORDER BY africa_friendly_score DESC NULLS LAST, world_ranking ASC NULLS LAST
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...values, Math.min(+limit, 50), offset]
    );

    const countResult = await db.query(
      `SELECT COUNT(*) FROM universities WHERE ${conditions.join(' AND ')}`,
      values
    );

    res.json({
      universities: result.rows,
      total: +countResult.rows[0].count,
      page: +page,
      pages: Math.ceil(+countResult.rows[0].count / limit),
    });
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const result = await db.query('SELECT * FROM universities WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'University not found.' });
    res.json({ university: result.rows[0] });
  } catch (err) { next(err); }
});

module.exports = router;
