const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 8080;
const DB_PATH = path.resolve(process.env.CLINIC_DB_PATH || path.join(__dirname, 'clinic.db'));
const PUBLIC_DIR = path.join(__dirname, 'public');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMIN','RECEPTIONIST'))
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      specialization TEXT NOT NULL,
      fee REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      phone TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      appt_date TEXT NOT NULL,
      appt_time TEXT NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK(status IN ('SCHEDULED','COMPLETED','CANCELLED')),
      FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE,
      UNIQUE (doctor_id, appt_date, appt_time)
    );
  `);

  // Check if users exist, otherwise seed initial data
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  if (userCount === 0) {
    const adminPassword = process.env.CLINIC_ADMIN_PASSWORD;
    const receptionistPassword = process.env.CLINIC_RECEPTION_PASSWORD;
    if (!adminPassword || !receptionistPassword
        || adminPassword.length < 12 || receptionistPassword.length < 12
        || adminPassword === receptionistPassword) {
      throw new Error(
        'Set CLINIC_ADMIN_PASSWORD and CLINIC_RECEPTION_PASSWORD to distinct values of at least 12 characters before initializing an empty database.'
      );
    }

    console.log('Seeding initial clinic data...');
    const insertUser = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)');
    insertUser.run('admin', hashPassword(adminPassword), 'ADMIN');
    insertUser.run('reception', hashPassword(receptionistPassword), 'RECEPTIONIST');

    const insertDoctor = db.prepare('INSERT INTO doctors (name, specialization, fee) VALUES (?, ?, ?)');
    insertDoctor.run('Dr. Rao', 'General Physician', 300);
    insertDoctor.run('Dr. Sharma', 'Cardiologist', 800);
    insertDoctor.run('Dr. Fatima', 'Dermatologist', 600);

    const insertPatient = db.prepare('INSERT INTO patients (name, age, gender, phone) VALUES (?, ?, ?, ?)');
    insertPatient.run('Sample Patient A', 34, 'Male', '0000000001');
    insertPatient.run('Sample Patient B', 28, 'Female', '0000000002');
    insertPatient.run('Sample Patient C', 52, 'Other', '0000000003');

    const insertAppt = db.prepare('INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status) VALUES (?, ?, ?, ?, ?, ?)');
    insertAppt.run(1, 1, '2026-11-05', '10:00', 'Fever', 'COMPLETED');
    insertAppt.run(2, 3, '2026-11-06', '11:30', 'Skin rash', 'SCHEDULED');
    insertAppt.run(3, 2, '2026-11-06', '09:30', 'Chest pain check', 'SCHEDULED');
    insertAppt.run(1, 2, '2026-11-07', '12:00', 'Follow-up', 'CANCELLED');
    console.log('Seed data successfully inserted.');
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, storedHash) {
  const [algorithm, saltHex, hashHex] = storedHash.split('$');
  if (algorithm === 'scrypt' && saltHex && hashHex) {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  const expected = Buffer.from(storedHash, 'hex');
  const actual = crypto.createHash('sha256').update(password).digest();
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

initDb();

// In-memory token store: token -> { username, role, expiresAt }
const sessions = new Map();

function createToken(user) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, {
    username: user.username,
    role: user.role,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
  });
  return token;
}

function getAuthUser(req) {
  const header = req.headers['authorization'];
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1];
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function getUtcDateString(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return date.getUTCFullYear() === Number(year)
    && date.getUTCMonth() === Number(month) - 1
    && date.getUTCDate() === Number(day);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= 1e6) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > 1e6) {
        const error = new Error('Payload too large');
        error.statusCode = 413;
        return reject(error);
      }
      const data = Buffer.concat(chunks).toString('utf8');
      if (!data) return resolve({});
      try {
        const body = JSON.parse(data);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          const error = new Error('Request body must be a JSON object');
          error.statusCode = 400;
          return reject(error);
        }
        resolve(body);
      } catch (err) {
        if (err.statusCode) return reject(err);
        const error = new Error('Invalid JSON');
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // API ROUTES
  if (pathname.startsWith('/api/')) {
    try {
      // POST /api/login
      if (req.method === 'POST' && pathname === '/api/login') {
        const { username, password } = await parseJsonBody(req);
        if (typeof username !== 'string' || typeof password !== 'string'
            || !username.trim() || !password) {
          return sendJson(res, 400, { error: 'Username and password required' });
        }
        const user = db.prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?').get(username.trim());
        if (!user || !verifyPassword(password, user.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid username or password' });
        }
        const token = createToken(user);
        return sendJson(res, 200, {
          success: true,
          user: {
            username: user.username,
            role: user.role
          },
          token
        });
      }

      // Authentication check for other /api/* endpoints
      const authUser = getAuthUser(req);
      if (!authUser) {
        return sendJson(res, 401, { error: 'Unauthorized. Please login.' });
      }

      // GET /api/me
      if (req.method === 'GET' && pathname === '/api/me') {
        return sendJson(res, 200, {
          user: { username: authUser.username, role: authUser.role }
        });
      }

      // POST /api/logout
      if (req.method === 'POST' && pathname === '/api/logout') {
        const token = req.headers.authorization.match(/^Bearer\s+(.+)$/i)[1];
        sessions.delete(token);
        return sendJson(res, 200, { success: true });
      }

      // GET /api/doctors
      if (req.method === 'GET' && pathname === '/api/doctors') {
        const doctors = db.prepare('SELECT id, name, specialization, fee FROM doctors ORDER BY name').all();
        return sendJson(res, 200, { doctors });
      }

      // GET /api/patients
      if (req.method === 'GET' && pathname === '/api/patients') {
        const patients = db.prepare('SELECT id, name, age, gender, phone FROM patients ORDER BY name').all();
        return sendJson(res, 200, { patients });
      }

      // POST /api/patients
      if (req.method === 'POST' && pathname === '/api/patients') {
        const { name, age, gender, phone } = await parseJsonBody(req);
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 60) {
          return sendJson(res, 400, { error: 'Name is required and must be 60 characters or fewer.' });
        }
        const ageNum = Number(age);
        if ((typeof age !== 'number' && typeof age !== 'string')
            || String(age).trim() === ''
            || !Number.isInteger(ageNum) || ageNum < 0 || ageNum > 150) {
          return sendJson(res, 400, { error: 'Age must be a whole number between 0 and 150.' });
        }
        if (!['Male', 'Female', 'Other'].includes(gender)) {
          return sendJson(res, 400, { error: 'Select a valid gender.' });
        }
        if (typeof phone !== 'string' || !/^\d{10}$/.test(phone.trim())) {
          return sendJson(res, 400, { error: 'Phone must be exactly 10 digits.' });
        }

        const stmt = db.prepare('INSERT INTO patients (name, age, gender, phone) VALUES (?, ?, ?, ?)');
        const result = stmt.run(name.trim(), ageNum, gender, phone.trim());
        return sendJson(res, 201, {
          success: true,
          patient: {
            id: Number(result.lastInsertRowid),
            name: name.trim(),
            age: ageNum,
            gender,
            phone: phone.trim()
          }
        });
      }

      // GET /api/appointments
      if (req.method === 'GET' && pathname === '/api/appointments') {
        const keyword = urlObj.searchParams.get('search') || '';
        const status = urlObj.searchParams.get('status') || 'ALL';
        if (!['ALL', 'SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(status)) {
          return sendJson(res, 400, { error: 'Invalid appointment status filter.' });
        }

        const sql = `
          SELECT a.id, p.name AS patient, d.name AS doctor, a.appt_date AS date,
                 a.appt_time AS time, a.reason, a.status, d.fee
          FROM appointments a
          JOIN patients p ON a.patient_id = p.id
          JOIN doctors  d ON a.doctor_id  = d.id
          WHERE (p.name LIKE ? OR d.name LIKE ?)
            AND (? = 'ALL' OR a.status = ?)
          ORDER BY a.appt_date, a.appt_time
        `;
        const like = `%${keyword}%`;
        const appts = db.prepare(sql).all(like, like, status, status);
        return sendJson(res, 200, { appointments: appts });
      }

      // POST /api/appointments
      if (req.method === 'POST' && pathname === '/api/appointments') {
        const { patientId, doctorId, date, time, reason } = await parseJsonBody(req);
        if (!Number.isSafeInteger(patientId) || patientId < 1
            || !Number.isSafeInteger(doctorId) || doctorId < 1
            || typeof date !== 'string' || typeof time !== 'string') {
          return sendJson(res, 400, { error: 'Please select patient, doctor, date and time.' });
        }

        const formattedTime = time.trim();
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(formattedTime)) {
          return sendJson(res, 400, { error: 'Time must be in HH:mm format, e.g. 09:30' });
        }
        if (!isValidDate(date)) {
          return sendJson(res, 400, { error: 'Date must be a valid date in YYYY-MM-DD format.' });
        }
        if (date < getUtcDateString()) {
          return sendJson(res, 400, { error: 'Date cannot be in the past.' });
        }
        if (reason !== undefined && (typeof reason !== 'string' || reason.trim().length > 120)) {
          return sendJson(res, 400, { error: 'Reason must be 120 characters or fewer.' });
        }

        // Check if doctor slot is already occupied
        const existing = db.prepare('SELECT id FROM appointments WHERE doctor_id = ? AND appt_date = ? AND appt_time = ?')
          .get(doctorId, date, formattedTime);
        if (existing) {
          return sendJson(res, 409, { error: 'That doctor already has an appointment at this date and time.' });
        }

        try {
          const insertStmt = db.prepare('INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status) VALUES (?, ?, ?, ?, ?, ?)');
          const result = insertStmt.run(patientId, doctorId, date, formattedTime, (reason || '').trim(), 'SCHEDULED');
          return sendJson(res, 201, { success: true, id: Number(result.lastInsertRowid) });
        } catch (dbErr) {
          if (dbErr.code === 'ERR_SQLITE_ERROR' && dbErr.message.includes('UNIQUE')) {
            return sendJson(res, 409, { error: 'That doctor already has an appointment at this date and time.' });
          }
          throw dbErr;
        }
      }

      // PATCH /api/appointments/:id/status
      const patchMatch = pathname.match(/^\/api\/appointments\/(\d+)\/status$/);
      if (req.method === 'PATCH' && patchMatch) {
        const id = parseInt(patchMatch[1], 10);
        const { status } = await parseJsonBody(req);
        if (!['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(status)) {
          return sendJson(res, 400, { error: 'Invalid appointment status.' });
        }
        const stmt = db.prepare('UPDATE appointments SET status = ? WHERE id = ?');
        const result = stmt.run(status, id);
        if (result.changes === 0) {
          return sendJson(res, 404, { error: 'Appointment not found.' });
        }
        return sendJson(res, 200, { success: true });
      }

      // DELETE /api/appointments/:id
      const deleteMatch = pathname.match(/^\/api\/appointments\/(\d+)$/);
      if (req.method === 'DELETE' && deleteMatch) {
        if (authUser.role !== 'ADMIN') {
          return sendJson(res, 403, { error: 'Access denied: Only Admins can delete appointments.' });
        }
        const id = parseInt(deleteMatch[1], 10);
        const result = db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
        if (result.changes === 0) {
          return sendJson(res, 404, { error: 'Appointment not found.' });
        }
        return sendJson(res, 200, { success: true });
      }

      // GET /api/dashboard (Admin only)
      if (req.method === 'GET' && pathname === '/api/dashboard') {
        if (authUser.role !== 'ADMIN') {
          return sendJson(res, 403, { error: 'Access denied: Dashboard is for Admin only.' });
        }

        const countsRows = db.prepare('SELECT status, COUNT(*) AS cnt FROM appointments GROUP BY status').all();
        const counts = { SCHEDULED: 0, COMPLETED: 0, CANCELLED: 0 };
        for (const r of countsRows) counts[r.status] = r.cnt;
        const total = counts.SCHEDULED + counts.COMPLETED + counts.CANCELLED;

        const revRow = db.prepare(`
          SELECT COALESCE(SUM(d.fee), 0) AS total
          FROM appointments a
          JOIN doctors d ON a.doctor_id = d.id
          WHERE a.status = 'COMPLETED'
        `).get();
        const revenue = revRow ? revRow.total : 0;

        const doctorStats = db.prepare(`
          SELECT d.name, COUNT(a.id) AS count
          FROM doctors d
          LEFT JOIN appointments a ON a.doctor_id = d.id
          GROUP BY d.id, d.name
          ORDER BY count DESC, d.name ASC
        `).all();

        return sendJson(res, 200, {
          total,
          scheduled: counts.SCHEDULED,
          completed: counts.COMPLETED,
          cancelled: counts.CANCELLED,
          revenue,
          perDoctor: doctorStats
        });
      }

      return sendJson(res, 404, { error: 'API route not found' });
    } catch (err) {
      console.error('Server error:', err);
      const statusCode = Number.isInteger(err.statusCode) ? err.statusCode : 500;
      const message = statusCode === 500 ? 'Internal server error' : err.message;
      return sendJson(res, statusCode, { error: message });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Invalid URL path');
  }
  if (decodedPath.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Invalid URL path');
  }

  const filePath = path.resolve(PUBLIC_DIR, `.${decodedPath === '/' ? '/index.html' : decodedPath}`);
  const relativePath = path.relative(PUBLIC_DIR, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('File not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, content) => {
      if (readErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('File not found');
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(req.method === 'HEAD' ? undefined : content);
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================================`);
  console.log(` Clinic Appointment Manager Web Server Running!`);
  console.log(` Local URL: http://localhost:${PORT}`);
  console.log(` Network:   http://127.0.0.1:${PORT}`);
  console.log(`====================================================`);
});
