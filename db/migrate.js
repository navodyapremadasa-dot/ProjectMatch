/**
 * ProjectMatch - Database Migration Script: Auth & Ownership
 * -----------------------------------------------------------
 * PREREQUISITE:
 *   The Node.js application server ('npm start') must be STOPPED
 *   before running this migration so no active connections or file locks
 *   interfere with the SQLite database file.
 *
 * SAFETY GUARANTEES:
 *   1. Pre-Migration Sample Project Verification: Requires the existing
 *      'Smart Campus Attendance System' sample project to be found before
 *      any backup or changes occur. If missing, aborts immediately.
 *   2. Pre-Migration Schema & Constraint Validation: Uses SQLite PRAGMAs
 *      (table_info, index_list, index_info, foreign_key_list) to verify existing
 *      tables contain all required columns, primary keys, NOT NULL flags, and constraints:
 *        - users.id must be the PRIMARY KEY
 *        - users required fields must be NOT NULL (full_name, email, student_index,
 *          password_hash, password_salt, password_n, password_r, password_p)
 *        - users.email must be UNIQUE
 *        - users.student_index must be UNIQUE
 *        - sessions.id must be the PRIMARY KEY
 *        - sessions.user_id must be NOT NULL
 *        - sessions.user_id must reference users(id) ON DELETE CASCADE
 *        - projects.owner_id (when present) must reference users(id) ON DELETE SET NULL
 *      Incompatible schemas halt immediately before creating a backup or modifying files.
 *   3. Captures baseline project & skill metrics using a short-lived read-only connection.
 *   4. Preserves existing project ownership across the entire dataset:
 *      - If projects.owner_id already exists, the id and owner_id of EVERY pre-existing
 *        project (including NULL values) are captured and strictly verified to remain unchanged.
 *      - If projects.owner_id is newly added, EVERY pre-existing project is verified to have
 *        owner_id = NULL (preserving them as legacy Community Projects).
 *      - The sample project's title and owner_id are also individually verified.
 *   5. Closes read-only connection before creating the backup.
 *   6. Creates an exclusive, non-overwriting backup using COPYFILE_EXCL.
 *   7. Verifies the backup is non-empty and passes SQLite PRAGMA quick_check.
 *   8. Executes schema changes inside an atomic transaction (BEGIN ... COMMIT/ROLLBACK).
 *   9. Verifies that all pre-existing records and the sample project are preserved intact.
 *  10. Pre-Commit Constraint Validation: Re-verifies all schema columns, primary keys,
 *      NOT NULL constraints, unique constraints, and foreign keys before committing.
 *  11. Idempotent: Exits cleanly without modifying files if already fully migrated.
 */

const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("path");

const dbPath = path.join(__dirname, "..", "database.sqlite");
const SAMPLE_PROJECT_TITLE = "Smart Campus Attendance System";

// Required column lists for schema compatibility checks
const REQUIRED_USER_COLUMNS = [
  "id",
  "full_name",
  "email",
  "student_index",
  "password_hash",
  "password_salt",
  "password_n",
  "password_r",
  "password_p",
  "created_at"
];

// Required fields in users that must be NOT NULL in the intended schema
const REQUIRED_USER_NOT_NULL_COLUMNS = [
  "full_name",
  "email",
  "student_index",
  "password_hash",
  "password_salt",
  "password_n",
  "password_r",
  "password_p"
];

const REQUIRED_SESSION_COLUMNS = [
  "id",
  "user_id",
  "expires_at",
  "created_at"
];

console.log("====================================================");
console.log("  ProjectMatch - Database Migration: Auth & Ownership");
console.log("====================================================");
console.log("NOTE: Ensure the application server ('npm start') is");
console.log("STOPPED before running this migration to avoid file locks.\n");

/**
 * Creates an exclusive, non-overwriting backup of the database file.
 * If database.sqlite.bak exists, generates unique timestamped alternatives.
 */
function createExclusiveBackup(sourcePath) {
  const dir = path.dirname(sourcePath);
  const baseName = "database.sqlite.bak";
  const defaultBackupPath = path.join(dir, baseName);

  let candidatePath = defaultBackupPath;
  let attempts = 0;

  while (attempts < 100) {
    if (attempts > 0 || fs.existsSync(candidatePath)) {
      const now = new Date();
      const dateStr = now
        .toISOString()
        .replace(/T/, "_")
        .replace(/[:.]/g, "-")
        .replace(/Z/, "");
      const suffix = attempts > 1 ? `_${attempts}` : "";
      candidatePath = path.join(dir, `${baseName}.${dateStr}${suffix}`);
    }

    try {
      // COPYFILE_EXCL fails with EEXIST if the file already exists (OS-level atomicity)
      fs.copyFileSync(sourcePath, candidatePath, fs.constants.COPYFILE_EXCL);
      return candidatePath;
    } catch (err) {
      if (err.code === "EEXIST") {
        attempts++;
        continue;
      }
      throw err;
    }
  }

  throw new Error("Unable to create a unique backup filename after 100 attempts.");
}

/**
 * Validates the backup using SQLite's PRAGMA quick_check.
 */
function verifyBackupIntegrity(backupPath) {
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup file does not exist: ${backupPath}`);
  }

  const stat = fs.statSync(backupPath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`Backup file is invalid or empty (0 bytes): ${backupPath}`);
  }

  // Open temporary read-only connection to the backup to verify SQLite structure
  const backupDb = new DatabaseSync(backupPath, { readOnly: true });
  try {
    const checkRow = backupDb.prepare("PRAGMA quick_check;").get();
    const result = checkRow ? checkRow.quick_check || Object.values(checkRow)[0] : null;
    if (result !== "ok") {
      throw new Error(`Backup SQLite integrity check failed with: ${result}`);
    }
  } finally {
    backupDb.close();
  }

  return stat.size;
}

/**
 * Checks whether a given column in a table has a single-column UNIQUE constraint or unique index.
 * Uses SQLite PRAGMA index_list and PRAGMA index_info.
 */
function hasUniqueConstraint(dbInstance, tableName, columnName) {
  const safeTable = tableName.replace(/'/g, "''");
  const indexes = dbInstance.prepare(`PRAGMA index_list('${safeTable}');`).all();
  for (const idx of indexes) {
    if (Number(idx.unique) === 1) {
      const safeIndex = idx.name.replace(/'/g, "''");
      const cols = dbInstance.prepare(`PRAGMA index_info('${safeIndex}');`).all();
      if (cols.length === 1 && cols[0].name === columnName) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks whether a foreign key constraint exists from tableName(fromCol) to targetTable(toCol) with expected onDelete action.
 * Uses SQLite PRAGMA foreign_key_list.
 */
function hasForeignKeyConstraint(dbInstance, tableName, fromCol, targetTable, toCol, expectedOnDelete) {
  const safeTable = tableName.replace(/'/g, "''");
  const fks = dbInstance.prepare(`PRAGMA foreign_key_list('${safeTable}');`).all();
  return fks.some(
    (fk) =>
      fk.from === fromCol &&
      fk.table &&
      fk.table.toLowerCase() === targetTable.toLowerCase() &&
      fk.to === toCol &&
      fk.on_delete &&
      fk.on_delete.toUpperCase() === expectedOnDelete.toUpperCase()
  );
}

try {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database file not found at: ${dbPath}`);
  }

  // ================================================================
  // 1. Pre-Migration Inspection (Short-lived Read-Only Connection)
  // ================================================================
  let needsMigration = false;
  const missingComponents = [];
  let preProjectCount = 0;
  let preSkillsCount = 0;
  let preHadOwnerId = false;
  let preProjects = [];
  let preSampleProject = null;

  {
    const inspectDb = new DatabaseSync(dbPath, { readOnly: true });
    try {
      // Core tables check
      const coreTables = inspectDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('projects', 'project_skills');")
        .all()
        .map((r) => r.name);

      if (!coreTables.includes("projects") || !coreTables.includes("project_skills")) {
        throw new Error("Core tables 'projects' and/or 'project_skills' are missing. Cannot proceed with auth migration.");
      }

      // Existing tables check
      const existingTables = inspectDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'sessions');")
        .all()
        .map((row) => row.name);

      const hasUsersTable = existingTables.includes("users");
      const hasSessionsTable = existingTables.includes("sessions");

      // Validate schema completeness and constraints of 'users' table if it exists
      if (hasUsersTable) {
        const userTableInfo = inspectDb.prepare("PRAGMA table_info(users);").all();
        const userColMap = new Map(userTableInfo.map((c) => [c.name, c]));

        const missingUserCols = REQUIRED_USER_COLUMNS.filter((c) => !userColMap.has(c));
        if (missingUserCols.length > 0) {
          throw new Error(
            `Incompatible schema: Table 'users' exists but is missing required column(s): ${missingUserCols.join(", ")}. Migration aborted without modifying the database.`
          );
        }

        // Verify users.id is primary key
        const userIdCol = userColMap.get("id");
        if (!userIdCol || Number(userIdCol.pk) < 1) {
          throw new Error(
            "Incompatible schema: Table 'users' exists but column 'id' is not the primary key. Migration aborted without modifying the database."
          );
        }

        // Verify required users fields defined as NOT NULL are actually NOT NULL
        for (const colName of REQUIRED_USER_NOT_NULL_COLUMNS) {
          const col = userColMap.get(colName);
          if (!col || Number(col.notnull) !== 1) {
            throw new Error(
              `Incompatible schema: Table 'users' exists but column '${colName}' is not defined as NOT NULL. Migration aborted without modifying the database.`
            );
          }
        }

        // Verify users unique constraints
        if (!hasUniqueConstraint(inspectDb, "users", "email")) {
          throw new Error(
            "Incompatible schema: Table 'users' exists but column 'email' is missing required UNIQUE constraint. Migration aborted without modifying the database."
          );
        }
        if (!hasUniqueConstraint(inspectDb, "users", "student_index")) {
          throw new Error(
            "Incompatible schema: Table 'users' exists but column 'student_index' is missing required UNIQUE constraint. Migration aborted without modifying the database."
          );
        }
      } else {
        needsMigration = true;
        missingComponents.push("table 'users'");
      }

      // Validate schema completeness and constraints of 'sessions' table if it exists
      if (hasSessionsTable) {
        const sessionTableInfo = inspectDb.prepare("PRAGMA table_info(sessions);").all();
        const sessionColMap = new Map(sessionTableInfo.map((c) => [c.name, c]));

        const missingSessionCols = REQUIRED_SESSION_COLUMNS.filter((c) => !sessionColMap.has(c));
        if (missingSessionCols.length > 0) {
          throw new Error(
            `Incompatible schema: Table 'sessions' exists but is missing required column(s): ${missingSessionCols.join(", ")}. Migration aborted without modifying the database.`
          );
        }

        // Verify sessions.id is primary key
        const sessionIdCol = sessionColMap.get("id");
        if (!sessionIdCol || Number(sessionIdCol.pk) < 1) {
          throw new Error(
            "Incompatible schema: Table 'sessions' exists but column 'id' is not the primary key. Migration aborted without modifying the database."
          );
        }

        // Verify sessions.user_id is NOT NULL
        const sessionUserIdCol = sessionColMap.get("user_id");
        if (!sessionUserIdCol || Number(sessionUserIdCol.notnull) !== 1) {
          throw new Error(
            "Incompatible schema: Table 'sessions' exists but column 'user_id' is not defined as NOT NULL. Migration aborted without modifying the database."
          );
        }

        // Verify sessions foreign key constraint
        if (!hasForeignKeyConstraint(inspectDb, "sessions", "user_id", "users", "id", "CASCADE")) {
          throw new Error(
            "Incompatible schema: Table 'sessions' exists but foreign key 'user_id' -> 'users(id) ON DELETE CASCADE' is missing or incompatible. Migration aborted without modifying the database."
          );
        }
      } else {
        needsMigration = true;
        missingComponents.push("table 'sessions'");
      }

      // Check for owner_id column in projects and validate constraint if present
      const projectCols = inspectDb
        .prepare("PRAGMA table_info(projects);")
        .all()
        .map((col) => col.name);

      preHadOwnerId = projectCols.includes("owner_id");
      if (preHadOwnerId) {
        if (!hasForeignKeyConstraint(inspectDb, "projects", "owner_id", "users", "id", "SET NULL")) {
          throw new Error(
            "Incompatible schema: Column 'projects.owner_id' exists but is missing required foreign key constraint 'owner_id' -> 'users(id) ON DELETE SET NULL'. Migration aborted without modifying the database."
          );
        }
      } else {
        needsMigration = true;
        missingComponents.push("column 'projects.owner_id'");
      }

      // Capture pre-migration baseline metrics
      preProjectCount = inspectDb.prepare("SELECT count(*) as count FROM projects;").get().count;
      preSkillsCount = inspectDb.prepare("SELECT count(*) as count FROM project_skills;").get().count;

      // Capture id and owner_id for every existing project across the dataset
      if (preHadOwnerId) {
        preProjects = inspectDb
          .prepare("SELECT id, owner_id FROM projects ORDER BY id ASC;")
          .all()
          .map((row) => ({ id: row.id, owner_id: row.owner_id }));
      } else {
        preProjects = inspectDb
          .prepare("SELECT id FROM projects ORDER BY id ASC;")
          .all()
          .map((row) => ({ id: row.id, owner_id: null }));
      }

      // Locate required sample project by title (MANDATORY REQUIREMENT)
      const sampleQuery = preHadOwnerId
        ? "SELECT id, title, owner_id FROM projects WHERE title = ?;"
        : "SELECT id, title FROM projects WHERE title = ?;";

      const sampleRow = inspectDb.prepare(sampleQuery).get(SAMPLE_PROJECT_TITLE);

      if (!sampleRow) {
        throw new Error(
          `Pre-migration check failed: Required sample project '${SAMPLE_PROJECT_TITLE}' was not found in 'projects'. Migration aborted to prevent data inconsistency.`
        );
      }

      preSampleProject = {
        id: sampleRow.id,
        title: sampleRow.title,
        owner_id: preHadOwnerId ? sampleRow.owner_id : null
      };
    } finally {
      inspectDb.close(); // Connection closed before backup or write operations
    }
  }

  // Idempotency check: Exit cleanly if no migration is required
  if (!needsMigration) {
    console.log("✓ Schema Status  : Up to date. 'users', 'sessions', and 'projects.owner_id' fully verified.");
    console.log("✓ Primary Keys   : users(id PK), sessions(id PK)");
    console.log("✓ NOT NULL Status: users(required fields NOT NULL), sessions(user_id NOT NULL)");
    console.log("✓ Constraints    : users(email UNIQUE, student_index UNIQUE), sessions(user_id CASCADE), projects(owner_id SET NULL)");
    console.log("✓ Backup Status  : Skipped (no schema alterations needed).\n");
    console.log("====================================================");
    console.log("  Database is already up to date. Ready for auth.   ");
    console.log("====================================================\n");
    process.exit(0);
  }

  console.log(`• Migration needed: ${missingComponents.join(", ")}.`);

  // ================================================================
  // 2. Create & Verify Non-Overwriting Backup
  // ================================================================
  const backupPath = createExclusiveBackup(dbPath);
  const backupSize = verifyBackupIntegrity(backupPath);

  console.log(`✓ Backup Created : ${path.basename(backupPath)} (${backupSize} bytes)`);
  console.log("✓ Backup Verified: Non-empty & passed PRAGMA quick_check = 'ok'");

  // ================================================================
  // 3. Atomic Migration Execution in a Transaction
  // ================================================================
  const db = new DatabaseSync(dbPath);
  let inTransaction = false;

  try {
    db.exec("PRAGMA foreign_keys = ON;");

    db.exec("BEGIN TRANSACTION;");
    inTransaction = true;

    // Step A: Users table
    db.exec(`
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
    `);
    console.log("✓ Table Verified : users");

    // Step B: Sessions table (stores SHA-256 hash of token, references users)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log("✓ Table Verified : sessions");

    // Step C: Add owner_id to projects if not present
    const currentCols = db.prepare("PRAGMA table_info(projects);").all().map((c) => c.name);
    if (!currentCols.includes("owner_id")) {
      db.exec("ALTER TABLE projects ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;");
      console.log("✓ Column Added   : projects.owner_id (INTEGER REFERENCES users(id) ON DELETE SET NULL)");
    } else {
      console.log("✓ Column Verified: projects.owner_id already exists");
    }

    // ================================================================
    // 4. Pre-Commit Validation & Data Preservation Verification
    // ================================================================
    // A. Verify users table schema, primary key, NOT NULL flags, and unique constraints
    const postUserTableInfo = db.prepare("PRAGMA table_info(users);").all();
    const postUserColMap = new Map(postUserTableInfo.map((c) => [c.name, c]));

    const missingPostUserCols = REQUIRED_USER_COLUMNS.filter((c) => !postUserColMap.has(c));
    if (missingPostUserCols.length > 0) {
      throw new Error(`Verification failed: 'users' table is missing columns: ${missingPostUserCols.join(", ")}`);
    }

    const postUserIdCol = postUserColMap.get("id");
    if (!postUserIdCol || Number(postUserIdCol.pk) < 1) {
      throw new Error("Verification failed: 'users.id' is not the primary key.");
    }

    for (const colName of REQUIRED_USER_NOT_NULL_COLUMNS) {
      const col = postUserColMap.get(colName);
      if (!col || Number(col.notnull) !== 1) {
        throw new Error(`Verification failed: 'users.${colName}' is not defined as NOT NULL.`);
      }
    }

    if (!hasUniqueConstraint(db, "users", "email")) {
      throw new Error("Verification failed: 'users.email' is missing required UNIQUE constraint.");
    }
    if (!hasUniqueConstraint(db, "users", "student_index")) {
      throw new Error("Verification failed: 'users.student_index' is missing required UNIQUE constraint.");
    }

    // B. Verify sessions table schema, primary key, NOT NULL flags, and foreign key constraint
    const postSessionTableInfo = db.prepare("PRAGMA table_info(sessions);").all();
    const postSessionColMap = new Map(postSessionTableInfo.map((c) => [c.name, c]));

    const missingPostSessionCols = REQUIRED_SESSION_COLUMNS.filter((c) => !postSessionColMap.has(c));
    if (missingPostSessionCols.length > 0) {
      throw new Error(`Verification failed: 'sessions' table is missing columns: ${missingPostSessionCols.join(", ")}`);
    }

    const postSessionIdCol = postSessionColMap.get("id");
    if (!postSessionIdCol || Number(postSessionIdCol.pk) < 1) {
      throw new Error("Verification failed: 'sessions.id' is not the primary key.");
    }

    const postSessionUserIdCol = postSessionColMap.get("user_id");
    if (!postSessionUserIdCol || Number(postSessionUserIdCol.notnull) !== 1) {
      throw new Error("Verification failed: 'sessions.user_id' is not defined as NOT NULL.");
    }

    if (!hasForeignKeyConstraint(db, "sessions", "user_id", "users", "id", "CASCADE")) {
      throw new Error("Verification failed: 'sessions.user_id' foreign key constraint to 'users(id) ON DELETE CASCADE' is missing or invalid.");
    }

    // C. Verify owner_id column and foreign key constraint
    const postCols = db.prepare("PRAGMA table_info(projects);").all().map((c) => c.name);
    if (!postCols.includes("owner_id")) {
      throw new Error("Verification failed: Column 'owner_id' is missing from 'projects' table after execution.");
    }
    if (!hasForeignKeyConstraint(db, "projects", "owner_id", "users", "id", "SET NULL")) {
      throw new Error("Verification failed: 'projects.owner_id' foreign key constraint to 'users(id) ON DELETE SET NULL' is missing or invalid.");
    }

    // D. Verify project and skill record counts match baseline
    const postProjectCount = db.prepare("SELECT count(*) as count FROM projects;").get().count;
    const postSkillsCount = db.prepare("SELECT count(*) as count FROM project_skills;").get().count;

    if (postProjectCount !== preProjectCount) {
      throw new Error(`Data preservation failure: Projects count changed from ${preProjectCount} to ${postProjectCount}.`);
    }

    if (postSkillsCount !== preSkillsCount) {
      throw new Error(`Data preservation failure: Skills count changed from ${preSkillsCount} to ${postSkillsCount}.`);
    }

    // E. Verify that every pre-existing project still exists and retains its exact owner_id (or NULL if newly added)
    for (const preProj of preProjects) {
      const postProj = db.prepare("SELECT id, owner_id FROM projects WHERE id = ?;").get(preProj.id);
      if (!postProj) {
        throw new Error(`Data preservation failure: Pre-existing project (ID: ${preProj.id}) was not found after migration.`);
      }

      if (preHadOwnerId) {
        // Must remain exactly what it was before migration (never reset or overwritten, including NULL)
        if (postProj.owner_id !== preProj.owner_id) {
          throw new Error(
            `Data preservation failure: Project ID ${preProj.id} owner_id changed from ${preProj.owner_id} to ${postProj.owner_id}.`
          );
        }
      } else {
        // Newly added column must be NULL for all pre-existing legacy projects
        if (postProj.owner_id !== null) {
          throw new Error(
            `Data preservation failure: Newly added owner_id for pre-existing project ID ${preProj.id} must be NULL, but was ${postProj.owner_id}.`
          );
        }
      }
    }

    // F. Verify the sample project record and its title/owner_id preservation specifically
    const postSample = db
      .prepare("SELECT id, title, owner_id FROM projects WHERE id = ?;")
      .get(preSampleProject.id);

    if (!postSample) {
      throw new Error(`Data preservation failure: Sample project (ID: ${preSampleProject.id}) was not found after migration.`);
    }

    if (postSample.title !== preSampleProject.title) {
      throw new Error(`Data preservation failure: Sample project title mismatch. Expected "${preSampleProject.title}", got "${postSample.title}".`);
    }

    if (preHadOwnerId) {
      if (postSample.owner_id !== preSampleProject.owner_id) {
        throw new Error(
          `Data preservation failure: Sample project owner_id changed from ${preSampleProject.owner_id} to ${postSample.owner_id}.`
        );
      }
    } else {
      if (postSample.owner_id !== null) {
        throw new Error(`Data preservation failure: Newly added owner_id for sample project must be NULL, but was ${postSample.owner_id}.`);
      }
    }

    console.log("\n--- Verification of Data Preservation ---");
    console.log(`• Total Projects Retained     : ${postProjectCount} (Matches baseline)`);
    console.log(`• Project Ownership Verified  : All ${preProjects.length} existing project(s) retained exact owner_id values (${preHadOwnerId ? "Preserved pre-existing values" : "All initialized to NULL"})`);
    console.log(`• Total Skills Retained       : ${postSkillsCount} (Matches baseline)`);
    console.log(`• Sample Project (ID ${postSample.id})     : "${postSample.title}" (Preserved)`);
    console.log(`• Sample Project owner_id     : ${postSample.owner_id === null ? "NULL (Community Project)" : postSample.owner_id} (Preserved)`);
    console.log("• Primary Keys Verified       : users(id), sessions(id)");
    console.log("• NOT NULL Constraints        : users(required fields), sessions(user_id)");
    console.log("• Unique Constraints Verified : users(email), users(student_index)");
    console.log("• Foreign Keys Verified       : sessions(user_id) -> CASCADE, projects(owner_id) -> SET NULL");

    // Commit only after all schema and data preservation verifications succeed
    db.exec("COMMIT;");
    inTransaction = false;

    console.log("\n====================================================");
    console.log("  Migration SUCCESSFUL! Database ready for auth.    ");
    console.log("====================================================\n");
  } catch (err) {
    if (inTransaction) {
      try {
        db.exec("ROLLBACK;");
        console.error("\n⚠ Transaction rolled back: No schema or data changes were committed.");
      } catch (rollbackErr) {
        console.error("Failed to rollback transaction:", rollbackErr.message);
      }
    }
    throw err;
  } finally {
    db.close();
  }
} catch (error) {
  console.error("\n❌ Migration Failed:", error.message);
  process.exit(1);
}
