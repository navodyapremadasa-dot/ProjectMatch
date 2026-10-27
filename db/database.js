const { DatabaseSync } = require("node:sqlite");
const path = require("path");

// Resolve absolute path to database.sqlite in the project root
const dbPath = path.join(__dirname, "..", "database.sqlite");

// Open or create the persistent SQLite database file
const db = new DatabaseSync(dbPath);

// Enable foreign key constraint enforcement
db.exec("PRAGMA foreign_keys = ON;");

// Initialize core relational tables
db.exec(`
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
`);

module.exports = db;
