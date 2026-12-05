const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const archiver = require('archiver');
require('dotenv').config();

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'database.json');
const AUTH_KEY_PATH = process.env.AUTH_KEY_PATH || path.join(path.dirname(DB_PATH), 'auth.key');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
const SETUP_KEY_PATH = path.join(path.dirname(DB_PATH), 'setup.key');
const ALLOW_SIGNUP = process.env.ALLOW_SIGNUP === 'true';
const MIN_PASSWORD_LENGTH = 12;
const BACKUP_FILENAME_PATTERN = /^natlan-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.zip$/;

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; " +
      "script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; " +
      "frame-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'"
  );
  if (process.env.COOKIE_SECURE === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
  next();
});
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site requests are not allowed' });
  }
  const origin = req.get('origin');
  if (!origin) return next();

  try {
    const parsedOrigin = new URL(origin);
    const expectedProtocol = process.env.COOKIE_SECURE === 'true' ? 'https:' : `${req.protocol}:`;
    if (parsedOrigin.origin !== origin || parsedOrigin.host !== req.get('host') || parsedOrigin.protocol !== expectedProtocol) {
      return res.status(403).json({ error: 'Cross-origin requests are not allowed' });
    }
  } catch {
    return res.status(403).json({ error: 'Invalid request origin' });
  }
  next();
});

const localFrontendDir = path.join(__dirname, 'frontend');
const sourceFrontendDir = path.join(__dirname, '../frontend');
const frontendDir = fs.existsSync(path.join(localFrontendDir, 'index.html'))
  ? localFrontendDir
  : sourceFrontendDir;
app.get('/', (req, res) => {
  res.type('html').send(fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8'));
});
app.get('/index.html', (req, res) => res.type('html').send(fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8')));
app.get('/style.css', (req, res) => res.type('css').send(fs.readFileSync(path.join(frontendDir, 'style.css'), 'utf8')));
app.get('/app.js', (req, res) => res.type('js').send(fs.readFileSync(path.join(frontendDir, 'app.js'), 'utf8')));
app.get('/manifest.json', (req, res) => res.type('json').send(fs.readFileSync(path.join(frontendDir, 'manifest.json'), 'utf8')));
app.get('/favicon.svg', (req, res) => res.type('image/svg+xml').send(fs.readFileSync(path.join(frontendDir, 'favicon.svg'))));
app.get('/sw.js', (req, res) => res.type('js').send(fs.readFileSync(path.join(frontendDir, 'sw.js'), 'utf8')));
app.use(express.static(frontendDir));

const compartments = ['photos', 'books', 'music'];
compartments.forEach(comp => {
  const dir = path.join(UPLOAD_DIR, comp);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

let dbData = { items: [], nextId: 1, users: [], viewerAccess: null };
const sessions = new Map();
const loginAttempts = new Map();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const DUMMY_SALT = 'natlan-invalid-user-salt';
const PASSWORD_HASH_BYTES = 64;

const authStateCleanup = setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(token);
  }
  for (const [key, state] of loginAttempts) {
    if (state.resetAt <= now) loginAttempts.delete(key);
  }
}, LOGIN_WINDOW_MS);
authStateCleanup.unref();

function loadAuthKey() {
  const configuredKey = process.env.AUTH_ENCRYPTION_KEY;
  if (configuredKey) {
    const key = Buffer.from(configuredKey, 'hex');
    if (key.length !== 32 || !/^[a-f0-9]{64}$/i.test(configuredKey)) {
      throw new Error('AUTH_ENCRYPTION_KEY must be exactly 64 hexadecimal characters');
    }
    return key;
  }
  if (fs.existsSync(AUTH_KEY_PATH)) {
    const key = Buffer.from(fs.readFileSync(AUTH_KEY_PATH, 'utf8').trim(), 'hex');
    if (key.length !== 32) throw new Error('The Natlan auth key file is invalid');
    return key;
  }

  if (fs.existsSync(DB_PATH)) {
    const existing = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    if (Array.isArray(existing.users) && existing.users.some(user => user.usernameEncrypted || user.usernameLookup)) {
      throw new Error(`Missing auth key at ${AUTH_KEY_PATH}; restore it from backup before starting Natlan`);
    }
  }

  fs.mkdirSync(path.dirname(AUTH_KEY_PATH), { recursive: true });
  const key = crypto.randomBytes(32);
  fs.writeFileSync(AUTH_KEY_PATH, key.toString('hex'), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return key;
}

const AUTH_KEY = loadAuthKey();
const USERNAME_ENCRYPTION_KEY = Buffer.from(
  crypto.hkdfSync('sha256', AUTH_KEY, Buffer.alloc(0), 'natlan:username-encryption:v1', 32)
);
const USERNAME_LOOKUP_KEY = Buffer.from(
  crypto.hkdfSync('sha256', AUTH_KEY, Buffer.alloc(0), 'natlan:username-lookup:v1', 32)
);

function loadDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const data = fs.readFileSync(DB_PATH, 'utf8');
      dbData = JSON.parse(data);
      if (!dbData || !Array.isArray(dbData.items) || !Number.isInteger(dbData.nextId)) {
        throw new Error('Database file has an invalid format');
      }
      if (!Array.isArray(dbData.users)) dbData.users = [];
      dbData.items.forEach(item => {
        if (typeof item.favorite !== 'boolean') item.favorite = false;
        if (!Array.isArray(item.tags)) item.tags = [];
      });
      if (!dbData.viewerAccess) dbData.viewerAccess = null;
    }
  } catch (err) {
    console.error('Failed to load database:', err);
    throw err;
  }
}

function saveDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(dbData, null, 2));
}

function createServerBackup() {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error('The library database does not exist yet');
  }
  if (!fs.existsSync(UPLOAD_DIR)) {
    throw new Error('The upload directory does not exist');
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `natlan-backup-${timestamp}.zip`;
  const temporaryPath = path.join(BACKUP_DIR, `${filename}.tmp`);
  const backupPath = path.join(BACKUP_DIR, filename);
  const archive = archiver('zip', { zlib: { level: 1 } });
  const output = fs.createWriteStream(temporaryPath, { flags: 'wx' });

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanupTemporaryBackup = () => {
      try {
        if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
      } catch (cleanupError) {
        console.error('Could not remove an incomplete backup:', cleanupError);
      }
    };
    const fail = error => {
      if (settled) return;
      settled = true;
      if (output.closed) cleanupTemporaryBackup();
      else {
        output.once('close', cleanupTemporaryBackup);
        output.destroy();
      }
      reject(error);
    };

    output.on('close', () => {
      if (settled) {
        cleanupTemporaryBackup();
        return;
      }
      try {
        fs.renameSync(temporaryPath, backupPath);
        settled = true;
        resolve({
          filename,
          createdAt: new Date().toISOString(),
          size: archive.pointer()
        });
      } catch (error) {
        fail(error);
      }
    });
    output.on('error', fail);
    archive.on('error', fail);
    archive.on('warning', fail);
    archive.pipe(output);
    archive.append(JSON.stringify(dbData, null, 2), { name: 'database.json' });
    archive.append(`${AUTH_KEY.toString('hex')}\n`, { name: 'auth.key' });
    archive.directory(UPLOAD_DIR, 'uploads');
    archive.finalize().catch(fail);
  });
}

function listServerBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter(entry => entry.isFile() && BACKUP_FILENAME_PATTERN.test(entry.name))
    .map(entry => {
      const filePath = path.join(BACKUP_DIR, entry.name);
      const stat = fs.statSync(filePath);
      return {
        filename: entry.name,
        createdAt: stat.mtime.toISOString(),
        size: stat.size
      };
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, PASSWORD_HASH_BYTES).toString('hex');
}

function encryptUsername(username) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', USERNAME_ENCRYPTION_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(username, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.');
}

function decryptUsername(value) {
  const [encodedIv, encodedTag, encodedCiphertext] = value.split('.');
  if (!encodedIv || !encodedTag || !encodedCiphertext) throw new Error('Stored username encryption is invalid');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', USERNAME_ENCRYPTION_KEY, Buffer.from(encodedIv, 'base64url'));
    decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, 'base64url')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    throw new Error('Could not decrypt the stored username; verify the Natlan auth key');
  }
}

function hashUsername(username) {
  return crypto.createHmac('sha256', USERNAME_LOOKUP_KEY).update(username.trim().toLowerCase()).digest('hex');
}

function migrateUsernames() {
  let changed = false;
  dbData.users.forEach(user => {
    const username = user.username || decryptUsername(user.usernameEncrypted);
    if (!user.usernameEncrypted) {
      user.usernameEncrypted = encryptUsername(username);
      changed = true;
    }
    const usernameLookup = hashUsername(username);
    if (user.usernameLookup !== usernameLookup) {
      user.usernameLookup = usernameLookup;
      changed = true;
    }
    if (Object.prototype.hasOwnProperty.call(user, 'username')) {
      delete user.username;
      changed = true;
    }
  });
  if (changed) saveDb();
}

loadDb();
migrateUsernames();

function safeEqualHex(left, right) {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function loadSetupCode() {
  if (dbData.users.length) {
    if (fs.existsSync(SETUP_KEY_PATH)) fs.unlinkSync(SETUP_KEY_PATH);
    return null;
  }
  if (fs.existsSync(SETUP_KEY_PATH)) {
    const setupCode = fs.readFileSync(SETUP_KEY_PATH, 'utf8').trim();
    if (!/^[A-Za-z0-9_-]{32}$/.test(setupCode)) {
      throw new Error(`The Natlan setup code file is invalid: ${SETUP_KEY_PATH}`);
    }
    return setupCode;
  }

  const setupCode = crypto.randomBytes(24).toString('base64url');
  fs.mkdirSync(path.dirname(SETUP_KEY_PATH), { recursive: true });
  fs.writeFileSync(SETUP_KEY_PATH, `${setupCode}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return setupCode;
}

const SETUP_CODE = loadSetupCode();

function findSession(req) {
  const cookieHeader = req.headers.cookie || '';
  const sessionCookie = cookieHeader.split(';')
    .map(part => part.trim())
    .find(part => part.startsWith('natlan_session='));
  if (!sessionCookie) return null;

  const token = sessionCookie.slice('natlan_session='.length);
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, session };
}

function setSessionCookie(res, token) {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `natlan_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`);
}

function clearSessionCookie(res) {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `natlan_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

function createSession(req, res, username, role = 'owner') {
  const existing = findSession(req);
  if (existing) sessions.delete(existing.token);
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { username, role, expiresAt: Date.now() + SESSION_TTL_MS });
  setSessionCookie(res, token);
}

function requireAuth(req, res, next) {
  const result = findSession(req);
  if (!result) {
    return res.status(401).json({ error: 'Please sign in to continue' });
  }
  req.auth = { username: result.session.username, role: result.session.role, token: result.token };
  next();
}

function requireOwner(req, res, next) {
  if (req.auth.role !== 'owner') {
    return res.status(403).json({ error: 'This action is disabled for view-only access' });
  }
  next();
}

function getClientKey(req) {
  return req.socket.remoteAddress || 'unknown';
}

function isLoopbackAddress(address) {
  return address === '::1' || address === '127.0.0.1' || /^::ffff:127(?:\.\d{1,3}){3}$/.test(address || '');
}

function getLoginAttemptState(key) {
  const state = loginAttempts.get(key);
  if (!state || state.resetAt <= Date.now()) return { count: 0, resetAt: Date.now() + LOGIN_WINDOW_MS };
  return state;
}

function findItem(id, type) {
  return dbData.items.find(item => item.id == id && item.type === type);
}

function getFileUrl(req, type, filename) {
  return '/uploads/' + encodeURIComponent(type) + '/' + encodeURIComponent(filename);
}

function parseTags(tags) {
  if (!Array.isArray(tags) || tags.length > 12) {
    return { error: 'Use up to 12 tags' };
  }
  const normalized = [];
  const seen = new Set();
  for (const value of tags) {
    if (typeof value !== 'string') return { error: 'Tags must be text' };
    const tag = value.trim();
    if (!tag) continue;
    if (tag.length > 32) return { error: 'Each tag must be 32 characters or fewer' };
    const key = tag.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(tag);
    }
  }
  return { tags: normalized };
}

function parseTagsField(value) {
  if (value === undefined || value === '') return { tags: [] };
  if (typeof value !== 'string' || value.length > 400) {
    return { error: 'Tags must be 400 characters or fewer' };
  }
  return parseTags(value.split(','));
}

function removeUploadedFiles(files) {
  for (const file of files) {
    if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path);
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const type = req.params.type;
    if (!compartments.includes(type)) {
      return cb(new Error('Invalid compartment type'), null);
    }
    cb(null, path.join(UPLOAD_DIR, type));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    const filename = uniqueSuffix + ext;
    if (!req.uploadedFilePaths) req.uploadedFilePaths = [];
    req.uploadedFilePaths.push(path.join(UPLOAD_DIR, req.params.type, filename));
    cb(null, filename);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 10,
    fields: 2,
    parts: 12,
    fieldNameSize: 100,
    fieldSize: 1024
  },
  fileFilter: (req, file, cb) => {
    const type = req.params.type;
    const allowedTypes = {
      photos: ['.jpeg', '.jpg', '.png', '.gif', '.webp', '.svg'],
      books: ['.pdf', '.epub', '.mobi', '.azw3', '.txt'],
      music: ['.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a']
    };
    const extension = path.extname(file.originalname).toLowerCase();
    if (allowedTypes[type] && allowedTypes[type].includes(extension)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type for ' + type + ' compartment'), null);
    }
  }
});

// API Routes
app.get('/api/auth/status', (req, res) => {
  const status = {
    setupRequired: dbData.users.length === 0,
    viewerEnabled: Boolean(dbData.viewerAccess),
    signupEnabled: ALLOW_SIGNUP
  };
  const session = findSession(req);
  if (
    status.setupRequired &&
    SETUP_CODE &&
    req.get('sec-fetch-site') === 'same-origin' &&
    isLoopbackAddress(req.socket.remoteAddress) &&
    ['localhost', '127.0.0.1', '::1'].includes(req.hostname.toLowerCase())
  ) {
    status.setupCode = SETUP_CODE;
  }
  if (!status.setupRequired && session) {
    status.username = session.session.username;
    status.role = session.session.role;
  }
  res.json(status);
});

app.post('/api/auth/setup', (req, res) => {
  if (dbData.users.length > 0) {
    return res.status(409).json({ error: 'The owner account is already set up' });
  }

  const attemptKey = 'setup:' + getClientKey(req);
  const attemptState = getLoginAttemptState(attemptKey);
  if (attemptState.count >= MAX_LOGIN_ATTEMPTS) {
    loginAttempts.set(attemptKey, attemptState);
    return res.status(429).json({ error: 'Too many setup attempts. Try again in 15 minutes.' });
  }
  const setupCode = typeof req.body.setupCode === 'string' ? req.body.setupCode : '';
  const setupCodeHash = crypto.createHash('sha256').update(setupCode).digest('hex');
  const expectedSetupCodeHash = SETUP_CODE
    ? crypto.createHash('sha256').update(SETUP_CODE).digest('hex')
    : '';
  if (!expectedSetupCodeHash || !safeEqualHex(setupCodeHash, expectedSetupCodeHash)) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(403).json({ error: 'The setup code is missing or incorrect' });
  }
  const username = req.body && typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(400).json({ error: 'Username must be 3–32 letters, numbers, dots, underscores, or hyphens' });
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 1024) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  dbData.users.push({
    usernameEncrypted: encryptUsername(username),
    usernameLookup: hashUsername(username),
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: new Date().toISOString()
  });
  try {
    saveDb();
  } catch (err) {
    dbData.users.pop();
    console.error('Failed to save owner account:', err);
    return res.status(500).json({ error: 'Could not save the owner account' });
  }

  loginAttempts.delete(attemptKey);
  try {
    if (fs.existsSync(SETUP_KEY_PATH)) fs.unlinkSync(SETUP_KEY_PATH);
  } catch (err) {
    console.error('Could not remove the used setup code:', err);
  }
  createSession(req, res, username);
  res.status(201).json({ username, role: 'owner' });
});

app.post('/api/auth/signup', (req, res) => {
  if (!ALLOW_SIGNUP) {
    return res.status(403).json({ error: 'New account registration is disabled by the server' });
  }

  const attemptKey = 'signup:' + getClientKey(req);
  const attemptState = getLoginAttemptState(attemptKey);
  if (attemptState.count >= MAX_LOGIN_ATTEMPTS) {
    loginAttempts.set(attemptKey, attemptState);
    return res.status(429).json({ error: 'Too many account creation attempts. Try again in 15 minutes.' });
  }

  const username = req.body && typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(400).json({ error: 'Username must be 3–32 letters, numbers, dots, underscores, or hyphens' });
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 1024) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  const usernameLookup = hashUsername(username);
  if (dbData.users.some(user => user.usernameLookup === usernameLookup)) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(409).json({ error: 'That username is already in use' });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  dbData.users.push({
    usernameEncrypted: encryptUsername(username),
    usernameLookup,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: new Date().toISOString()
  });
  try {
    saveDb();
  } catch (err) {
    dbData.users.pop();
    console.error('Failed to save new account:', err);
    return res.status(500).json({ error: 'Could not save the new account' });
  }

  loginAttempts.delete(attemptKey);
  createSession(req, res, username);
  res.status(201).json({ username, role: 'owner' });
});

app.post('/api/auth/login', (req, res) => {
  const attemptKey = getClientKey(req);
  const attemptState = getLoginAttemptState(attemptKey);
  if (attemptState.count >= MAX_LOGIN_ATTEMPTS) {
    loginAttempts.set(attemptKey, attemptState);
    return res.status(429).json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' });
  }

  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const usernameLookup = hashUsername(username);
  const user = dbData.users.find(candidate => candidate.usernameLookup === usernameLookup);
  const passwordHash = hashPassword(password.slice(0, 1024), user ? user.salt : DUMMY_SALT);
  if (!user || !safeEqualHex(passwordHash, user.passwordHash)) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(401).json({ error: 'Incorrect username or password' });
  }

  loginAttempts.delete(attemptKey);
  const authenticatedUsername = decryptUsername(user.usernameEncrypted);
  createSession(req, res, authenticatedUsername);
  res.json({ username: authenticatedUsername, role: 'owner' });
});

app.post('/api/auth/viewer', (req, res) => {
  const attemptKey = 'viewer:' + getClientKey(req);
  const attemptState = getLoginAttemptState(attemptKey);
  if (attemptState.count >= MAX_LOGIN_ATTEMPTS) {
    loginAttempts.set(attemptKey, attemptState);
    return res.status(429).json({ error: 'Too many code attempts. Try again in 15 minutes.' });
  }

  const code = typeof req.body.code === 'string' ? req.body.code : '';
  const access = dbData.viewerAccess;
  const salt = access ? access.salt : DUMMY_SALT;
  const codeHash = hashPassword(code.slice(0, 1024), salt);
  if (!access || !safeEqualHex(codeHash, access.passwordHash) || !dbData.users.length) {
    attemptState.count += 1;
    loginAttempts.set(attemptKey, attemptState);
    return res.status(401).json({ error: 'Invalid view-only code' });
  }

  loginAttempts.delete(attemptKey);
  const username = decryptUsername(dbData.users[0].usernameEncrypted);
  createSession(req, res, username, 'viewer');
  res.json({ username, role: 'viewer' });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ username: req.auth.username, role: req.auth.role });
});

app.post('/api/auth/logout', (req, res) => {
  const result = findSession(req);
  if (result) sessions.delete(result.token);
  clearSessionCookie(res);
  res.json({ message: 'Signed out' });
});

app.get('/api/auth/viewer-code', requireAuth, requireOwner, (req, res) => {
  res.json({ enabled: Boolean(dbData.viewerAccess) });
});

app.post('/api/auth/viewer-code', requireAuth, requireOwner, (req, res) => {
  const code = crypto.randomBytes(12).toString('base64url');
  const salt = crypto.randomBytes(16).toString('hex');
  const previous = dbData.viewerAccess;
  dbData.viewerAccess = {
    salt,
    passwordHash: hashPassword(code, salt),
    createdAt: new Date().toISOString()
  };
  try {
    saveDb();
  } catch (err) {
    dbData.viewerAccess = previous;
    console.error('Failed to save viewer access code:', err);
    return res.status(500).json({ error: 'Could not save the view-only code' });
  }
  for (const [token, session] of sessions) {
    if (session.role === 'viewer') sessions.delete(token);
  }
  res.status(201).json({ code, createdAt: dbData.viewerAccess.createdAt });
});

app.delete('/api/auth/viewer-code', requireAuth, requireOwner, (req, res) => {
  const previous = dbData.viewerAccess;
  dbData.viewerAccess = null;
  try {
    saveDb();
  } catch (err) {
    dbData.viewerAccess = previous;
    console.error('Failed to revoke viewer access code:', err);
    return res.status(500).json({ error: 'Could not revoke the view-only code' });
  }
  for (const [token, session] of sessions) {
    if (session.role === 'viewer') sessions.delete(token);
  }
  res.json({ enabled: false });
});

app.patch('/api/auth/password', requireAuth, requireOwner, (req, res) => {
  const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  const user = dbData.users.find(candidate => candidate.usernameLookup === hashUsername(req.auth.username));
  if (!user || !safeEqualHex(hashPassword(currentPassword.slice(0, 1024), user.salt), user.passwordHash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 1024) {
    return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  const previousSalt = user.salt;
  const previousHash = user.passwordHash;
  user.salt = crypto.randomBytes(16).toString('hex');
  user.passwordHash = hashPassword(newPassword, user.salt);
  try {
    saveDb();
  } catch (err) {
    user.salt = previousSalt;
    user.passwordHash = previousHash;
    console.error('Failed to save password change:', err);
    return res.status(500).json({ error: 'Could not save the new password' });
  }

  sessions.clear();
  createSession(req, res, decryptUsername(user.usernameEncrypted));
  res.json({ message: 'Password updated' });
});

app.use('/api', requireAuth);
app.get('/api/backups', requireOwner, (req, res) => {
  try {
    res.json({ backups: listServerBackups() });
  } catch (error) {
    console.error('Could not list server backups:', error);
    res.status(500).json({ error: 'Could not list server backups' });
  }
});

app.post('/api/backups', requireOwner, async (req, res) => {
  try {
    const backup = await createServerBackup();
    res.status(201).json(backup);
  } catch (error) {
    console.error('Could not create a server backup:', error);
    res.status(500).json({ error: 'Could not create a server backup' });
  }
});

app.get('/api/backups/:filename', requireOwner, (req, res) => {
  const { filename } = req.params;
  if (!BACKUP_FILENAME_PATTERN.test(filename)) {
    return res.status(404).json({ error: 'Backup not found' });
  }
  const backupPath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(backupPath) || !fs.statSync(backupPath).isFile()) {
    return res.status(404).json({ error: 'Backup not found' });
  }
  res.download(backupPath, filename, error => {
    if (error && !res.headersSent) {
      console.error('Could not send server backup:', error);
      res.status(500).json({ error: 'Could not download server backup' });
    }
  });
});

app.get('/uploads/:type/:filename', requireAuth, (req, res, next) => {
  if (req.auth.role === 'owner') return next();
  const { type, filename } = req.params;
  const item = dbData.items.find(candidate =>
    candidate.type === type && candidate.filename === filename
  );
  if (!item) return res.status(404).json({ error: 'Media not found' });
  const isPdf = item.mime_type === 'application/pdf' && path.extname(item.filename).toLowerCase() === '.pdf';
  if (type === 'books' && !isPdf) {
    return res.status(403).json({ error: 'This book format is not previewable in view-only mode' });
  }

  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', 'private, no-store');
  if (path.extname(item.filename).toLowerCase() === '.svg') {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  res.sendFile(path.join(UPLOAD_DIR, item.type, item.filename), err => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Media file not found' });
  });
});
app.use('/uploads', requireAuth, (req, res, next) => {
  if (req.auth.role !== 'owner') {
    return res.status(403).json({ error: 'Downloads are disabled for view-only access' });
  }
  next();
}, express.static(UPLOAD_DIR, {
  setHeaders(res, filePath) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (path.extname(filePath).toLowerCase() === '.svg') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
  }
}));

app.get('/api/items/:type', (req, res) => {
  const { type } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const items = dbData.items
    .filter(item => item.type === type)
    .sort((a, b) => new Date(b.upload_date) - new Date(a.upload_date))
    .map(item => ({ ...item, url: getFileUrl(req, type, item.filename) }));
  res.json(items);
});

app.get('/api/items/:type/:id', (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json({ ...item, url: getFileUrl(req, type, item.filename) });
});

app.post('/api/upload/:type/batch', requireOwner, upload.array('files', 10), (req, res) => {
  const { type } = req.params;
  const files = req.files || [];
  if (!compartments.includes(type)) {
    removeUploadedFiles(files);
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  if (!files.length) {
    return res.status(400).json({ error: 'Choose at least one file' });
  }

  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const tags = parseTagsField(req.body.tags);
  if (description.length > 500 || tags.error) {
    try {
      removeUploadedFiles(files);
    } catch (err) {
      console.error('Failed to clean up rejected upload:', err);
    }
    return res.status(400).json({ error: description.length > 500 ? 'Description must be 500 characters or fewer' : tags.error });
  }

  const originalItemCount = dbData.items.length;
  const originalNextId = dbData.nextId;
  const items = files.map(file => ({
    id: dbData.nextId++,
    type,
    original_name: file.originalname,
    filename: file.filename,
    mime_type: file.mimetype,
    size: file.size,
    description: description || null,
    tags: tags.tags,
    favorite: false,
    upload_date: new Date().toISOString()
  }));
  dbData.items.push(...items);

  try {
    saveDb();
  } catch (err) {
    dbData.items.splice(originalItemCount);
    dbData.nextId = originalNextId;
    try {
      removeUploadedFiles(files);
    } catch (cleanupError) {
      console.error('Failed to clean up files after metadata error:', cleanupError);
    }
    console.error('Failed to save batch upload metadata:', err);
    return res.status(500).json({ error: 'Could not save uploaded file metadata' });
  }

  res.status(201).json({
    items: items.map(item => ({ ...item, url: getFileUrl(req, type, item.filename) }))
  });
});

app.post('/api/upload/:type', requireOwner, upload.single('file'), (req, res) => {
  const { type } = req.params;
  if (!compartments.includes(type)) {
    if (req.file && fs.existsSync(req.file.path)) { fs.unlinkSync(req.file.path); }
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const tags = parseTagsField(req.body.tags);
  if (description.length > 500 || tags.error) {
    try {
      removeUploadedFiles([req.file]);
    } catch (err) {
      console.error('Failed to clean up rejected upload:', err);
    }
    return res.status(400).json({ error: description.length > 500 ? 'Description must be 500 characters or fewer' : tags.error });
  }
  try {
    const item = {
      id: dbData.nextId++,
      type,
      original_name: req.file.originalname,
      filename: req.file.filename,
      mime_type: req.file.mimetype,
      size: req.file.size,
      description: description || null,
      tags: tags.tags,
      favorite: false,
      upload_date: new Date().toISOString()
    };
    dbData.items.push(item);
    saveDb();
    item.url = getFileUrl(req, type, item.filename);
    res.status(201).json(item);
  } catch (err) {
    dbData.items = dbData.items.filter(item => item.id !== dbData.nextId - 1);
    dbData.nextId = Math.max(1, dbData.nextId - 1);
    if (req.file && fs.existsSync(req.file.path)) { fs.unlinkSync(req.file.path); }
    console.error('Failed to save uploaded file metadata:', err);
    res.status(500).json({ error: 'Failed to save file metadata' });
  }
});

app.delete('/api/items/:type/:id', requireOwner, (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  const filePath = path.join(UPLOAD_DIR, type, item.filename);
  const itemIndex = dbData.items.indexOf(item);
  dbData.items.splice(itemIndex, 1);
  try {
    saveDb();
  } catch (err) {
    dbData.items.splice(itemIndex, 0, item);
    console.error('Failed to save item deletion:', err);
    return res.status(500).json({ error: 'Could not save item deletion' });
  }
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (err) {
    dbData.items.splice(itemIndex, 0, item);
    try {
      saveDb();
    } catch (saveError) {
      console.error('Failed to restore metadata after file deletion error:', saveError);
    }
    console.error('Failed to delete media file:', err);
    return res.status(500).json({ error: 'Could not delete the media file' });
  }
  res.json({ message: 'Item deleted successfully' });
});

app.patch('/api/items/:type/:id', requireOwner, (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }

  const updates = {};
  if (Object.prototype.hasOwnProperty.call(req.body, 'description')) {
    if (typeof req.body.description !== 'string' || req.body.description.length > 500) {
      return res.status(400).json({ error: 'Description must be 500 characters or fewer' });
    }
    updates.description = req.body.description.trim() || null;
  }
  if (Object.prototype.hasOwnProperty.call(req.body, 'tags')) {
    const parsedTags = parseTags(req.body.tags);
    if (parsedTags.error) return res.status(400).json({ error: parsedTags.error });
    updates.tags = parsedTags.tags;
  }
  if (Object.prototype.hasOwnProperty.call(req.body, 'favorite')) {
    if (typeof req.body.favorite !== 'boolean') {
      return res.status(400).json({ error: 'Favorite must be true or false' });
    }
    updates.favorite = req.body.favorite;
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No supported item fields were provided' });
  }

  const previousValues = {};
  Object.keys(updates).forEach(key => { previousValues[key] = item[key]; });
  Object.assign(item, updates);
  try {
    saveDb();
  } catch (err) {
    Object.assign(item, previousValues);
    console.error('Failed to save item changes:', err);
    return res.status(500).json({ error: 'Could not save item changes' });
  }
  res.json({
    message: 'Item updated successfully',
    description: item.description,
    tags: item.tags,
    favorite: item.favorite
  });
});

app.get('/api/stats', (req, res) => {
  const stats = {};
  compartments.forEach(type => {
    const typeItems = dbData.items.filter(i => i.type === type);
    stats[type] = {
      count: typeItems.length,
      total_size: typeItems.reduce((sum, i) => sum + (i.size || 0), 0)
    };
  });
  res.json(stats);
});

app.use((err, req, res, next) => {
  if (Array.isArray(req.uploadedFilePaths)) {
    try {
      req.uploadedFilePaths.forEach(filePath => {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      });
    } catch (cleanupError) {
      console.error('Failed to clean up rejected upload files:', cleanupError);
    }
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds the 100 MB upload limit' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    if (err.message && err.message.startsWith('Invalid file type for ')) {
      return res.status(400).json({ error: err.message });
    }
    console.error('Request failed:', err);
    const statusCode = Number(err.statusCode || err.status);
    const safeStatus = statusCode >= 400 && statusCode < 500 ? statusCode : 500;
    return res.status(safeStatus).json({
      error: safeStatus === 413
        ? 'Request body is too large'
        : safeStatus === 400
          ? 'Invalid request'
          : 'Request failed'
    });
  }
  next();
});

app.get('*', (req, res) => {
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  res.status(500).send('Natlan frontend files are missing. Rebuild the container and ensure frontend/ is included.');
});

app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  console.log('Natlan Media Server running on http://0.0.0.0:' + PORT);
  console.log('Compartments: ' + compartments.join(', '));
  console.log('Upload directory: ' + UPLOAD_DIR);
  console.log('Database: ' + DB_PATH);
});

module.exports = app;