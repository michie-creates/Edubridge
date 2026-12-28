/**
 * middleware/errorHandler.js — Global Error Handler
 */
const errorHandler = (err, req, res, next) => {
  // CORS error
  if (err.message && err.message.includes('CORS')) {
    return res.status(403).json({ error: err.message });
  }

  // PostgreSQL errors
  if (err.code) {
    switch (err.code) {
      case '23505': // Unique violation
        return res.status(409).json({ error: 'A record with this data already exists.' });
      case '23503': // Foreign key violation
        return res.status(409).json({ error: 'Related record not found.' });
      case '22P02': // Invalid UUID
        return res.status(400).json({ error: 'Invalid ID format.' });
    }
  }

  // OpenAI errors
  if (err.constructor?.name === 'OpenAIError') {
    console.error('OpenAI Error:', err.message);
    return res.status(503).json({ error: 'AI service temporarily unavailable. Try again shortly.' });
  }

  const status = err.status || err.statusCode || 500;
  const message = process.env.NODE_ENV === 'production' && status === 500
    ? 'An internal error occurred. Our team has been notified.'
    : err.message || 'Internal server error';

  if (status >= 500) {
    console.error(`[ERROR] ${req.method} ${req.path}:`, err);
  }

  res.status(status).json({ error: message });
};

module.exports = { errorHandler };
