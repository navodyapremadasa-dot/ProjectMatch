# ProjectMatch

A university student project discovery and team-building web portal. **ProjectMatch** allows university students to post project vacancies, browse active openings, filter by category and recruitment status, and discover project recommendations based on their technical skills.

> **Academic Note:** This application was developed as a mini-project for **EC4307: Web Application Development**. It demonstrates core full-stack web engineering principles: RESTful API design, persistent relational database storage with foreign key constraints, two-layer validation (client and server), and a responsive UI using standard browser technologies without external frontend frameworks.

---

## Table of Contents
1. [Core Features](#core-features)
2. [Technology Stack](#technology-stack)
3. [Prerequisites (Windows)](#prerequisites-windows)
4. [Installation & Execution](#installation--execution)
5. [Database Architecture & Constraints](#database-architecture--constraints)
6. [Validation Layers: Database vs. Application](#validation-layers-database-vs-application)
7. [REST API Documentation](#rest-api-documentation)
8. [Skill-Based Recommendation Algorithm](#skill-based-recommendation-algorithm)
9. [Project Folder Structure](#project-folder-structure)
10. [Verification & Testing Guide](#verification--testing-guide)
11. [Known Limitations & Future Scope](#known-limitations--future-scope)

---

## Core Features

* **Complete Projects CRUD Operations:**
  * **Create:** Post university project openings with title, description, category, team size, contact email, recruitment status, and required skills.
  * **Read:** View active projects rendered as responsive cards, including metadata and skill tags.
  * **Update:** Edit project information or toggle recruitment status between `"Open"` and `"Closed"` via `PUT /api/projects/:id`.
  * **Delete:** Permanently remove projects with a safety confirmation dialog and automatic cascade deletion of associated skills via `DELETE /api/projects/:id`.
* **Persistent Relational Database:**
  * Uses SQLite stored locally in `./database.sqlite`. All data persists across server restarts.
  * Normalized two-table schema with primary keys, foreign keys (`ON DELETE CASCADE`), and check constraints.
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
  * Uses temporary user-entered skills in the current browser page session (does not store or save student profiles).
  * Allows students to enter a comma-separated list of skills (e.g., `Python, React, SQLite`).
  * Normalizes and deduplicates inputs with case-insensitive matching.
  * Calculates an exact match percentage: $\text{round}\left(\frac{\text{matching unique skills}}{\text{total unique required skills}} \times 100\right)$.
  * Ranks projects from highest match to lowest, keeping 0% matches visible at the bottom.
  * Highlights matched skills on project cards with green checkmarks (`✓ Skill`).
  * Projects without required skills display an `"🌟 Open to All Skills"` badge without division by zero.
  * Restores previous sorting when cleared or when the page is reloaded.
* **Two-Layer Validation & User Feedback:**
  * Client-side HTML5 and JavaScript validation for immediate feedback.
  * Authoritative server-side validation rejecting invalid emails, empty fields, or out-of-range team sizes with HTTP `400 Bad Request`.
  * Non-blocking UI feedback using slide-in toast notifications (success and error alerts).

---

## Technology Stack

* **Runtime Environment:** [Node.js](https://nodejs.org/) (`v24.15.0`)
* **Backend Framework:** [Express.js](https://expressjs.com/) (`v5.3.0`)
* **Database Engine:** Built-in `node:sqlite` (`DatabaseSync`) — standard in Node.js v22.5+/v24+, writing directly to a local SQLite file without external C++ compilation or build tools.
* **Frontend:** Vanilla HTML5, CSS3 (Custom Properties, Flexbox, Grid), Vanilla JavaScript (ES6+ with `fetch` API).
* **Middleware & Dependencies:** `cors` (`^2.8.6`), `dotenv` (`^18.0.7`).

---

## Prerequisites (Windows)

Before running the application, verify your environment:
* **Node.js:** Version `v24.15.0` or higher (run `node -v` in PowerShell).
* **npm:** Version `11.x` or higher (run `npm -v` in PowerShell).
* **Web Browser:** Any modern browser (Google Chrome, Microsoft Edge, Mozilla Firefox).

---

## Installation & Execution

1. **Open PowerShell in the Project Root Directory:**
   ```powershell
   cd "$env:USERPROFILE\ProjectMatch"
   ```

2. **Install Node Dependencies:**
   ```powershell
   npm install
   ```

3. **Verify Database Integrity & Seed Sample Data:**
   Execute the automated database diagnostic script:
   ```powershell
   npm run verify-db
   ```
   *This command checks foreign key enforcement (`PRAGMA foreign_keys`), confirms table existence, tests child constraint safety, and safely inserts a sample project (`Smart Campus Attendance System`) if it does not already exist.*

4. **Start the Express Server:**
   ```powershell
   npm start
   ```
   *Terminal output confirms:*
   ```text
   ProjectMatch server is running at http://localhost:3000
   ```

5. **Open the Application:**
   Navigate in your browser to: **[http://localhost:3000](http://localhost:3000)**

---

## Database Architecture & Constraints

The persistent database file is located at the project root:
```text
C:\Users\Navodya\ProjectMatch\database.sqlite
```
Foreign key enforcement is explicitly activated on connection via `PRAGMA foreign_keys = ON;`.

```mermaid
erDiagram
    PROJECTS ||--o{ PROJECT_SKILLS : "project_id (CASCADE)"
    PROJECTS {
        INTEGER id PK "AUTOINCREMENT"
        TEXT title "NOT NULL"
        TEXT description "NOT NULL"
        TEXT category "NOT NULL, CHECK: Web, Mobile, AI/ML, IoT, Hardware, Other"
        INTEGER team_size "NOT NULL, CHECK: team_size > 0"
        TEXT contact_email "NOT NULL"
        TEXT status "NOT NULL, DEFAULT 'Open', CHECK: Open, Closed"
        DATETIME created_at "DEFAULT CURRENT_TIMESTAMP"
    }
    PROJECT_SKILLS {
        INTEGER id PK "AUTOINCREMENT"
        INTEGER project_id FK "NOT NULL, REFERENCES projects(id) ON DELETE CASCADE"
        TEXT skill_name "NOT NULL"
    }
```

### Exact SQL Table Definitions (`db/database.js`)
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

---

## Validation Layers: Database vs. Application

To maintain factual engineering precision, constraints are enforced across distinct layers:

| Field | Database SQL Constraints (`db/database.js`) | Server-Side Validation (`server.js`) | Client-Side Validation (`public/app.js` & HTML5) |
| :--- | :--- | :--- | :--- |
| **`title`** | `NOT NULL` | String, 3 to 100 characters (`trim()`) | `required`, `minlength="3"`, `maxlength="100"` |
| **`description`** | `NOT NULL` | String, minimum 10 characters (`trim()`) | `required`, `minlength="10"` |
| **`category`** | `NOT NULL`, `CHECK(category IN ('Web', 'Mobile', 'AI/ML', 'IoT', 'Hardware', 'Other'))` | Must match one of 6 allowed categories | `<select>` dropdown with valid options |
| **`team_size`** | `NOT NULL`, `CHECK(team_size > 0)` | Integer, between 1 and 20 | `required`, `type="number"`, `min="1"`, `max="20"` |
| **`contact_email`**| `NOT NULL` | Regex: `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` | `required`, `type="email"` |
| **`status`** | `NOT NULL`, `DEFAULT 'Open'`, `CHECK(status IN ('Open', 'Closed'))` | Must be `'Open'` or `'Closed'` | `<select>` dropdown (`Open` / `Closed`) |
| **`skills`** | Child table rows (`NOT NULL`, FK with `CASCADE`) | Trimmed, non-empty, max 50 chars each | Comma-separated input field |

---

## REST API Documentation

All API endpoints are hosted at `http://localhost:3000/api`.

| Method | Full Endpoint | Description | Parameters | Status Codes |
| :--- | :--- | :--- | :--- | :--- |
| **`GET`** | `/api/projects` | Fetch all projects with attached `skills` | Query: `search`, `category`, `status` | `200 OK`, `500 Server Error` |
| **`GET`** | `/api/projects/:id` | Retrieve single project with `skills` | Path: `:id` (positive integer) | `200 OK`, `400 Bad Request`, `404 Not Found`, `500 Server Error` |
| **`POST`** | `/api/projects` | Create project & insert related skills | Body: JSON (see schema below) | `201 Created`, `400 Bad Request`, `500 Server Error` |
| **`PUT`** | `/api/projects/:id` | Update project & sync related skills | Path: `:id`, Body: JSON | `200 OK`, `400 Bad Request`, `404 Not Found`, `500 Server Error` |
| **`DELETE`**| `/api/projects/:id` | Delete project & cascade child skills | Path: `:id` (positive integer) | `200 OK`, `400 Bad Request`, `404 Not Found`, `500 Server Error` |

### Illustrative JSON Request & Response Formats

> **Note on Responses:** The success response examples below are **illustrative**. Dynamic fields such as auto-incremented primary keys (`id`) and SQLite timestamps (`created_at`) depend on the actual database state and the exact moment records are inserted.

#### 1. Create a Project (`POST /api/projects`)
**Request Body:**
```json
{
  "title": "Autonomous Campus Delivery Robot",
  "description": "Building an autonomous ground rover using ROS and LiDAR sensors for delivering library books.",
  "category": "Hardware",
  "team_size": 4,
  "contact_email": "robotics.club@campus.edu",
  "status": "Open",
  "skills": ["C++", "ROS", "Python", "LiDAR"]
}
```

**Success Response (`201 Created`):**
```json
{
  "id": 2,
  "title": "Autonomous Campus Delivery Robot",
  "description": "Building an autonomous ground rover using ROS and LiDAR sensors for delivering library books.",
  "category": "Hardware",
  "team_size": 4,
  "contact_email": "robotics.club@campus.edu",
  "status": "Open",
  "created_at": "2026-10-25 17:00:00",
  "skills": [
    "C++",
    "ROS",
    "Python",
    "LiDAR"
  ]
}
```

#### 2. Validation Error Response (`400 Bad Request`)
If invalid data is submitted (e.g. title too short):
```json
{
  "error": "Project title is required and must be at least 3 characters long."
}
```

#### 3. Delete a Project (`DELETE /api/projects/2`)
**Success Response (`200 OK`):**
```json
{
  "message": "Project deleted successfully.",
  "id": 2
}
```

#### 4. Invalid ID or Not Found Responses
* When `:id` is not a positive integer (`GET /api/projects/abc`):
  ```json
  { "error": "Invalid project ID." }
  ```
  *(HTTP `400 Bad Request`)*
* When project does not exist (`GET /api/projects/999`):
  ```json
  { "error": "Project not found." }
  ```
  *(HTTP `404 Not Found`)*

---

## Skill-Based Recommendation Algorithm

The recommendation engine is executed in the browser (`public/app.js`) using temporary user-entered skills in the active page session. It provides instant matching feedback without saving or persisting student profiles in the database:

1. **Input Normalization & Deduplication (`parseSkillsList`):**
   * Raw input: `"python,  REACT, Node.js, python"`
   * Trims whitespace and converts to lowercase: `['python', 'react', 'node.js']`.
   * Deduplicates using a JavaScript `Set`.
2. **Project Skill Matching (`calculateProjectMatch`):**
   * Normalizes project required skills to lowercase unique tokens.
   * Compares the set intersection between student skills and required project skills.
3. **Score Calculation Formula:**
   $$\text{Match Percentage} = \text{round}\left(\frac{\text{Number of Matching Unique Required Skills}}{\text{Total Unique Required Skills in Project}} \times 100\right)$$
4. **Ranking & Display (`sortProjectsByMatch`):**
   * Projects are ordered from highest percentage down to lowest.
   * **No Prerequisites Handling:** Projects with 0 required skills display an **"🌟 Open to All Skills"** badge (assigned an internal rank of 49.9 to display alongside partial matches without dividing by zero).
   * **Zero Match Handling:** Projects with 0% match remain visible at the bottom of the list with a gray `"0% Match"` badge.
   * **Skill Highlighting:** Matched skills display a green badge with a checkmark (`✓ Skill`), while unmatched required skills display normally.

---

## Project Folder Structure

```text
ProjectMatch/
├── db/
│   ├── database.js          # SQLite connection, PRAGMA foreign_keys, schema initialization
│   └── verify.js            # Automated DB integrity check and idempotent sample seeder
├── public/
│   ├── app.js               # Client-side logic (Fetch API, CRUD, Sorting, Skill Matcher)
│   ├── index.html           # Landing page with embedded Project Hub UI
│   └── style.css            # Responsive styles, CSS variables, modal dialogs, toast alerts
├── database.sqlite          # Persistent SQLite database file (created automatically)
├── package.json             # Scripts ("start", "verify-db"), metadata, and dependencies
├── package-lock.json        # NPM dependency tree lockfile
├── server.js                # Express.js REST API server, transaction handling, static server
└── README.md                # Project documentation
```

---

## Verification & Testing Guide

### 1. Database Diagnostic Script
Run in PowerShell:
```powershell
npm run verify-db
```
* **What it verifies:**
  1. Foreign key enforcement is active (`PRAGMA foreign_keys = ON`).
  2. Tables `projects` and `project_skills` exist in `database.sqlite`.
  3. Checks for sample project (`Smart Campus Attendance System`); inserts it if missing, or reports existing ID without duplicating.
  4. Verifies `JOIN` query retrieval.
  5. Attempts an invalid foreign key insert (`project_id: 999999`) and verifies rejection.

### 2. Manual Browser Verification Steps
1. Run `npm start` and visit **`http://localhost:3000`**.
2. **Read:** Confirm the sample project card renders in `#project-hub` with category, team size, contact email, status, and skill tags.
3. **Search & Filter:** Type `Attendance` in search; test category dropdown (*Web, AI/ML*) and recruitment status dropdown (*Open, Closed*).
4. **Sorting:** Select *Title A-Z*, *Title Z-A*, *Team size: smallest first*, *Team size: largest first*, *Oldest first*, and *Newest first*.
5. **Skill Matcher:** In the Smart Skill Matcher bar, enter `sqlite, node.js` and click **"Find Matches"**. Verify the `67% Match` badge appears on the sample project card, and `✓ Node.js` and `✓ SQLite` turn green. Click **"✕ Clear Match"** to restore default order.
6. **Create (`POST`):** Click **"+ Post a Project"**, fill in all required fields, click **"Create Project"**, and observe the card appear and persist across page refreshes.
7. **Update (`PUT`):** Click **"✏️ Edit"** on a card, update description or change status to *Closed*, and save.
8. **Delete (`DELETE`):** Click **"🗑️ Delete"**, confirm the modal prompt, and observe card removal from both the page and `database.sqlite`.

---

## Known Limitations & Future Scope

This project was built as an academic evaluation mini-project. The following architectural limitations are recognized:

* **No User Authentication or Role Management:** There is no user registration, login, session tokens (JWT), or role-based access control. Any user visiting the site can create, edit, or delete any project.
* **No Persistent Student Profiles:** The Skill Matcher uses temporary user-entered skills in the current browser page session. It does not create, save, or link student accounts or profiles to `database.sqlite`. Refreshing the page returns the view to the default state.
* **No In-App Messaging:** Team communication relies on external `mailto:` links to the project contact email.
* **No Automated Unit Test Harness:** `package.json` contains no test runner (e.g. Jest or Mocha); `npm test` outputs `"Error: no test specified"`. Testing is conducted via `npm run verify-db` and manual API / browser tests.
* **Single-Process SQLite Storage:** Relies on local file-based SQLite with synchronous writes (`DatabaseSync`), designed for single-server development and evaluation rather than high-concurrency cloud clusters.

---

## Course Evaluation Information
* **Course:** EC4307 Web Application Development
* **Project Name:** ProjectMatch
* **Evaluation Scope:** Full CRUD operations, persistent relational database, two-layer validation, responsive UI, search/filter/sort, and skill-based matching.
