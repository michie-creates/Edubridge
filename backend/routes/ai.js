/**
 * AI Routes — /api/ai
 * Admission success calculator, profile review, university matching
 */

const express = require('express');
const OpenAI = require('openai');
const { authenticate } = require('../middleware/auth');
const { body, validationResult } = require('express-validator');
const router = express.Router();

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ─── AI Admission Calculator ──────────────────────────────────────────────────
router.post('/calculate-admission', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');

    // Get student profile
    const profileResult = await db.query(
      'SELECT * FROM student_profiles WHERE user_id = $1',
      [req.user.id]
    );
    const profile = profileResult.rows[0];
    if (!profile) return res.status(404).json({ error: 'Student profile not found.' });

    const { university_id } = req.body;

    // Get university details
    let university = null;
    if (university_id) {
      const uniResult = await db.query('SELECT * FROM universities WHERE id = $1', [university_id]);
      university = uniResult.rows[0];
    }

    // Build AI prompt
    const systemPrompt = `You are an expert international university admissions consultant with 20+ years 
experience helping African students gain admission to universities worldwide. You have deep knowledge 
of admission requirements, success patterns, and challenges specific to African applicants.

Analyze the student profile and provide:
1. An admission success rate (0-100%)
2. Profile strengths
3. Profile weaknesses  
4. Specific improvement recommendations
5. Alternative university suggestions if success rate < 50%
6. Visa and documentation tips for African students

Be honest, specific, data-driven, and encouraging. Format your response as JSON.`;

    const userMessage = `
Student Profile:
- Name: ${profile.first_name} ${profile.last_name}
- Country: ${profile.country_of_origin}
- Degree Level: ${profile.degree_level || 'Not specified'}
- Field of Study: ${profile.field_of_study || 'Not specified'}
- Current GPA: ${profile.current_gpa || 'Not provided'} / ${profile.gpa_scale || 4.0}
- IELTS: ${profile.ielts_score || 'Not taken'}, TOEFL: ${profile.toefl_score || 'Not taken'}
- SAT: ${profile.sat_score || 'N/A'}, GRE Verbal: ${profile.gre_verbal || 'N/A'}, GRE Quant: ${profile.gre_quantitative || 'N/A'}
- Work Experience: ${profile.work_experience_years || 0} years
- Publications: ${profile.publications || 0}
- Extracurriculars: ${(profile.extracurriculars || []).join(', ') || 'None listed'}
- Languages: ${(profile.languages || []).join(', ') || 'Not specified'}

${university ? `Target University:
- Name: ${university.name}
- Country: ${university.country}
- World Ranking: #${university.world_ranking || 'Unranked'}
- Acceptance Rate: ${university.acceptance_rate || 'Unknown'}%
- Min GPA Required: ${university.min_gpa || 'Not specified'}
- Min IELTS: ${university.min_ielts || 'Not specified'}
- Tuition: $${university.tuition_usd_per_year || 'Unknown'}/year
- African-Friendly Score: ${university.africa_friendly_score || 'Unknown'}/10` : 'No specific university targeted'}

Please provide admission analysis in this exact JSON format:
{
  "success_rate": <number 0-100>,
  "confidence": "<low|medium|high>",
  "strengths": ["<strength1>", "<strength2>", ...],
  "weaknesses": ["<weakness1>", ...],
  "recommendations": ["<action1>", "<action2>", ...],
  "timeline": "<suggested application timeline>",
  "visa_tips": ["<tip1>", "<tip2>", ...],
  "scholarship_opportunities": ["<opportunity1>", ...],
  "alternative_universities": [{"name": "<uni>", "country": "<country>", "why": "<reason>"}],
  "overall_assessment": "<2-3 sentence honest assessment>"
}`;

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      temperature: 0.3,
      max_tokens: 1500,
      response_format: { type: 'json_object' },
    });

    const aiResult = JSON.parse(completion.choices[0].message.content);

    // Log AI analysis
    await db.query(
      `INSERT INTO ai_analyses (student_id, university_id, analysis_type, input_data, ai_response, tokens_used, model_used)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        profile.id,
        university_id || null,
        'admission_score',
        { profile_id: profile.id, university_id },
        aiResult,
        completion.usage.total_tokens,
        'gpt-4o-mini',
      ]
    );

    // Update application success rate if university provided
    if (university_id) {
      await db.query(
        `UPDATE applications SET ai_success_rate = $1 
         WHERE student_id = $2 AND university_id = $3`,
        [aiResult.success_rate, profile.id, university_id]
      );
    }

    res.json({
      analysis: aiResult,
      tokens_used: completion.usage.total_tokens,
      calculated_at: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// ─── University Matching ──────────────────────────────────────────────────────
router.post('/match-universities', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');

    const profileResult = await db.query(
      'SELECT * FROM student_profiles WHERE user_id = $1',
      [req.user.id]
    );
    const profile = profileResult.rows[0];
    if (!profile) return res.status(404).json({ error: 'Complete your profile first.' });

    // Get universities from DB that match basic criteria
    const unis = await db.query(
      `SELECT id, name, country, world_ranking, acceptance_rate, min_gpa, 
              min_ielts, tuition_usd_per_year, africa_friendly_score, programs, scholarships_available
       FROM universities 
       WHERE ($1::decimal IS NULL OR min_gpa <= $1)
         AND ($2::decimal IS NULL OR min_ielts <= $2 OR min_ielts IS NULL)
       ORDER BY africa_friendly_score DESC NULLS LAST, world_ranking ASC NULLS LAST
       LIMIT 20`,
      [profile.current_gpa, profile.ielts_score]
    );

    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are an expert African student university advisor. Rank and match universities based on the student profile. Return JSON only.',
        },
        {
          role: 'user',
          content: `Student: GPA ${profile.current_gpa}/${profile.gpa_scale}, Field: ${profile.field_of_study}, 
Country: ${profile.country_of_origin}, Degree: ${profile.degree_level}, IELTS: ${profile.ielts_score}

Universities: ${JSON.stringify(unis.rows)}

Return top 5 matches as JSON: {"matches": [{"university_id": "...", "name": "...", "match_score": 0-100, "reason": "...", "category": "safety|match|reach"}]}`,
        },
      ],
      temperature: 0.2,
      max_tokens: 800,
      response_format: { type: 'json_object' },
    });

    const matches = JSON.parse(completion.choices[0].message.content);

    await db.query(
      `INSERT INTO ai_analyses (student_id, analysis_type, ai_response, tokens_used, model_used)
       VALUES ($1, 'match_recommendations', $2, $3, 'gpt-4o-mini')`,
      [profile.id, matches, completion.usage.total_tokens]
    );

    res.json(matches);
  } catch (err) {
    next(err);
  }
});

// ─── Essay Feedback ───────────────────────────────────────────────────────────
router.post(
  '/essay-feedback',
  authenticate,
  [body('essay').isString().isLength({ min: 100, max: 5000 }).trim()],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

      const { essay, university_name, program } = req.body;

      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are an expert admissions essay reviewer specializing in helping African students 
craft compelling statements for international universities. Provide detailed, actionable feedback in JSON format.`,
          },
          {
            role: 'user',
            content: `Review this personal statement for ${university_name || 'international university'} — ${program || 'general program'}:

"${essay}"

Return JSON: {
  "overall_score": <1-10>,
  "clarity_score": <1-10>,
  "impact_score": <1-10>,
  "structure_score": <1-10>,
  "strengths": ["..."],
  "improvements": ["..."],
  "specific_edits": [{"original": "...", "suggested": "...", "reason": "..."}],
  "missing_elements": ["..."],
  "cultural_authenticity_note": "...",
  "revised_opening": "..."
}`,
          },
        ],
        temperature: 0.4,
        max_tokens: 1200,
        response_format: { type: 'json_object' },
      });

      res.json(JSON.parse(completion.choices[0].message.content));
    } catch (err) {
      next(err);
    }
  }
);

// ─── Get past analyses ────────────────────────────────────────────────────────
router.get('/history', authenticate, async (req, res, next) => {
  try {
    const db = req.app.get('db');
    const profileResult = await db.query(
      'SELECT id FROM student_profiles WHERE user_id = $1',
      [req.user.id]
    );
    const profile = profileResult.rows[0];
    if (!profile) return res.status(404).json({ error: 'Profile not found.' });

    const history = await db.query(
      `SELECT a.id, a.analysis_type, a.ai_response, a.tokens_used, a.created_at,
              u.name as university_name
       FROM ai_analyses a
       LEFT JOIN universities u ON a.university_id = u.id
       WHERE a.student_id = $1
       ORDER BY a.created_at DESC
       LIMIT 20`,
      [profile.id]
    );

    res.json({ analyses: history.rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
