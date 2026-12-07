const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_DIR = path.join(__dirname, "frontend");
const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "medcert.db");
const SESSION_COOKIE = "medcert_session";
const SESSION_DAYS = 7;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'issuer', 'user')),
    approved INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS certificates (
    id TEXT PRIMARY KEY,
    patient_name TEXT NOT NULL,
    cert_type TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    hash TEXT NOT NULL,
    tx_hash TEXT,
    revoke_tx_hash TEXT,
    issuer_wallet TEXT,
    issued_by_user_id INTEGER REFERENCES users(id),
    recipient_user_id INTEGER REFERENCES users(id),
    recipient_email TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'revoked')),
    issued_at TEXT NOT NULL DEFAULT (datetime('now')),
    revoked_at TEXT
  );
`);

// Safely migrate existing users table if it was created before admin/approved support
const usersSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql || "";
if (!usersSchema.includes("'admin'") || !usersSchema.includes("approved")) {
  db.exec(`
    PRAGMA foreign_keys = OFF;
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'issuer', 'user')),
      approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO users_new (id, name, email, password_hash, role, approved, created_at)
      SELECT id, name, email, password_hash, role, 1, created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    PRAGMA foreign_keys = ON;
  `);
}

// Seed default Super Admin account if not present
const existingAdmin = db.prepare("SELECT id FROM users WHERE email = ?").get("admin@medcert.com");
if (!existingAdmin) {
  const adminHash = bcrypt.hashSync("admin123", 10);
  db.prepare("INSERT INTO users (name, email, password_hash, role, approved) VALUES (?, ?, ?, 'admin', 1)")
    .run("Super Admin", "admin@medcert.com", adminHash);
}

const app = express();
app.use(express.json({ limit: "1mb" }));

function parseCookies(header = "") {
  const cookies = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return cookies;
}

function setSessionCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").run(token, userId, expiresAt);
  return token;
}

function attachUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.user = null;
  if (token) {
    const row = db.prepare(`
      SELECT u.id, u.name, u.email, u.role, u.approved, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `).get(token);
    if (row && row.approved === 1 && new Date(row.expires_at) > new Date()) {
      req.user = { id: row.id, name: row.name, email: row.email, role: row.role };
      req.sessionToken = token;
    } else if (row) {
      db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please log in to continue." });
  next();
}

function requireIssuer(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please log in to continue." });
  if (req.user.role !== "issuer") return res.status(403).json({ error: "Access denied. Issuer role required." });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please log in to continue." });
  if (req.user.role !== "admin") return res.status(403).json({ error: "Access denied. Super Admin role required." });
  next();
}

app.use(attachUser);

// --- Auth API ---
app.post("/api/auth/signup", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const role = req.body.role === "issuer" ? "issuer" : req.body.role === "user" ? "user" : null;

    if (!name || name.length < 2) return res.status(400).json({ error: "Full name must be at least 2 characters." });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Please enter a valid email address." });
    if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." });
    if (!role) return res.status(400).json({ error: "Role must be either 'issuer' or 'user'." });

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) return res.status(409).json({ error: "An account with this email already exists." });

    const passwordHash = await bcrypt.hash(password, 10);
    const approved = role === "issuer" ? 0 : 1;
    const result = db.prepare("INSERT INTO users (name, email, password_hash, role, approved) VALUES (?, ?, ?, ?, ?)").run(name, email, passwordHash, role, approved);
    const userId = Number(result.lastInsertRowid);

    // Link any previously issued certificates matching this email to the new user
    db.prepare("UPDATE certificates SET recipient_user_id = ? WHERE recipient_user_id IS NULL AND LOWER(recipient_email) = ?").run(userId, email);

    if (role === "issuer") {
      return res.status(201).json({
        pendingApproval: true,
        message: "Issuer account created! A Super Admin must approve your account before you can log in.",
      });
    }

    const token = createSession(userId);
    setSessionCookie(res, token);
    res.status(201).json({ user: { id: userId, name, email, role } });
  } catch (err) {
    res.status(500).json({ error: "Failed to create account." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!email || !password) return res.status(400).json({ error: "Email and password are required." });

    const user = db.prepare("SELECT id, name, email, password_hash, role, approved FROM users WHERE email = ?").get(email);
    if (!user) return res.status(401).json({ error: "Invalid email or password." });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: "Invalid email or password." });

    if (user.approved !== 1) {
      return res.status(403).json({ error: "Your Issuer account is pending Super Admin approval." });
    }

    const token = createSession(user.id);
    setSessionCookie(res, token);
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    res.status(500).json({ error: "Login failed." });
  }
});

app.post("/api/auth/logout", (req, res) => {
  if (req.sessionToken) db.prepare("DELETE FROM sessions WHERE token = ?").run(req.sessionToken);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  res.json({ user: req.user });
});

// --- Admin API (Super Admin approves/revokes Issuer accounts) ---
app.get("/api/admin/issuers", requireAdmin, (_req, res) => {
  const issuers = db.prepare("SELECT id, name, email, approved, created_at FROM users WHERE role = 'issuer' ORDER BY approved ASC, created_at DESC").all();
  res.json({ issuers });
});

app.patch("/api/admin/issuers/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const approved = req.body.approved ? 1 : 0;
  const info = db.prepare("UPDATE users SET approved = ? WHERE id = ? AND role = 'issuer'").run(approved, id);
  if (!info.changes) return res.status(404).json({ error: "Issuer account not found." });
  if (!approved) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  res.json({ ok: true, id, approved });
});

// --- Users API (for Issuer to assign certificates to registered Users) ---
app.get("/api/users", requireIssuer, (_req, res) => {
  const users = db.prepare("SELECT id, name, email, created_at FROM users WHERE role = 'user' ORDER BY name ASC").all();
  res.json({ users });
});

// --- Certificates API ---
app.post("/api/certificates", requireIssuer, (req, res) => {
  try {
    const id = String(req.body.id || "").trim().toUpperCase();
    const patient = String(req.body.patient || "").trim();
    const type = String(req.body.type || "").trim();
    const issueDate = String(req.body.issueDate || "").trim();
    const expiryDate = String(req.body.expiryDate || "").trim();
    const hash = String(req.body.hash || "").trim();
    const txHash = req.body.txHash ? String(req.body.txHash) : null;
    const issuerWallet = req.body.issuer ? String(req.body.issuer) : null;
    let recipientEmail = req.body.recipientEmail ? String(req.body.recipientEmail).trim().toLowerCase() : null;
    let recipientUserId = req.body.recipientUserId ? Number(req.body.recipientUserId) : null;

    if (!id || !patient || !type || !issueDate || !expiryDate || !hash) {
      return res.status(400).json({ error: "Missing required certificate fields." });
    }

    if (recipientUserId) {
      const target = db.prepare("SELECT id, email FROM users WHERE id = ? AND role = 'user'").get(recipientUserId);
      if (target) recipientEmail = target.email;
      else recipientUserId = null;
    } else if (recipientEmail) {
      const target = db.prepare("SELECT id FROM users WHERE email = ?").get(recipientEmail);
      if (target) recipientUserId = target.id;
    } else {
      const byName = db.prepare("SELECT id, email FROM users WHERE role = 'user' AND LOWER(name) = LOWER(?)").get(patient);
      if (byName) {
        recipientUserId = byName.id;
        recipientEmail = byName.email;
      }
    }

    db.prepare(`
      INSERT OR REPLACE INTO certificates
        (id, patient_name, cert_type, issue_date, expiry_date, hash, tx_hash, issuer_wallet, issued_by_user_id, recipient_user_id, recipient_email, status, issued_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', datetime('now'))
    `).run(id, patient, type, issueDate, expiryDate, hash, txHash, issuerWallet, req.user.id, recipientUserId, recipientEmail);

    res.status(201).json({ ok: true, id });
  } catch (err) {
    res.status(500).json({ error: "Could not save certificate record." });
  }
});

app.patch("/api/certificates/:id/revoke", requireIssuer, (req, res) => {
  const id = String(req.params.id || "").trim().toUpperCase();
  const revokeTxHash = req.body.revokeTxHash ? String(req.body.revokeTxHash) : null;
  db.prepare(`
    UPDATE certificates
    SET status = 'revoked', revoke_tx_hash = COALESCE(?, revoke_tx_hash), revoked_at = datetime('now')
    WHERE id = ?
  `).run(revokeTxHash, id);
  res.json({ ok: true });
});

app.get("/api/certificates", requireAuth, (req, res) => {
  if (req.user.role === "issuer" || req.user.role === "admin") {
    const rows = db.prepare(`
      SELECT c.*,
             issuer_u.name AS issued_by_name,
             recip_u.name AS recipient_name
      FROM certificates c
      LEFT JOIN users issuer_u ON issuer_u.id = c.issued_by_user_id
      LEFT JOIN users recip_u ON recip_u.id = c.recipient_user_id
      ORDER BY c.issued_at DESC
    `).all();
    return res.json({ certificates: rows });
  }

  // Regular user: only certificates issued to him/her
  const rows = db.prepare(`
    SELECT c.*, issuer_u.name AS issued_by_name
    FROM certificates c
    LEFT JOIN users issuer_u ON issuer_u.id = c.issued_by_user_id
    WHERE c.recipient_user_id = ?
       OR LOWER(COALESCE(c.recipient_email, '')) = LOWER(?)
       OR LOWER(c.patient_name) = LOWER(?)
    ORDER BY c.issued_at DESC
  `).all(req.user.id, req.user.email, req.user.name);
  res.json({ certificates: rows });
});

app.get("/api/certificates/:id", requireAuth, (req, res) => {
  const id = String(req.params.id || "").trim().toUpperCase();
  const row = db.prepare("SELECT * FROM certificates WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "Certificate record not found." });
  res.json({
    certificate: {
      id: row.id,
      patient: row.patient_name,
      type: row.cert_type,
      issueDate: row.issue_date,
      expiryDate: row.expiry_date,
      hash: row.hash,
      txHash: row.tx_hash,
      revokeTxHash: row.revoke_tx_hash,
      issuer: row.issuer_wallet,
      status: row.status,
      issuedAt: row.issued_at,
    },
  });
});

// --- Server-side Page Guards ---
app.get("/admin.html", (req, res, next) => {
  if (!req.user) return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
  if (req.user.role !== "admin") return res.redirect("/verify.html");
  next();
});

app.get(["/issue.html", "/revoke.html"], (req, res, next) => {
  if (!req.user) return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
  if (req.user.role !== "issuer") return res.redirect("/verify.html?denied=issuer");
  next();
});

app.get(["/verify.html", "/history.html"], (req, res, next) => {
  if (!req.user) return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
  next();
});

app.use(express.static(FRONTEND_DIR));

app.get("/", (_req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "index.html"));
});

app.listen(PORT, () => {
  console.log(`MedCert Verify server running at http://localhost:${PORT} (SQLite: ${DB_PATH})`);
});
