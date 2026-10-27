# ProjectMatch — Architecture and Verification

This document details the software architecture, database design, security model, and verification methodology for **ProjectMatch**. It serves as an authoritative technical reference for the university mini-project evaluation in **EE4207: Web Application Development**.

---

## 1. Application Overview

**ProjectMatch** is a university team-building and project-discovery portal designed to connect students with complementary technical skills. The system addresses the common academic challenge of finding teammates for group coursework, capstone projects, and student hackathons.

### Core Capabilities:
- **Public Discovery:** Any visitor can explore posted projects, perform debounced text searches across titles, descriptions, and required skills, apply category and recruitment-status filters, and choose among six sorting modes.
- **Smart Skill Matching:** Students can input a comma-separated list of technical skills to receive instant compatibility scores for every project.
- **User Authentication:** Students register university accounts with full name, university email, student index number, and password, followed by session-backed sign-in.
- **Ownership Authorization:** Authenticated users can create new project listings. Project authors retain exclusive permission to update or delete their listings. Unowned community projects remain publicly accessible but are protected from modification or deletion.

---

## 2. Technology Stack & Direct Dependencies

| Layer | Component | Specification / Version | Engineering Rationale |
| :--- | :--- | :--- | :--- |
| **Runtime Environment** | Node.js | Minimum **`v22.13.0`** or higher (`v24.15.0` tested) | Native unflagged `node:sqlite` support without requiring `--experimental-sqlite`. Built-in asynchronous crypto primitives. |
| **HTTP Framework** | `express` | `^5.3.0` (Direct dependency) | Lightweight middleware pipeline, JSON request body parsing, and routing. |
| **CORS Middleware** | `cors` | `^2.8.6` (Direct dependency) | Restricts cross-origin requests to trusted application origins with credential support. |
| **Configuration** | `dotenv` | `^18.0.7` (Direct dependency) | Loads environment configuration (e.g. `APP_ORIGIN`, `PORT`) from `.env` when present. |
| **Database Engine** | `node:sqlite` | Built-in `DatabaseSync` | Zero-configuration, file-backed relational storage in `./database.sqlite`. Supports synchronous ACID transactions (`BEGIN`, `COMMIT`, `ROLLBACK`) and foreign key enforcement. |
| **Cryptography** | `node:crypto` | Standard library | OWASP-recommended scrypt password derivation, timing-safe equality comparison (`timingSafeEqual`), and cryptographic random number generation (`randomBytes`). |
| **Frontend Architecture** | Browser Standards | HTML5, CSS3, ES6+ JavaScript | Fast, dependency-free interface using standard DOM APIs and Fetch API. No client framework or bundler required. |

---

## 3. Database Architecture & ER Diagram

The database consists of four normalized tables stored in `./database.sqlite`. Foreign key enforcement is explicitly activated on connection initialization via `PRAGMA foreign_keys = ON;`.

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

### Relational Integrity & Constraint Specification

1. **`users` Table:**
   - `id`: Integer primary key with autoincrement.
   - `email`: Enforced unique across all records via SQLite unique index.
   - `student_index`: Enforced unique across all records via SQLite unique index.
   - `password_hash`, `password_salt`, `password_n`, `password_r`, `password_p`: Required attributes (`NOT NULL`) capturing password derivation parameters.
2. **`sessions` Table:**
   - `id`: Text primary key storing the 64-character SHA-256 hex digest of the raw session token.
   - `user_id`: Integer foreign key referencing `users(id)` with `ON DELETE CASCADE`. Removing a user cleanly purges all active sessions.
   - `expires_at`: ISO datetime string indicating expiration.
3. **`projects` Table:**
   - `id`: Integer primary key with autoincrement.
   - `owner_id`: Nullable integer foreign key referencing `users(id)` with `ON DELETE SET NULL`. If an author account is deleted, the project persists as an unowned community project (`owner_id = NULL`) rather than causing orphan record anomalies.
   - `category`: Check constraint limiting values to `('Web', 'Mobile', 'AI/ML', 'IoT', 'Hardware', 'Other')`.
   - `team_size`: Check constraint ensuring positive headcount (`team_size > 0`).
   - `status`: Check constraint ensuring recruitment state is either `'Open'` or `'Closed'`.
4. **`project_skills` Table:**
   - `project_id`: Integer foreign key referencing `projects(id)` with `ON DELETE CASCADE`. When a project is removed, associated skill rows are deleted automatically.

---

## 4. Authentication & Security Architecture

### 4.1. Password Hashing (Scrypt)
- **Algorithm:** Passwords are hashed asynchronously using Node.js `crypto.scrypt` with a unique 16-byte random salt generated per user via `crypto.randomBytes(16)`.
- **Cost Parameters:** Configured with OWASP-recommended parameters: CPU/memory cost $N=65536$, block size $r=8$, parallelization $p=2$, derived key length $=64\text{ bytes}$, memory allocation ceiling $=128\text{ MiB}$.
- **Verification:** During login, the submitted plaintext is hashed with the user's stored salt and parameters. The derived key length is checked and compared against `password_hash` using constant-time `crypto.timingSafeEqual` to eliminate timing side-channel attacks.
- **Plaintext Exposure:** Passwords are never stored in plaintext, returned over API responses, or printed to terminal logs.

### 4.2. Session Token Storage & Cookie Handling
- **Token Generation:** When a user logs in or registers, the server generates 32 cryptographically secure random bytes (256 bits of entropy) via `crypto.randomBytes(32).toString('hex')`.
- **Database Hashing:** The database stores only the SHA-256 digest of the token in `sessions.id`. Raw tokens exist exclusively in memory on the server and inside the client's browser cookie. If the database file is compromised, session tokens cannot be computed from their hashes.
- **Cookie Security:** The raw token is set in an HTTP-only cookie (`pm_session`) configured with `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `maxAge = 604800000 ms` (7 days), and `secure: process.env.NODE_ENV === 'production'`.
- **Session Expiry & Maintenance:** Every authenticated request checks whether `Date.now() >= expiresAt`. A periodic hourly background task removes expired sessions using SQLite `julianday(expires_at) <= julianday('now')`.
- **Session Rotation:** Upon successful login, any existing session token presented by the browser is revoked from the database before the fresh token is issued, preventing session fixation.

### 4.3. Project Ownership Authorization Model

The application enforces a three-tier project ownership matrix:

| State | Ownership | API Permissions | UI Presentation |
| :--- | :--- | :--- | :--- |
| **Owner** | `project.owner_id === req.user.id` | Can edit (`PUT /api/projects/:id`) and delete (`DELETE /api/projects/:id`). | `⭐ Your Project` badge; Edit and Delete buttons visible. |
| **Other Student** | `project.owner_id !== req.user.id` | Cannot edit or delete (server rejects with HTTP `403 Forbidden`). | `👤 [Owner Name]` badge; "Contact Team" mailto button. |
| **Community Project** | `project.owner_id === null` | Cannot be edited or deleted by any user (server rejects with HTTP `403 Forbidden`). | `🏛️ Community Project` badge; "Contact Team" mailto button. |

*Note: UI button hiding is provided solely for user experience. Authorization is strictly verified on the backend for every state-changing request.*

### 4.4. Defensive Countermeasures
- **In-Memory Login Rate Limiting:** An in-memory rate limiter tracks failed login attempts by composite key (`${ip}:${cleanEmail}`). Accounts exceeding 5 failed attempts within 15 minutes are throttled, returning HTTP `429 Too Many Requests`. Successful authentication immediately clears the throttle. The tracker resides in memory and resets when the Node.js server process restarts.
- **CSRF & Origin Verification:** Middleware verifies that state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) carry an `Origin` or `Referer` matching the application's trusted origin (`http://localhost:3000`). Untrusted or missing origin headers return HTTP `403 Forbidden`.
- **Atomic Registration:** Password hashing runs asynchronously outside the database transaction. Once the hash is ready, user insertion and session insertion execute inside an atomic SQLite transaction (`BEGIN ... COMMIT`). If either operation fails, both are rolled back.

---

## 5. Main Functional Components

1. **Project Management (CRUD):**
   - Create listings with title, description, category, team size, contact email, recruitment status, and required skills.
   - View project cards with category badges, status indicators (`Open` / `Closed`), owner attribution, and required skills.
   - Update project details (title, description, category, team size, email, status, skills) with database transaction safety.
   - Delete projects with automatic cascade deletion of child skill rows.
2. **Search, Filtering & Multi-Mode Sorting:**
   - Debounced search across project title, description, and skill names.
   - Category filtering (*Web, Mobile, AI/ML, IoT, Hardware, Other*).
   - Status filtering (*Open, Closed*).
   - Six client-side sorting options: Newest first, Oldest first, Title A-Z, Title Z-A, Team size ascending, and Team size descending.
3. **Smart Skill Matcher:**
   - Browser-based matching engine comparing student skills with required project skills.
   - Normalized, deduplicated, case-insensitive set intersection.
   - Exact percentage score formula: $\text{round}\left(\frac{\text{matching skills}}{\text{required skills}} \times 100\right)$.
   - Ranks projects from highest compatibility to lowest; displays special `"🌟 Open to All Skills"` badge for projects with 0 required skills; displays green checkmarks (`✓`) on matched skill tags.
   - **Student Skill Preferences:** Student skill preferences are temporary in-memory inputs for the current browser session. They are not persisted as saved user profiles in the database.
4. **Communication:**
   - Direct `mailto:` contact links to the project contact email.

---

## 6. Fresh Checkout Setup & Execution Order

When setting up the project from a fresh repository clone with no pre-existing `./database.sqlite`:

1. **Install Dependencies:**
   ```powershell
   npm install
   ```
2. **Initialize Database & Seed Baseline Sample Data:**
   ```powershell
   npm run verify-db
   ```
   *Executes `db/verify.js`. On a fresh checkout with no database file, requiring `db/database.js` creates `./database.sqlite` and the core tables (`projects`, `project_skills`). The script then seeds the baseline sample project (`Smart Campus Attendance System`) and its skills (`Node.js, SQLite, UI/UX`), verifies foreign key enforcement, and tests orphan record rejection.*
3. **Run Authentication & Ownership Migration:**
   ```powershell
   npm run migrate-auth
   ```
   *Executes `db/migrate.js`. As an engineered safety guarantee, this script requires `./database.sqlite` and the sample project to exist before it will proceed. It creates an exclusive, verified backup (`database.sqlite.bak`), creates `users` and `sessions` tables, adds `projects.owner_id`, and verifies pre-commit constraints.*
4. **Confirm Complete Schema (Optional):**
   ```powershell
   npm run verify-db
   ```
   *Confirms that all 4 tables (`project_skills`, `projects`, `sessions`, `users`), auth tables, and `projects.owner_id` are verified.*
5. **Start Application Server:**
   ```powershell
   npm start
   ```
   *Starts Express server at `http://localhost:3000`.*

---

## 7. Verification Performed & Evidence

The following verification steps have been executed and verified against the implementation:

### 7.1. Automated Script Verification
* **Syntax Checks:**
  ```powershell
  node --check server.js
  node --check public/app.js
  ```
  *Result: Both files passed syntax validation with zero syntax errors.*
* **Database Verification Script (`npm run verify-db`):**
  - Confirmed `PRAGMA foreign_keys = ON;`.
  - Confirmed existence of required core tables (`projects`, `project_skills`) and conditionally detected auth tables (`users`, `sessions`).
  - Confirmed column `projects.owner_id` is detected when present (post-migration).
  - Verified sample project (`Smart Campus Attendance System`) exists with expected skills (`Node.js, SQLite, UI/UX`) and `owner_id = NULL` (Community Project). No duplicate projects created.
  - Executed relational integrity test inside an isolated savepoint (`SAVEPOINT fk_test`): attempted inserting an orphan skill record with a non-existent `project_id`. The insert was rejected specifically by SQLite's foreign-key constraint. Rollback and release verified that 0 orphan test rows were persisted.
* **Migration Script (`npm run migrate-auth`):**
  - Created exclusive non-overwriting backup and verified integrity via `PRAGMA quick_check;`.
  - Verified all existing project records retained exact `owner_id` values.
  - Confirmed idempotent execution: exiting with status code 0 when already migrated without altering database files.

### 7.2. Manual Functional & Security Verification
* **Authentication Scenarios:**
  - Registered new student account with name, university email, student index, and password; verified atomic insertion of user and session record.
  - Verified rejection of duplicate email registration with HTTP `409 Conflict`.
  - Verified rejection of duplicate student index registration with HTTP `409 Conflict`.
  - Verified login with valid credentials; verified session cookie issuance (`pm_session`).
  - Verified login rejection on incorrect password with HTTP `401 Unauthorized`.
  - Verified login throttling after 5 consecutive failed attempts; verified HTTP `429 Too Many Requests`.
  - Verified session persistence across page refreshes; verified logout revokes session in `sessions` table and clears cookie.
  - Verified `GET /api/auth/me` returns HTTP `200 OK` with `{ authenticated: false, user: null }` when unauthenticated, and `{ authenticated: true, user: { ... } }` when authenticated.
* **Authorization Scenarios:**
  - Verified unauthenticated visitors cannot create projects (server returns HTTP `401 Unauthorized`).
  - Verified authenticated users can create projects; project receives `owner_id` matching authenticated user.
  - Verified project author sees `⭐ Your Project` badge and has access to **Edit** and **Delete** actions.
  - Verified a different user cannot update or delete another user's project (server returns HTTP `403 Forbidden`).
  - Verified community projects (`owner_id = NULL`) cannot be updated or deleted by any user (server returns HTTP `403 Forbidden`).
* **Validation & UI Scenarios:**
  - Verified short titles (< 3 chars), empty descriptions (< 10 chars), invalid emails, and out-of-range team sizes (> 20) are blocked by client-side and server-side validation.
  - Verified debounced search filters listings by title, description, and required skills.
  - Verified all six sorting modes function correctly without errors.
  - Verified Smart Skill Matcher calculates percentages correctly, highlights matching skills with checkmarks, and clears cleanly.

---

## 8. Current Scope Boundaries & Architectural Limitations

This codebase was developed as an academic evaluation mini-project for **EE4207**. The following scope boundaries are documented for clarity:

1. **External Email Communication:** Team recruitment is facilitated through standard `mailto:` links to the project's contact email. There is no in-app messaging, real-time chat, or direct application workflow.
2. **Temporary Skill Matching Input:** The Skill Matcher uses temporary in-browser inputs during the active page session. Student skill preferences are not persisted as saved user profiles in the database.
3. **Single-Node SQLite Storage:** The database operates on a local SQLite file using synchronous transactions (`DatabaseSync`). It is optimized for single-instance evaluation rather than distributed, horizontally-scaled cloud deployments.
4. **Automated Unit Testing:** `package.json` contains no automated unit-test runner (e.g., Jest or Mocha); `npm test` outputs `"Error: no test specified"`. Testing is conducted via `npm run verify-db`, `node --check`, and manual browser / API procedures.
5. **Role Management:** The application implements student user authentication and resource ownership. Multi-tiered administrative roles (e.g. system admins, department chairs) are outside the current project scope.
