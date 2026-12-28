/**
 * middleware/logger.js — Request & Audit Logging
 * middleware/audit.js — Security Audit Trail
 */

// Request Logger
const requestLogger = (req, res, next) => {
  const start = Date.now();
  const requestId = Math.random().toString(36).slice(2, 10).toUpperCase();
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);

  res.on('finish', () => {
    const duration = Date.now() - start;
    const log = {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration: `${duration}ms`,
      ip: req.ip,
      user: req.user?.id || 'anonymous',
    };

    if (res.statusCode >= 400) {
      console.warn('[WARN]', JSON.stringify(log));
    } else {
      console.log('[INFO]', JSON.stringify(log));
    }
  });

  next();
};

// Security Audit Logger
const audit = async (db, userId, action, entityType, entityId, req, details = {}) => {
  try {
    await db.query(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, ip_address, user_agent, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId || null,
        action,
        entityType || null,
        entityId || null,
        req?.ip || null,
        req?.headers?.['user-agent'] || null,
        JSON.stringify(details),
      ]
    );
  } catch (err) {
    // Don't let audit logging failures break the app
    console.error('[AUDIT ERROR]', err.message);
  }
};

module.exports = { requestLogger, audit };
