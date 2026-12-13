import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const cookieName = 'voice_session';
const sessionSeconds = 12 * 60 * 60;
const rememberedSeconds = 90 * 24 * 60 * 60;
const maxFailures = 10;
const attemptWindowMs = 60_000;

function hash(value) {
  return createHash('sha256').update(value).digest();
}

export function createPasswordAccess(password, databasePath = '.voice-sessions.sqlite') {
  const passwordHash = hash(password);
  const sessionKey = scryptSync(password, 'voice-session-v2', 32);
  const db = new DatabaseSync(databasePath);
  db.exec('CREATE TABLE IF NOT EXISTS sessions (id BLOB PRIMARY KEY, expires INTEGER NOT NULL)');
  const find = db.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires > ?');
  const insert = db.prepare('INSERT INTO sessions VALUES (?, ?)');
  const remove = db.prepare('DELETE FROM sessions WHERE id = ?');
  const purge = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  let failures = 0;
  let attemptWindowEnd = 0;

  function checkPassword(attempt) {
    if (typeof attempt !== 'string' || !attempt) return 'invalid';
    const now = Date.now();
    if (now >= attemptWindowEnd) {
      attemptWindowEnd = now + attemptWindowMs;
      failures = 0;
    }
    if (failures >= maxFailures) return 'limited';
    if (timingSafeEqual(hash(attempt), passwordHash)) {
      failures = 0;
      return 'valid';
    }
    failures++;
    return 'invalid';
  }

  // Store only a password-bound digest. The browser holds the random token.
  function sessionId(token) {
    return createHmac('sha256', sessionKey).update(token).digest();
  }

  function readSession(cookieHeader = '') {
    const match = /(?:^|;\s*)voice_session=([\w-]{43})(?:;|$)/.exec(cookieHeader);
    return match ? sessionId(match[1]) : null;
  }

  function hasSession(cookieHeader) {
    const id = readSession(cookieHeader);
    return Boolean(id && find.get(id, Date.now()));
  }

  function cookie(value, secure, maxAge) {
    return cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Lax'
      + (secure ? '; Secure' : '')
      + (maxAge === undefined ? '' : '; Max-Age=' + maxAge);
  }

  function sessionCookie(secure, remember, previous) {
    const token = randomBytes(32).toString('base64url');
    const lifetime = remember ? rememberedSeconds : sessionSeconds;
    purge.run(Date.now());
    insert.run(sessionId(token), Date.now() + lifetime * 1000);
    const oldId = readSession(previous);
    if (oldId) remove.run(oldId);
    return cookie(token, secure, remember ? lifetime : undefined);
  }

  function logout(cookieHeader, secure) {
    const id = readSession(cookieHeader);
    if (id) remove.run(id);
    return cookie('', secure, 0);
  }

  function checkApiCredentials(authorization = '') {
    const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(authorization);
    if (!match) return 'invalid';
    const credentials = Buffer.from(match[1], 'base64').toString('utf8');
    if (!credentials.startsWith('voice:')) return 'invalid';
    return checkPassword(credentials.slice('voice:'.length));
  }

  return { checkPassword, hasSession, sessionCookie, logout, checkApiCredentials };
}
