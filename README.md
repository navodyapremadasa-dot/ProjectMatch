# ProjectMatch

A university student project discovery and team-building web portal. **ProjectMatch** allows university students to post project vacancies, browse active openings, filter by category and recruitment status, and discover project recommendations based on their technical skills.

> **Academic Note:** This application was developed as a mini-project for **EE4207: Web Application Development**. It demonstrates core full-stack web engineering principles: RESTful API design, persistent relational database storage with foreign key constraints, two-layer validation (client and server), session-based user authentication with password hashing, and a responsive UI using standard browser technologies without external frontend frameworks.

---

## Table of Contents
1. [Core Features](#core-features)
2. [Technology Stack](#technology-stack)
3. [Prerequisites (Windows)](#prerequisites-windows)
4. [Installation & Execution](#installation--execution)
5. [Database Architecture & Constraints](#database-architecture--constraints)
6. [Authentication & Security Architecture](#authentication--security-architecture)
7. [Validation Layers: Database vs. Application](#validation-layers-database-vs-application)
8. [REST API Documentation](#rest-api-documentation)
9. [Skill-Based Recommendation Algorithm](#skill-based-recommendation-algorithm)
10. [Project Folder Structure](#project-folder-structure)
11. [Verification & Testing Guide](#verification--testing-guide)
12. [Known Limitations & Future Scope](#known-limitations--future-scope)
13. [Course Evaluation Information](#course-evaluation-information)

---

## Core Features

* **Project CRUD Operations & Ownership Authorization:**
  * **Create:** Post university project openings with title, description, category, team size, contact email, recruitment status, and required skills (requires an authenticated student account; `owner_id` is automatically bound from the active session).
  * **Read:** View active projects rendered as responsive cards, including metadata, owner attribution, and required skill tags.
  * **Update:** Edit project information or toggle recruitment status via `PUT /api/projects/:id` (strictly restricted to the authenticated project owner; community projects are immutable).
  * **Delete:** Permanently remove projects with a confirmation modal and cascade deletion of associated skills via `DELETE /api/projects/:id` (strictly restricted to the authenticated project owner; community projects cannot be deleted).
* **User Authentication & Session Management:**
  * **Registration:** Sign up with full name, university email, student index number, and password via `POST /api/auth/register`.
  * **Password Security:** Passwords are never stored in plaintext. They are hashed using Node.js `crypto.scrypt` with a cryptographically random 16-byte salt and OWASP-recommended cost parameters ($N=65536, r=8, p=2$).
  * **Session Handling:** Database-backed sessions stored in the `sessions` table. The database stores a SHA-256 hash of the 256-bit random session token, while the client receives the raw token in an `HttpOnly`, `SameSite=Lax` cookie (`pm_session`).
  * **Login & Logout:** Secure authentication with timing-safe hash comparison (`crypto.timingSafeEqual`), session rotation to prevent fixation, and explicit session revocation upon logout.
  * **Ownership Badges:** The UI displays `⭐ Your Project` for projects owned by the signed-in user, `🏛️ Community Project` for open-access seeded projects, and `👤 [Owner Name]` for projects posted by other students.
* **Persistent Relational Database:**
  * Uses SQLite stored locally in `./database.sqlite`. All data persists across server restarts.
  * Four-table normalized schema (`projects`, `project_skills`, `users`, `sessions`) with primary keys, foreign keys (`ON DELETE CASCADE`, `ON DELETE SET NULL`), and check constraints.
* **Search, Filter & Sorting System:**
  * **Live Search:** Searches title, description, or required skill name with a 300ms debounce.
  * **Category Filter:** Filters by *Web, Mobile, AI/ML, IoT, Hardware, or Other* (or *All Categories*).
  * **Status Filter:** Filters by *Open, Closed* (or *All Statuses*).
  * **In-Browser Sorting (6 Modes):**
    1. *Newest first* (default: sorts by `created_at` descending, then `id` descending)
    2. *Oldest first* (sorts by `created_at` ascending, then `id` ascending)
    3. *Title A-Z* (alphabetical sorting via `localeCompare`)
    4. *Title Z-A* (reverse alphabetical sorting via `localeCompare`)
    5. *Team size: smallest first* (sorts by `team_size` ascending)
    6. *Team size: largest first* (sorts by `team_size` descending)
* **Smart Skill Matcher:**
  * Uses temporary user-entered skills in the current browser page session (student skill preferences are not persisted as saved profiles in the database).
  * Normalizes and deduplicates inputs with case-insensitive matching.
  * Calculates an exact match percentage: $\text{round}\left(\frac{\text{matching unique skills}}{\text{total unique required skills}} \times 100\right)$.
  * Ranks projects from highest match to lowest, keeping 0% matches visible at the bottom.
  * Highlights matched skills on project cards with green checkmarks (`✓ Skill`).
  * Projects without required skills display an `"🌟 Open to All Skills"` badge without division by zero.
  * Restores previous sorting when cleared or when the page is reloaded.
* **Two-Layer Validation & Defensive Security:**
  * Client-side HTML5 and JavaScript validation for immediate interactive feedback.
  * Authoritative server-side validation rejecting invalid emails, empty fields, short passwords, or out-of-range values with HTTP `400 Bad Request`.
  * In-memory login attempt throttling (max 5 failed attempts per IP + email key per 15-minute window) returning HTTP `429 Too Many Requests`.
  * CSRF / Origin verification requiring state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) to originate from the trusted application host.
  * Non-blocking UI feedback using slide-in toast notifications (success and error alerts).

---

## Technology Stack

* **Runtime Environment:** [Node.js](https://nodejs.org/) (`v24.15.0` tested; minimum **`v22.13.0`** or higher required to use built-in `node:sqlite` without the `--experimental-sqlite` flag).
* **Backend Framework:** [Express.js](https://expressjs.com/) (`v5.3.0`).
* **Database Engine:** Built-in `node:sqlite` (`DatabaseSync`) — standard in Node.js v22.13.0+/v24+, executing synchronous SQLite transactions directly against a local file without external native build tools.
* **Cryptography & Auth:** Built-in `node:crypto` (`scrypt`, `timingSafeEqual`, `randomBytes`, `createHash`).
* **Frontend:** Vanilla HTML5, CSS3 (Custom Properties, Flexbox, CSS Grid), Vanilla JavaScript (ES6+ with `fetch` API, DOM event delegation, dynamic modals, toast system).
* **Direct Dependencies (`package.json`):**
  * **`express`** (`^5.3.0`): HTTP server, middleware pipeline, and REST API routing.
  * **`cors`** (`^2.8.6`): Cross-Origin Resource Sharing middleware configured for trusted application origin credentials.
  * **`dotenv`** (`^18.0.7`): Environment variable loader (e.g. for `APP_ORIGIN`).

---

## Prerequisites (Windows)

Before running the application, verify your environment:
* **Node.js:** Version **`v22.13.0` or higher** (tested on `v24.15.0`; verify with `node -v` in PowerShell). This ensures `node:sqlite` is available without passing `--experimental-sqlite`.
* **npm:** Version `10.x` or higher (tested on `11.x`; verify with `npm -v` in PowerShell).
* **Web Browser:** Any modern browser (Google Chrome, Microsoft Edge, Mozilla Firefox).

---

## Installation & Execution

Follow these steps in order when setting up the project from a fresh checkout:

1. **Open PowerShell in the Project Directory:**
   ```powershell
   cd path\to\ProjectMatch
   ```

2. **Install Node Dependencies:**
   ```powershell
   npm install
   ```

3. **Initialize Database & Seed Baseline Sample Data:**
   ```powershell
   npm run verify-db
   ```
   *Executes `db/verify.js`. On a fresh checkout with no database file, requiring `db/database.js` automatically creates `./database.sqlite` and the core tables (`projects`, `project_skills`). The script then seeds the required sample project (`Smart Campus Attendance System`) and its skills (`Node.js, SQLite, UI/UX`), verifies foreign key enforcement, and tests orphan record rejection.*

4. **Run Authentication & Ownership Migration:**
   ```powershell
   npm run migrate-auth
   ```
   *Executes `db/migrate.js`. As a safety prerequisite, this script inspects `./database.sqlite` to verify that core tables and the sample project exist before making any alterations. It creates an exclusive, verified backup (`database.sqlite.bak`), executes `CREATE TABLE users`, `CREATE TABLE sessions`, and adds `projects.owner_id` within an atomic transaction, and confirms data preservation before committing.*

5. **Verify Full Schema (Optional Confirmation):**
   ```powershell
   npm run verify-db
   ```
   *Confirms that all 4 tables (`project_skills`, `projects`, `sessions`, `users`), auth tables, and `projects.owner_id` are verified and ready.*

6. **Start the Express Server:**
   ```powershell
   npm start
   ```
   *Terminal output confirms:*
   ```text
   ProjectMatch server is running at http://localhost:3000
   ```

7. **Open the Application:**
   Navigate in your browser to: **[http://localhost:3000](http://localhost:3000)**

---

## Database Architecture & Constraints

The persistent SQLite database file is located at the project root:
```text
./database.sqlite
```
Foreign key constraint enforcement is activated on every connection via `PRAGMA foreign_keys = ON;`.

### Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    USERS o|--o{ PROJECTS : "owns (nullable)"
    PROJECTS ||--o{ PROJECT_SKILLS : "requires (CASCADE)"
    USERS ||--o{ SESSIONS : "has (CASCADE)"

    USERS {
        INTEGER id PK "AUTOINCREMENT"
        TEXT full_name "NOT NULL"
        TEXT email "NOT NULL, UNIQUE"
        TEXT student_index "NOT NULL, UNIQUE"
        TEXT password_hash "NOT NULL"
        TEXT password_salt "NOT NULL"
        INTEGER password_n "NOT NULL, DEFAULT 65536"
        INTEGER password_r "NOT NULL, DEFAULT 8"
        INTEGER password_p "NOT NULL, DEFAULT 2"
        DATETIME created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    PROJECTS {
        INTEGER id PK "AUTOINCREMENT"
        TEXT title "NOT NULL"
        TEXT description "NOT NULL"
        TEXT category "NOT NULL, CHECK: Web, Mobile, AI/ML, IoT, Hardware, Other"
        INTEGER team_size "NOT NULL, CHECK: team_size > 0"
        TEXT contact_email "NOT NULL"
        TEXT status "NOT NULL, DEFAULT 'Open', CHECK: Open, Closed"
        DATETIME created_at "DEFAULT CURRENT_TIMESTAMP"
        INTEGER owner_id FK "nullable, REFERENCES users(id) ON DELETE SET NULL"
    }

    PROJECT_SKILLS {
        INTEGER id PK "AUTOINCREMENT"
        INTEGER project_id FK "NOT NULL, REFERENCES projects(id) ON DELETE CASCADE"
        TEXT skill_name "NOT NULL"
    }

    SESSIONS {
        TEXT id PK "SHA-256 hash of raw session token"
        INTEGER user_id FK "NOT NULL, REFERENCES users(id) ON DELETE CASCADE"
        DATETIME expires_at "NOT NULL"
        DATETIME created_at "DEFAULT CURRENT_TIMESTAMP"
    }
```

### Relational Integrity & Key Constraints

1. **`users` Table:**
   - `id`: Auto-incrementing integer primary key.
   - `email`: Enforced as unique via SQLite index (`UNIQUE`).
   - `student_index`: Enforced as unique via SQLite index (`UNIQUE`).
   - `password_hash` & `password_salt`: Required fields (`NOT NULL`) storing the derived hash and salt.
2. **`sessions` Table:**
   - `id`: Text primary key storing the 64-character SHA-256 hex digest of the raw session token.
   - `user_id`: Integer foreign key referencing `users(id)` with `ON DELETE CASCADE`. If a user is deleted, all their active sessions are removed automatically.
   - `expires_at`: ISO timestamp indicating session expiration.
3. **`projects` Table:**
   - `id`: Auto-incrementing integer primary key.
   - `owner_id`: Nullable integer foreign key referencing `users(id)` with `ON DELETE SET NULL`. If a project owner's account is deleted, the project is retained as an unowned community project (`owner_id = NULL`) rather than orphaned.
   - `category`: Check constraint restricting values to `('Web', 'Mobile', 'AI/ML', 'IoT', 'Hardware', 'Other')`.
   - `team_size`: Check constraint enforcing positive integers (`team_size > 0`).
   - `status`: Check constraint restricting values to `('Open', 'Closed')`.
4. **`project_skills` Table:**
   - `project_id`: Foreign key referencing `projects(id)` with `ON DELETE CASCADE`. Deleting a project automatically deletes all related skill tags.

### SQL Table Definitions

**Core Schema (`db/database.js`):**
```sql
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('Web', 'Mobile', 'AI/ML', 'IoT', 'Hardware', 'Other')),
  team_size INTEGER NOT NULL CHECK(team_size > 0),
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Closed')),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS project_skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  skill_name TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
```

**Authentication & Ownership Schema (`db/migrate.js`):**
```sql
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  student_index TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_n INTEGER NOT NULL DEFAULT 65536,
  password_r INTEGER NOT NULL DEFAULT 8,
  password_p INTEGER NOT NULL DEFAULT 2,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at DATETIME NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE projects ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
```

---

## Authentication & Security Architecture

### 1. Password Hashing with Scrypt
- Password hashing is performed using Node.js `crypto.scrypt` with a 16-byte cryptographically secure random salt generated per user via `crypto.randomBytes(16)`.
- OWASP-recommended parameters: CPU/memory cost $N=65536$, block size $r=8$, parallelization $p=2$, derived key length $=64\text{ bytes}$, memory ceiling $=128\text{ MiB}$.
- Verification compares derived keys using `crypto.timingSafeEqual` after checking buffer lengths to prevent timing attack side-channels.
- Plaintext passwords are never stored in the database or written to log files.

### 2. Session Management
- Session tokens are generated as 32 cryptographically secure random bytes (256-bit entropy) via `crypto.randomBytes(32).toString('hex')`.
- The database stores only the SHA-256 digest of the token in `sessions.id`. Even in the event of a database dump disclosure, raw session tokens cannot be reversed.
- The raw session token is returned to the client in an HTTP-only cookie (`pm_session`) configured with `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `maxAge = 604800000 ms` (7 days), and `secure: process.env.NODE_ENV === 'production'`.
- On every authenticated request, `server.js` verifies the session expiry against `Date.now()`. Expired sessions are cleaned up automatically in the authentication middleware and through an hourly database interval using SQLite `julianday(expires_at) <= julianday('now')`.
- **Session Rotation:** Upon successful login, any existing session token presented by the browser is revoked from the database before a fresh token is issued, mitigating session fixation.

### 3. Project Ownership Authorization Matrix

| Project Type | `owner_id` Value | Viewing | Creating | Editing (`PUT`) | Deleting (`DELETE`) | UI Badging |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Current User's Project** | Equals `req.user.id` | Public | Authenticated | Permitted | Permitted | `⭐ Your Project` (Edit & Delete visible) |
| **Other Student's Project** | Another User ID | Public | Authenticated | Rejected (`403 Forbidden`) | Rejected (`403 Forbidden`) | `👤 [Owner Name]` (Contact button only) |
| **Community Project** | `NULL` | Public | Seeded / Migration | Rejected (`403 Forbidden`) | Rejected (`403 Forbidden`) | `🏛️ Community Project` (Contact button only) |

*Client-side buttons are conditionally displayed for usability, but authorization is strictly enforced on the server for all `POST`, `PUT`, and `DELETE` requests.*

### 4. Additional Defensive Measures
- **In-Memory Login Rate Limiting:** An in-memory rate limiter tracks failed login attempts by composite key (`${ip}:${cleanEmail}`). Accounts experiencing 5 failed attempts within a 15-minute window are throttled, returning HTTP `429 Too Many Requests`. Successful logins immediately reset the counter. The tracker resets when the Node.js server process restarts.
- **CSRF & Origin Protection:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) are inspected. If the request originates from an unexpected host, or lacks both `Origin` and `Referer` headers, it is rejected with HTTP `403 Forbidden`.
- **Atomic Registration:** Asynchronous password hashing is performed outside the database transaction. Once the hash is ready, user record creation and initial session creation occur within a single SQLite transaction (`runTransaction`). If either insertion fails, the entire transaction rolls back.

---

## Validation Layers: Database vs. Application

| Field / Action | Database SQL Constraints | Server-Side Validation (`server.js`) | Client-Side Validation (`public/app.js` & HTML) |
| :--- | :--- | :--- | :--- |
| **`users.full_name`** | `NOT NULL` | String, 2 to 100 characters (`trim()`) | `required`, `minlength="2"`, `maxlength="100"` |
| **`users.email`** | `NOT NULL`, `UNIQUE` | Valid email regex, max 100 characters | `required`, `type="email"`, `maxlength="100"` |
| **`users.student_index`** | `NOT NULL`, `UNIQUE` | String, 3 to 30 characters (`trim()`) | `required`, `minlength="3"`, `maxlength="30"` |
| **`users.password`** | Stored as hash + salt + params | String, 8 to 128 characters | `required`, `minlength="8"`, `maxlength="128"` |
| **`projects.title`** | `NOT NULL` | String, 3 to 100 characters (`trim()`) | `required`, `minlength="3"`, `maxlength="100"` |
| **`projects.description`** | `NOT NULL` | String, minimum 10 characters (`trim()`) | `required`, `minlength="10"` |
| **`projects.category`** | `CHECK(category IN ('Web', ...))` | Must match one of 6 allowed categories | `<select>` dropdown with valid options |
| **`projects.team_size`** | `CHECK(team_size > 0)` | Integer, between 1 and 20 | `required`, `type="number"`, `min="1"`, `max="20"` |
| **`projects.contact_email`**| `NOT NULL` | Valid email regex (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) | `required`, `type="email"` |
| **`projects.status`** | `CHECK(status IN ('Open', 'Closed'))`| Must be `'Open'` or `'Closed'` | `<select>` dropdown (`Open` / `Closed`) |
| **`projects.owner_id`** | `REFERENCES users(id) ON DELETE SET NULL` | Assigned from `req.user.id`; checked on mutate | Hidden from form; bound to session user |
| **`project_skills`** | FK `CASCADE`, `NOT NULL` | Trimmed, non-empty, max 50 chars each | Comma-separated text input |

---

## REST API Documentation

All API endpoints are served at `http://localhost:3000/api`.

| Method | Full Endpoint | Access Control | Description | Status Codes |
| :--- | :--- | :--- | :--- | :--- |
| **`POST`** | `/api/auth/register` | Public | Register new student account & start session | `201 Created`, `400 Bad Request`, `409 Conflict`, `500 Error` |
| **`POST`** | `/api/auth/login` | Public (Throttled) | Authenticate student credentials & issue session | `200 OK`, `400 Bad Request`, `401 Unauthorized`, `429 Throttled` |
| **`GET`** | `/api/auth/me` | Public | Check current session and return user profile | `200 OK` (Always returns HTTP 200 with JSON status) |
| **`POST`** | `/api/auth/logout` | Public | Revoke active session from database & clear cookie | `200 OK` |
| **`GET`** | `/api/projects` | Public | List all projects with `skills` and `owner_name` | `200 OK`, `500 Server Error` |
| **`GET`** | `/api/projects/:id` | Public | Retrieve single project with `skills` and `owner_name` | `200 OK`, `400 Bad Request`, `404 Not Found`, `500 Error` |
| **`POST`** | `/api/projects` | Authenticated | Create a project (`owner_id` set to session user) | `201 Created`, `400 Bad Request`, `401 Unauthorized` |
| **`PUT`** | `/api/projects/:id` | Project Owner Only | Update an owned project & sync its required skills | `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found` |
| **`DELETE`**| `/api/projects/:id` | Project Owner Only | Delete an owned project & cascade child skills | `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found` |

### Illustrative Request & Response Formats

> **Note on Responses:** IDs and timestamps are dynamic values determined by SQLite during insertion.

#### 1. User Registration (`POST /api/auth/register`)
**Request Body:**
```json
{
  "full_name": "Jane Doe",
  "email": "jane.doe@campus.edu",
  "student_index": "EG/2022/1042",
  "password": "SamplePassword123!"
}
```
**Success Response (`201 Created`):**
```json
{
  "message": "Registration successful.",
  "user": {
    "id": 2,
    "full_name": "Jane Doe",
    "email": "jane.doe@campus.edu",
    "student_index": "EG/2022/1042",
    "created_at": "2026-10-26 14:00:00"
  }
}
```
*(Sets `pm_session` HTTP-only cookie)*

#### 2. User Login (`POST /api/auth/login`)
**Request Body:**
```json
{
  "email": "jane.doe@campus.edu",
  "password": "SamplePassword123!"
}
```
**Success Response (`200 OK`):**
```json
{
  "message": "Login successful.",
  "user": {
    "id": 2,
    "full_name": "Jane Doe",
    "email": "jane.doe@campus.edu",
    "student_index": "EG/2022/1042",
    "created_at": "2026-10-26 14:00:00"
  }
}
```

#### 3. Session Status (`GET /api/auth/me`)
*Note: This endpoint always returns HTTP `200 OK`. It distinguishes states using the JSON `authenticated` boolean field rather than an HTTP error.*

**Response When Authenticated (`200 OK`):**
```json
{
  "authenticated": true,
  "user": {
    "id": 2,
    "full_name": "Jane Doe",
    "email": "jane.doe@campus.edu",
    "student_index": "EG/2022/1042",
    "created_at": "2026-10-26 14:00:00"
  }
}
```
**Response When Unauthenticated (`200 OK`):**
```json
{
  "authenticated": false,
  "user": null
}
```

#### 4. Create Project (`POST /api/projects`)
**Request Body (requires active session):**
```json
{
  "title": "Autonomous Campus Delivery Robot",
  "description": "Building an autonomous ground rover using ROS and LiDAR sensors for delivering campus packages.",
  "category": "Hardware",
  "team_size": 4,
  "contact_email": "jane.doe@campus.edu",
  "status": "Open",
  "skills": ["C++", "ROS", "Python", "LiDAR"]
}
```
**Success Response (`201 Created`):**
```json
{
  "id": 5,
  "title": "Autonomous Campus Delivery Robot",
  "description": "Building an autonomous ground rover using ROS and LiDAR sensors for delivering campus packages.",
  "category": "Hardware",
  "team_size": 4,
  "contact_email": "jane.doe@campus.edu",
  "status": "Open",
  "created_at": "2026-10-26 14:05:00",
  "owner_id": 2,
  "owner_name": "Jane Doe",
  "skills": ["C++", "ROS", "Python", "LiDAR"]
}
```

#### 5. Unauthorized / Forbidden Responses
* When an unauthenticated visitor attempts to create a project (`POST /api/projects` without session):
  ```json
  { "error": "Authentication required." }
  ```
  *(HTTP `401 Unauthorized`)*
* When a user attempts to edit another student's project or a community project (`PUT /api/projects/1`):
  ```json
  { "error": "Community projects cannot be modified." }
  ```
  *(HTTP `403 Forbidden`)*
* When 5 failed login attempts occur within 15 minutes:
  ```json
  { "error": "Too many failed login attempts. Please try again after 15 minutes." }
  ```
  *(HTTP `429 Too Many Requests`)*

---

## Skill-Based Recommendation Algorithm

The recommendation engine is executed in the browser (`public/app.js`) using temporary user-entered skills in the active page session. Student skill preferences are not saved as persistent user profiles in the database:

1. **Input Normalization & Deduplication (`parseSkillsList`):**
   * Raw input: `"python,  REACT, Node.js, python"`
   * Trims whitespace and converts to lowercase: `['python', 'react', 'node.js']`.
   * Deduplicates using a JavaScript `Set`.
2. **Project Skill Matching (`calculateProjectMatch`):**
   * Normalizes project required skills to lowercase unique tokens.
   * Calculates the set intersection between entered student skills and required project skills.
3. **Score Calculation Formula:**
   $$\text{Match Percentage} = \text{round}\left(\frac{\text{Number of Matching Unique Required Skills}}{\text{Total Unique Required Skills in Project}} \times 100\right)$$
4. **Ranking & Display (`sortProjectsByMatch`):**
   * Projects are ordered from highest percentage down to lowest.
   * **No Prerequisites Handling:** Projects with 0 required skills display an **"🌟 Open to All Skills"** badge (assigned an internal score of 49.9 to display alongside partial matches without dividing by zero).
   * **Zero Match Handling:** Projects with 0% match remain visible at the bottom of the list with a gray `"0% Match"` badge.
   * **Skill Highlighting:** Matched skills display a green badge with a checkmark (`✓ Skill`), while unmatched required skills display normally.

---

## Project Folder Structure

```text
ProjectMatch/
├── db/
│   ├── database.js          # SQLite connection, PRAGMA foreign_keys, core schema initialization
│   ├── migrate.js           # Atomic auth schema migration, verified backup, constraint checks
│   └── verify.js            # Automated DB integrity check and sample seeder
├── docs/
│   └── ARCHITECTURE_AND_VERIFICATION.md # Architecture, ER schema, security, and verification notes
├── public/
│   ├── app.js               # Client-side logic (Fetch API, auth, CRUD, sorting, skill matcher)
│   ├── index.html           # Single-page UI with nav auth, project hub, auth & project modals
│   └── style.css            # Responsive styles, CSS variables, modal dialogs, toast alerts
├── .gitignore               # Excludes database files, backups, environment files, node_modules
├── database.sqlite          # Persistent SQLite database file (created automatically, gitignored)
├── package.json             # Scripts ("start", "verify-db", "migrate-auth"), metadata, dependencies
├── package-lock.json        # NPM dependency tree lockfile
├── server.js                # Express.js server, auth & CSRF middleware, REST API, static files
└── README.md                # Project documentation
```

---

## Verification & Testing Guide

### 1. Automated Scripts

* **Database Diagnostic Script:**
  ```powershell
  npm run verify-db
  ```
  *Executes `db/verify.js`:*
  1. Checks foreign key enforcement (`PRAGMA foreign_keys = ON`).
  2. Verifies required core tables (`projects`, `project_skills`) and conditionally detects/reports auth tables (`users`, `sessions`) when present.
  3. Detects and reports the `projects.owner_id` column when present (post-migration).
  4. Confirms the sample project (`Smart Campus Attendance System`) is present with expected skills (`Node.js, SQLite, UI/UX`) without creating duplicates.
  5. Attempts an invalid foreign key insert into `project_skills` within an isolated savepoint, verifies rejection by the foreign-key constraint, and verifies 0 orphan test rows remain.

* **Schema Migration Script:**
  ```powershell
  npm run migrate-auth
  ```
  *Executes `db/migrate.js`:*
  1. Pre-migration check: Verifies sample project exists and validates table constraints using `PRAGMA table_info`, `index_list`, and `foreign_key_list`.
  2. Creates an exclusive, non-overwriting backup (`database.sqlite.bak`) and verifies it with `PRAGMA quick_check`.
  3. Executes `CREATE TABLE users`, `CREATE TABLE sessions`, and `ALTER TABLE projects ADD COLUMN owner_id` inside an atomic transaction.
  4. Verifies post-migration constraints and confirms baseline project/skill counts and sample ownership data remain intact before committing. Exits cleanly if already up to date.

* **JavaScript Syntax Validation:**
  ```powershell
  node --check server.js
  node --check public/app.js
  ```

### 2. Manual Browser & API Verification Steps
1. Run `npm start` and visit **`http://localhost:3000`**.
2. **Registration & Auth State:**
   - Click **"Register"** in the navigation bar. Complete registration with name, email, student index number, and password.
   - Confirm immediate sign-in with user chip (`👤 [Full Name]`) in the navbar. Refresh the page to verify that the session persists via the `pm_session` cookie.
3. **Ownership Controls:**
   - Click **"+ Post a Project"** while signed in. Submit a test project.
   - Verify that your newly posted project card displays the `⭐ Your Project` badge, along with **"✏️ Edit"** and **"🗑️ Delete"** buttons.
   - Verify that the seeded **Smart Campus Attendance System** card displays `🏛️ Community Project` and a public **"✉️ Contact Team"** link (Edit/Delete buttons are hidden).
4. **Project Editing & Deletion:**
   - Click **"✏️ Edit"** on your owned project. Change its status to *Closed* and update skills. Save and verify that the card updates.
   - Click **"🗑️ Delete"** on your owned project. Confirm the modal prompt and verify that the card is removed from the UI and database.
5. **Search, Filter & Sorting:**
   - Test live search with terms matching title, description, or skills.
   - Test category and status filters.
   - Test all 6 sort options (*Newest*, *Oldest*, *Title A-Z*, *Title Z-A*, *Team size ascending*, *Team size descending*).
6. **Smart Skill Matcher:**
   - In the matcher input, enter `sqlite, node.js` and click **"Find Matches"**. Verify that percentage badges appear, matched skill tags turn green with checkmarks, and clicking **"✕ Clear Match"** restores default sorting.
7. **Logout:**
   - Click **"Log Out"**. Confirm that the navbar reverts to **"Sign In"** / **"Register"**, and your projects now show public view buttons without Edit/Delete controls.

---

## Known Limitations & Future Scope

This project was built as an academic evaluation mini-project for **EE4207**. The following architectural boundaries and future enhancements are recognized:

* **Authentication & Ownership Scope:** User authentication is implemented with salted `scrypt` hashing and database-backed sessions. Authorization enforces owner-only editing and deletion, with community projects preserved as immutable. Role-based access control (e.g. system administrators, course instructors) and password reset flows are outside the current mini-project scope.
* **No Persistent Student Profiles:** The Skill Matcher uses temporary user-entered skills in the current browser page session. It does not persist student skill profiles to the database.
* **No In-App Messaging:** Team communication relies on external `mailto:` links to the project contact email rather than real-time chat.
* **No Automated Unit Test Harness:** `package.json` contains no test runner (e.g. Jest or Mocha); `npm test` outputs `"Error: no test specified"`. Testing is conducted via `npm run verify-db`, `node --check`, and structured manual API / browser test procedures.
* **Single-Process SQLite Storage:** Relies on local file-based SQLite with synchronous transactions (`DatabaseSync`), designed for single-server development and coursework evaluation rather than distributed cloud clusters.

---

## Course Evaluation Information
* **Course:** EE4207 Web Application Development
* **Project Name:** ProjectMatch
* **Evaluation Scope:** Full CRUD operations, persistent relational database (4 tables), two-layer validation, session-based authentication & ownership authorization, responsive UI, search/filter/sort, and skill-based matching.
