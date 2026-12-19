const jwt = require('jsonwebtoken');

const AUTH_COOKIE_NAME = 'memorybox_token';
const JOURNAL_COOKIE_NAME = 'memorybox_journal_unlock';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be set in .env and at least 32 characters long.');
  }
  return secret;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) return;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  });
  return cookies;
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return parseCookies(req)[AUTH_COOKIE_NAME] || '';
}

function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

function signAuthToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email, name: user.name },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '7d' }
  );
}

function signJournalUnlockToken(userId, pinVersion = 0) {
  return jwt.sign(
    { userId: String(userId), scope: 'journal', pv: Number(pinVersion) || 0 },
    getJwtSecret(),
    { algorithm: 'HS256', expiresIn: '30m' }
  );
}

function setJournalUnlockCookie(res, token) {
  res.cookie(JOURNAL_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 30 * 60 * 1000
  });
}

function clearJournalUnlockCookie(res) {
  res.clearCookie(JOURNAL_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

function isJournalUnlockedForUser(req, userDoc) {
  if (!userDoc || !userDoc.journalPinHash) return true;
  const token = parseCookies(req)[JOURNAL_COOKIE_NAME] || '';
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    return (
      decoded.scope === 'journal' &&
      decoded.userId === userDoc._id.toString() &&
      (decoded.pv ?? 0) === (userDoc.journalPinVersion || 0)
    );
  } catch {
    return false;
  }
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to access your archive.' });
  }
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    req.user = {
      id: decoded.userId,
      email: decoded.email,
      name: decoded.name
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

module.exports = {
  getJwtSecret,
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  signJournalUnlockToken,
  setJournalUnlockCookie,
  clearJournalUnlockCookie,
  isJournalUnlockedForUser,
  requireAuth
};
