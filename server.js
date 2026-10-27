const express = require("express");
const cors = require("cors");
const path = require("path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const db = require("./db/database");

const app = express();
const scryptAsync = promisify(crypto.scrypt);

// ==========================================
// Security & Configuration Constants
// ==========================================
const PORT = 3000;
const TRUSTED_ORIGIN = process.env.APP_ORIGIN || "http://localhost:3000";
const COOKIE_NAME = "pm_session";
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// OWASP-recommended scrypt parameters
const SCRYPT_N = 65536; // CPU/memory cost
const SCRYPT_R = 8;     // Block size
const SCRYPT_P = 2;     // Parallelization
const SCRYPT_KEYLEN = 64; // Derived key length in bytes
const SCRYPT_MAXMEM = 128 * 1024 * 1024; // 128 MiB headroom for ~64 MiB scrypt memory on Windows

const ALLOWED_CATEGORIES = ["Web", "Mobile", "AI/ML", "IoT", "Hardware", "Other"];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ==========================================
// In-Memory Login Throttling (Rate Limiter)
// ==========================================
// Note: This in-memory limiter tracks failed login attempts by key (IP + email).
// In accordance with requirements, it resets whenever the Node.js server restarts.
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15-minute window
const MAX_FAILED_ATTEMPTS = 5;

function getThrottleKey(req, email) {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const cleanEmail = (email || "").trim().toLowerCase();
  return `${ip}:${cleanEmail}`;
}

function isLoginThrottled(key) {
  const now = Date.now();
  const attempts = loginAttempts.get(key) || [];
  const activeAttempts = attempts.filter((ts) => now - ts < LOGIN_WINDOW_MS);
  loginAttempts.set(key, activeAttempts);
  return activeAttempts.length >= MAX_FAILED_ATTEMPTS;
}

function recordFailedLogin(key) {
  const now = Date.now();
  const attempts = loginAttempts.get(key) || [];
  const activeAttempts = attempts.filter((ts) => now - ts < LOGIN_WINDOW_MS);
  activeAttempts.push(now);
  loginAttempts.set(key, activeAttempts);
}

function clearLoginThrottle(key) {
  loginAttempts.delete(key);
}

// Periodic cleanup of expired throttle records to prevent memory growth (unref'd so it won't hold process)
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of loginAttempts.entries()) {
    const active = timestamps.filter((ts) => now - ts < LOGIN_WINDOW_MS);
    if (active.length === 0) {
      loginAttempts.delete(key);
    } else {
      loginAttempts.set(key, active);
    }
  }
}, LOGIN_WINDOW_MS).unref();

// Periodic cleanup of expired sessions from SQLite (runs once every hour)
// Uses julianday() for reliable date-time comparison against stored ISO timestamps
setInterval(() => {
  try {
    db.prepare("DELETE FROM sessions WHERE julianday(expires_at) <= julianday('now')").run();
  } catch (err) {
    // Silent catch for periodic maintenance
  }
}, 60 * 60 * 1000).unref();

// ==========================================
// Helper Functions: Cookies & Tokens
// ==========================================

// Parse cookies safely without third-party dependencies
function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  const cookies = {};
  const pairs = header.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx !== -1) {
      const key = pair.substring(0, idx).trim();
      const val = pair.substring(idx + 1).trim();
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

// Compute SHA-256 hash of raw session token for database storage
function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

// Set secure session cookie on response
function setSessionCookie(res, rawToken) {
  res.cookie(COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_LIFETIME_MS,
    secure: process.env.NODE_ENV === "production"
  });
}

// Clear session cookie on logout
function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production"
  });
}

// ==========================================
// Helper Functions: Validation & DB
// ==========================================

// Execute database operations inside an atomic transaction
function runTransaction(callback) {
  db.exec("BEGIN");
  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Validate registration payload according to security policy
function validateRegistrationData(data) {
  const { full_name, email, student_index, password } = data || {};

  if (!full_name || typeof full_name !== "string" || full_name.trim().length < 2) {
    return "Full name is required and must be at least 2 characters long.";
  }
  if (full_name.trim().length > 100) {
    return "Full name cannot exceed 100 characters.";
  }

  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
    return "A valid university email address is required.";
  }
  if (email.trim().length > 100) {
    return "Email address cannot exceed 100 characters.";
  }

  if (!student_index || typeof student_index !== "string" || student_index.trim().length < 3) {
    return "Student index number is required and must be at least 3 characters long.";
  }
  if (student_index.trim().length > 30) {
    return "Student index number cannot exceed 30 characters.";
  }

  // Documented Password Policy: Minimum 8 characters, maximum 128 characters
  if (!password || typeof password !== "string") {
    return "Password is required.";
  }
  if (password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (password.length > 128) {
    return "Password cannot exceed 128 characters.";
  }

  return null;
}

// Parse skill inputs from array or comma-separated string
function parseSkills(skillsInput) {
  if (!skillsInput) return [];
  if (Array.isArray(skillsInput)) {
    return skillsInput
      .map((s) => String(s).trim())
      .filter((s) => s.length > 0 && s.length <= 50);
  }
  if (typeof skillsInput === "string") {
    return skillsInput
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 50);
  }
  return [];
}

// Server-side project data validation helper
function validateProjectData(data, isUpdate = false) {
  const { title, description, category, team_size, contact_email, status } = data || {};

  if (!isUpdate || title !== undefined) {
    if (!title || typeof title !== "string" || title.trim().length < 3) {
      return "Project title is required and must be at least 3 characters long.";
    }
    if (title.trim().length > 100) {
      return "Project title cannot exceed 100 characters.";
    }
  }

  if (!isUpdate || description !== undefined) {
    if (!description || typeof description !== "string" || description.trim().length < 10) {
      return "Project description is required and must be at least 10 characters long.";
    }
  }

  if (!isUpdate || category !== undefined) {
    if (!category || !ALLOWED_CATEGORIES.includes(category)) {
      return `Category must be one of: ${ALLOWED_CATEGORIES.join(", ")}.`;
    }
  }

  if (!isUpdate || team_size !== undefined) {
    const size = Number(team_size);
    if (!Number.isInteger(size) || size < 1 || size > 20) {
      return "Team size must be an integer between 1 and 20.";
    }
  }

  if (!isUpdate || contact_email !== undefined) {
    if (!contact_email || typeof contact_email !== "string" || !EMAIL_REGEX.test(contact_email.trim())) {
      return "A valid contact email address is required.";
    }
  }

  if (status !== undefined) {
    if (status !== "Open" && status !== "Closed") {
      return "Status must be either 'Open' or 'Closed'.";
    }
  }

  return null; // Valid
}

// Helper to fetch skills for a single project ID
function getSkillsForProject(projectId) {
  return db
    .prepare("SELECT skill_name FROM project_skills WHERE project_id = ? ORDER BY id ASC")
    .all(projectId)
    .map((row) => row.skill_name);
}

// ==========================================
// Global Middleware Setup
// ==========================================

// Restrict CORS to trusted application origin with credentials (no permissive wildcard CORS)
app.use(
  cors({
    origin: TRUSTED_ORIGIN,
    credentials: true
  })
);

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// CSRF & Origin Protection Middleware:
// Validates Origin/Referer against TRUSTED_ORIGIN for state-changing requests (POST, PUT, PATCH, DELETE)
app.use((req, res, next) => {
  const isStateChanging = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  if (!isStateChanging) {
    return next();
  }

  const origin = req.headers.origin;
  if (origin) {
    if (origin !== TRUSTED_ORIGIN) {
      return res.status(403).json({ error: "Forbidden: Untrusted request origin." });
    }
    return next();
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (refererOrigin !== TRUSTED_ORIGIN) {
        return res.status(403).json({ error: "Forbidden: Untrusted request referer." });
      }
      return next();
    } catch {
      return res.status(403).json({ error: "Forbidden: Invalid request referer." });
    }
  }

  // Reject state-changing requests lacking both Origin and Referer
  return res.status(403).json({ error: "Forbidden: Missing Origin and Referer headers." });
});

// Authentication Middleware:
// Populates req.user if a valid, non-expired session token is present in cookies
app.use((req, res, next) => {
  req.user = null;
  const cookies = parseCookies(req);
  const rawToken = cookies[COOKIE_NAME];

  if (!rawToken || typeof rawToken !== "string") {
    return next();
  }

  const tokenHash = hashSessionToken(rawToken);

  try {
    const row = db
      .prepare(`
        SELECT s.id AS session_id, s.expires_at,
               u.id, u.full_name, u.email, u.student_index, u.created_at
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.id = ?
      `)
      .get(tokenHash);

    if (!row) {
      return next();
    }

    // Verify session expiry on every authenticated request
    const expiresAt = new Date(row.expires_at).getTime();
    if (isNaN(expiresAt) || Date.now() >= expiresAt) {
      // Clean up expired session from database
      try {
        db.prepare("DELETE FROM sessions WHERE id = ?").run(tokenHash);
      } catch (cleanupErr) {
        // Silent catch for cleanup
      }
      return next();
    }

    req.user = {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      student_index: row.student_index,
      created_at: row.created_at
    };
    req.sessionId = row.session_id;
  } catch (error) {
    console.error("Session authentication error:", error.message);
  }

  next();
});

// Guard middleware for endpoints requiring an authenticated user
function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required." });
  }
  next();
}

// ==========================================
// Authentication Endpoints
// ==========================================

// 1. POST /api/auth/register - Register a new university student account
// Atomic: Hashing happens asynchronously outside transaction; user & session insertion happen in one atomic transaction.
app.post("/api/auth/register", async (req, res) => {
  try {
    const validationError = validateRegistrationData(req.body);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const { full_name, email, student_index, password } = req.body;
    const cleanFullName = full_name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanStudentIndex = student_index.trim();

    // Check uniqueness before hashing to provide clear, friendly messages
    const existingEmail = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: "An account with this university email address already exists." });
    }

    const existingIndex = db.prepare("SELECT id FROM users WHERE student_index = ?").get(cleanStudentIndex);
    if (existingIndex) {
      return res.status(409).json({ error: "An account with this student index number already exists." });
    }

    // Generate unique per-user cryptographically random salt (16 bytes = 128-bit entropy)
    const salt = crypto.randomBytes(16).toString("hex");

    // Asynchronously derive password hash using OWASP scrypt parameters (OUTSIDE transaction)
    const derivedKey = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: SCRYPT_MAXMEM
    });
    const passwordHash = derivedKey.toString("hex");

    // Prepare session parameters prior to transaction
    const rawToken = crypto.randomBytes(32).toString("hex");
    const sessionHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS).toISOString();

    let createdUser;

    // Atomic transaction: Insert user AND initial session together. If either fails, both are rolled back.
    try {
      createdUser = runTransaction(() => {
        const insertUser = db.prepare(`
          INSERT INTO users (full_name, email, student_index, password_hash, password_salt, password_n, password_r, password_p)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const userResult = insertUser.run(
          cleanFullName,
          cleanEmail,
          cleanStudentIndex,
          passwordHash,
          salt,
          SCRYPT_N,
          SCRYPT_R,
          SCRYPT_P
        );
        const newUserId = Number(userResult.lastInsertRowid);

        const insertSession = db.prepare(`
          INSERT INTO sessions (id, user_id, expires_at)
          VALUES (?, ?, ?)
        `);
        insertSession.run(sessionHash, newUserId, expiresAt);

        return db
          .prepare("SELECT id, full_name, email, student_index, created_at FROM users WHERE id = ?")
          .get(newUserId);
      });
    } catch (txErr) {
      if (txErr.message && /unique constraint/i.test(txErr.message)) {
        if (/users\.email/i.test(txErr.message)) {
          return res.status(409).json({ error: "An account with this university email address already exists." });
        }
        if (/users\.student_index/i.test(txErr.message)) {
          return res.status(409).json({ error: "An account with this student index number already exists." });
        }
        return res.status(409).json({ error: "An account with this email or student index already exists." });
      }
      throw txErr;
    }

    // Set cookie and return success ONLY after transaction commits successfully
    setSessionCookie(res, rawToken);

    res.status(201).json({
      message: "Registration successful.",
      user: {
        id: createdUser.id,
        full_name: createdUser.full_name,
        email: createdUser.email,
        student_index: createdUser.student_index,
        created_at: createdUser.created_at
      }
    });
  } catch (error) {
    console.error("POST /api/auth/register error:", error);
    res.status(500).json({ error: "An unexpected error occurred during registration." });
  }
});

// 2. POST /api/auth/login - Authenticate user credentials & issue rotated session
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const cleanEmail = email.trim().toLowerCase();
    const throttleKey = getThrottleKey(req, cleanEmail);

    // In-memory rate limiting check (5 attempts per IP + email key per 15 mins)
    if (isLoginThrottled(throttleKey)) {
      return res.status(429).json({
        error: "Too many failed login attempts. Please try again after 15 minutes."
      });
    }

    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(cleanEmail);

    if (!user) {
      recordFailedLogin(throttleKey);
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Verify password using the user's stored salt and scrypt algorithm parameters
    let isPasswordValid = false;
    try {
      const derivedKey = await scryptAsync(password, user.password_salt, SCRYPT_KEYLEN, {
        N: user.password_n,
        r: user.password_r,
        p: user.password_p,
        maxmem: SCRYPT_MAXMEM
      });
      const storedHashBuffer = Buffer.from(user.password_hash, "hex");

      if (derivedKey.length === storedHashBuffer.length && crypto.timingSafeEqual(derivedKey, storedHashBuffer)) {
        isPasswordValid = true;
      }
    } catch (cryptoErr) {
      console.error("Password verification error:", cryptoErr.message);
    }

    if (!isPasswordValid) {
      recordFailedLogin(throttleKey);
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Successful login: clear login throttle record
    clearLoginThrottle(throttleKey);

    // Session Fixation Prevention: revoke presented previous session on this browser if valid
    const cookies = parseCookies(req);
    if (cookies[COOKIE_NAME]) {
      const oldTokenHash = hashSessionToken(cookies[COOKIE_NAME]);
      try {
        db.prepare("DELETE FROM sessions WHERE id = ?").run(oldTokenHash);
      } catch (revokeErr) {
        // Stale session cleanup ignore
      }
    }

    // Issue a fresh, rotated 256-bit cryptographically random session token
    const rawToken = crypto.randomBytes(32).toString("hex");
    const sessionHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, expires_at)
      VALUES (?, ?, ?)
    `).run(sessionHash, user.id, expiresAt);

    setSessionCookie(res, rawToken);

    res.json({
      message: "Login successful.",
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        student_index: user.student_index,
        created_at: user.created_at
      }
    });
  } catch (error) {
    console.error("POST /api/auth/login error:", error);
    res.status(500).json({ error: "An unexpected error occurred during login." });
  }
});

// 3. GET /api/auth/me - Return authenticated user profile or unauthenticated state
app.get("/api/auth/me", (req, res) => {
  if (!req.user) {
    return res.json({ authenticated: false, user: null });
  }

  res.json({
    authenticated: true,
    user: {
      id: req.user.id,
      full_name: req.user.full_name,
      email: req.user.email,
      student_index: req.user.student_index,
      created_at: req.user.created_at
    }
  });
});

// 4. POST /api/auth/logout - Revoke session and clear session cookie
app.post("/api/auth/logout", (req, res) => {
  const cookies = parseCookies(req);
  const rawToken = cookies[COOKIE_NAME];

  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    try {
      db.prepare("DELETE FROM sessions WHERE id = ?").run(tokenHash);
    } catch (err) {
      console.error("Session revocation error:", err.message);
    }
  }

  clearSessionCookie(res);
  res.json({ message: "Logged out successfully." });
});

// ==========================================
// REST API Endpoints: Projects & Skills
// ==========================================

// 1. GET /api/projects - List all projects (public; supports search, filter, and includes owner_name)
app.get("/api/projects", (req, res) => {
  try {
    const { search, category, status } = req.query;

    let query = `
      SELECT DISTINCT p.*, u.full_name AS owner_name
      FROM projects p
      LEFT JOIN users u ON p.owner_id = u.id
      LEFT JOIN project_skills s ON p.id = s.project_id
      WHERE 1=1
    `;
    const params = [];

    if (category && category !== "All") {
      query += " AND p.category = ?";
      params.push(category);
    }

    if (status && status !== "All") {
      query += " AND p.status = ?";
      params.push(status);
    }

    if (search && search.trim() !== "") {
      query += " AND (p.title LIKE ? OR p.description LIKE ? OR s.skill_name LIKE ?)";
      const pattern = `%${search.trim()}%`;
      params.push(pattern, pattern, pattern);
    }

    query += " ORDER BY p.created_at DESC, p.id DESC";

    const projects = db.prepare(query).all(...params);

    // Fetch skills mapping for all projects in one efficient query
    const allSkills = db.prepare("SELECT project_id, skill_name FROM project_skills ORDER BY id ASC").all();
    const skillsMap = {};
    for (const row of allSkills) {
      if (!skillsMap[row.project_id]) {
        skillsMap[row.project_id] = [];
      }
      skillsMap[row.project_id].push(row.skill_name);
    }

    const projectsWithSkills = projects.map((project) => ({
      ...project,
      skills: skillsMap[project.id] || []
    }));

    res.json(projectsWithSkills);
  } catch (error) {
    console.error("GET /api/projects error:", error);
    res.status(500).json({ error: "Failed to retrieve projects." });
  }
});

// 2. GET /api/projects/:id - Retrieve a single project by ID (public; includes owner_name & skills)
app.get("/api/projects/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid project ID." });
    }

    const project = db
      .prepare(`
        SELECT p.*, u.full_name AS owner_name
        FROM projects p
        LEFT JOIN users u ON p.owner_id = u.id
        WHERE p.id = ?
      `)
      .get(id);

    if (!project) {
      return res.status(404).json({ error: "Project not found." });
    }

    project.skills = getSkillsForProject(id);
    res.json(project);
  } catch (error) {
    console.error(`GET /api/projects/${req.params.id} error:`, error);
    res.status(500).json({ error: "Failed to retrieve project." });
  }
});

// 3. POST /api/projects - Create a new project (requires authentication; sets owner_id to session user)
app.post("/api/projects", requireAuth, (req, res) => {
  try {
    const validationError = validateProjectData(req.body, false);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const { title, description, category, team_size, contact_email, status, skills } = req.body;
    const cleanSkills = parseSkills(skills);

    const newProjectId = runTransaction(() => {
      const insertProject = db.prepare(`
        INSERT INTO projects (title, description, category, team_size, contact_email, status, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const info = insertProject.run(
        title.trim(),
        description.trim(),
        category,
        Number(team_size),
        contact_email.trim().toLowerCase(),
        status || "Open",
        req.user.id
      );

      const projectId = Number(info.lastInsertRowid);

      if (cleanSkills.length > 0) {
        const insertSkill = db.prepare("INSERT INTO project_skills (project_id, skill_name) VALUES (?, ?)");
        for (const skill of cleanSkills) {
          insertSkill.run(projectId, skill);
        }
      }

      return projectId;
    });

    const createdProject = db
      .prepare(`
        SELECT p.*, u.full_name AS owner_name
        FROM projects p
        LEFT JOIN users u ON p.owner_id = u.id
        WHERE p.id = ?
      `)
      .get(newProjectId);

    createdProject.skills = getSkillsForProject(newProjectId);

    res.status(201).json(createdProject);
  } catch (error) {
    console.error("POST /api/projects error:", error);
    res.status(500).json({ error: "Failed to create project." });
  }
});

// 4. PUT /api/projects/:id - Update an existing project (requires authentication; only project owner permitted)
app.put("/api/projects/:id", requireAuth, (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid project ID." });
    }

    const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    if (!existing) {
      return res.status(404).json({ error: "Project not found." });
    }

    // Authorization checks:
    // 1. Existing legacy projects with owner_id = NULL are immutable community projects
    if (existing.owner_id === null || existing.owner_id === undefined) {
      return res.status(403).json({ error: "Community projects cannot be modified." });
    }

    // 2. Only the authenticated owner is authorized to update their project
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: "You are not authorized to edit this project." });
    }

    const validationError = validateProjectData(req.body, true);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const {
      title = existing.title,
      description = existing.description,
      category = existing.category,
      team_size = existing.team_size,
      contact_email = existing.contact_email,
      status = existing.status,
      skills
    } = req.body;

    runTransaction(() => {
      const updateProject = db.prepare(`
        UPDATE projects
        SET title = ?, description = ?, category = ?, team_size = ?, contact_email = ?, status = ?
        WHERE id = ?
      `);

      updateProject.run(
        title.trim(),
        description.trim(),
        category,
        Number(team_size),
        contact_email.trim().toLowerCase(),
        status,
        id
      );

      // If skills array was provided, replace related project_skills records
      if (skills !== undefined) {
        const cleanSkills = parseSkills(skills);
        db.prepare("DELETE FROM project_skills WHERE project_id = ?").run(id);

        if (cleanSkills.length > 0) {
          const insertSkill = db.prepare("INSERT INTO project_skills (project_id, skill_name) VALUES (?, ?)");
          for (const skill of cleanSkills) {
            insertSkill.run(id, skill);
          }
        }
      }
    });

    const updatedProject = db
      .prepare(`
        SELECT p.*, u.full_name AS owner_name
        FROM projects p
        LEFT JOIN users u ON p.owner_id = u.id
        WHERE p.id = ?
      `)
      .get(id);

    updatedProject.skills = getSkillsForProject(id);

    res.json(updatedProject);
  } catch (error) {
    console.error(`PUT /api/projects/${req.params.id} error:`, error);
    res.status(500).json({ error: "Failed to update project." });
  }
});

// 5. DELETE /api/projects/:id - Delete a project safely (requires authentication; only project owner permitted)
app.delete("/api/projects/:id", requireAuth, (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid project ID." });
    }

    const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    if (!existing) {
      return res.status(404).json({ error: "Project not found." });
    }

    // Authorization checks:
    // 1. Legacy projects with owner_id = NULL are immutable community projects
    if (existing.owner_id === null || existing.owner_id === undefined) {
      return res.status(403).json({ error: "Community projects cannot be deleted." });
    }

    // 2. Only the authenticated owner is authorized to delete their project
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: "You are not authorized to delete this project." });
    }

    // Foreign key CASCADE deletes child skills in project_skills automatically
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);

    res.json({ message: "Project deleted successfully.", id });
  } catch (error) {
    console.error(`DELETE /api/projects/${req.params.id} error:`, error);
    res.status(500).json({ error: "Failed to delete project." });
  }
});

// ==========================================
// Start Server
// ==========================================
app.listen(PORT, () => {
  console.log(`ProjectMatch server is running at http://localhost:${PORT}`);
});
