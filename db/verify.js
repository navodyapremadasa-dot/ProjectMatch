const db = require("./database");

console.log("==========================================");
console.log("  ProjectMatch - Database Verification   ");
console.log("==========================================\n");

const EXPECTED_SAMPLE_SKILLS = ["Node.js", "SQLite", "UI/UX"];

try {
  // 1. Verify Foreign Key Enforcement
  const fkStatus = db.prepare("PRAGMA foreign_keys;").get();
  const isFkEnabled = fkStatus && (fkStatus.foreign_keys === 1 || Object.values(fkStatus)[0] === 1);

  if (!isFkEnabled) {
    throw new Error("Foreign Key Enforcement is DISABLED (PRAGMA foreign_keys = 0). Relational integrity verification failed.");
  }
  console.log("✓ Foreign Key Enforcement : ENABLED (PRAGMA foreign_keys = ON)");

  // 2. Verify Table Existence
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('projects', 'project_skills', 'users', 'sessions') ORDER BY name;")
    .all()
    .map((row) => row.name);

  console.log(`✓ Tables Verified          : ${tables.join(", ")}`);

  if (!tables.includes("projects") || !tables.includes("project_skills")) {
    throw new Error("One or more required core tables are missing from the schema.");
  }

  const authTables = ["users", "sessions"].filter((t) => tables.includes(t));
  if (authTables.length > 0) {
    console.log(`✓ Auth Tables Verified     : ${authTables.join(", ")}`);
  }

  const projectCols = db.prepare("PRAGMA table_info(projects);").all().map((c) => c.name);
  if (projectCols.includes("owner_id")) {
    console.log("✓ Column Verified          : projects.owner_id (ready for ownership)");
  }

  // 3. Safe Sample Record Check (Prevents duplicate records when run repeatedly)
  const sampleTitle = "Smart Campus Attendance System";
  const existingProject = db
    .prepare("SELECT * FROM projects WHERE title = ?")
    .get(sampleTitle);

  let projectId;

  if (existingProject) {
    projectId = existingProject.id;
    console.log(`✓ Sample Record Status     : Exists (Project ID: ${projectId}) - No duplicate created.`);

    // Verify if existing sample project has all expected skills without altering data
    const currentSkills = db
      .prepare("SELECT skill_name FROM project_skills WHERE project_id = ?")
      .all(projectId)
      .map((s) => s.skill_name);

    const missingSkills = EXPECTED_SAMPLE_SKILLS.filter((s) => !currentSkills.includes(s));
    if (missingSkills.length > 0) {
      console.warn(`⚠ Sample Skills Warning    : Existing sample project is missing expected skill(s): ${missingSkills.join(", ")} (existing data preserved without automatic changes).`);
    } else {
      console.log(`✓ Sample Skills Status     : All expected skills verified (${EXPECTED_SAMPLE_SKILLS.join(", ")}).`);
    }
  } else {
    // Insert new sample project
    const insertProject = db.prepare(`
      INSERT INTO projects (title, description, category, team_size, contact_email, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertProject.run(
      sampleTitle,
      "An automated student attendance tracker using QR codes and university WiFi logging.",
      "Web",
      3,
      "sample.student@campus.edu",
      "Open"
    );

    const created = db.prepare("SELECT id FROM projects WHERE title = ?").get(sampleTitle);
    projectId = created.id;

    // Insert sample skills for this newly created project
    const insertSkill = db.prepare("INSERT INTO project_skills (project_id, skill_name) VALUES (?, ?)");
    for (const skill of EXPECTED_SAMPLE_SKILLS) {
      insertSkill.run(projectId, skill);
    }

    console.log(`✓ Sample Record Status     : Created successfully (Project ID: ${projectId}).`);
  }

  // 4. Verify Read & Join
  const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId);
  const skills = db
    .prepare("SELECT skill_name FROM project_skills WHERE project_id = ?")
    .all(projectId)
    .map((s) => s.skill_name);

  console.log("\n--- Retrieved Project Details ---");
  console.log(`• ID          : ${project.id}`);
  console.log(`• Title       : ${project.title}`);
  console.log(`• Category    : ${project.category}`);
  console.log(`• Team Size   : ${project.team_size}`);
  console.log(`• Contact     : ${project.contact_email}`);
  console.log(`• Status      : ${project.status}`);
  console.log(`• Owner ID    : ${project.owner_id === null || project.owner_id === undefined ? "NULL (Community Project)" : project.owner_id}`);
  console.log(`• Skills      : ${skills.length > 0 ? skills.join(", ") : "(None)"}`);

  // 5. Verify Foreign Key Constraint Safety Check
  const fkCheckAgain = db.prepare("PRAGMA foreign_keys;").get();
  const isFkStillEnabled = fkCheckAgain && (fkCheckAgain.foreign_keys === 1 || Object.values(fkCheckAgain)[0] === 1);
  if (!isFkStillEnabled) {
    throw new Error("Foreign Key Enforcement is DISABLED prior to relational integrity test. Verification failed.");
  }

  // Dynamically determine a confirmed non-existent project_id
  const maxIdRow = db.prepare("SELECT COALESCE(MAX(id), 0) + 1 AS unused_id FROM projects;").get();
  const nonExistentProjectId = maxIdRow ? maxIdRow.unused_id : 1;

  const idExists = db.prepare("SELECT id FROM projects WHERE id = ?;").get(nonExistentProjectId);
  if (idExists) {
    throw new Error(`Failed to establish a non-existent project_id: ID ${nonExistentProjectId} already exists.`);
  }

  const testSkillName = `InvalidFkTestSkill_${Date.now()}`;
  let fkBlocked = false;

  // Use a savepoint to ensure isolation and guaranteed rollback
  db.exec("SAVEPOINT fk_test;");
  try {
    const invalidSkillInsert = db.prepare("INSERT INTO project_skills (project_id, skill_name) VALUES (?, ?);");
    invalidSkillInsert.run(nonExistentProjectId, testSkillName);
    fkBlocked = false; // Unexpected: orphan row was accepted without error
  } catch (err) {
    // Pass ONLY if the rejection was specifically caused by a foreign-key constraint violation
    const isFkViolation =
      (err.message && /foreign key constraint failed/i.test(err.message)) ||
      err.code === "SQLITE_CONSTRAINT_FOREIGNKEY";

    if (isFkViolation) {
      fkBlocked = true;
    } else {
      throw new Error(`Relational Integrity Test FAILED: Insert rejected by unexpected error instead of foreign-key constraint: ${err.message}`);
    }
  } finally {
    try {
      db.exec("ROLLBACK TO SAVEPOINT fk_test;");
      db.exec("RELEASE SAVEPOINT fk_test;");
    } catch (cleanupErr) {
      throw new Error(`Savepoint cleanup failed for 'fk_test': ${cleanupErr.message}`);
    }
  }

  // Verify foreign-key constraint actually rejected the insert
  if (!fkBlocked) {
    throw new Error("Relational Integrity Test FAILED: SQLite allowed inserting an orphan child record into 'project_skills' without a valid 'project_id'.");
  }

  // Verify that no temporary test record was persisted after savepoint rollback/release
  const orphanCheck = db
    .prepare("SELECT count(*) as count FROM project_skills WHERE project_id = ? AND skill_name = ?;")
    .get(nonExistentProjectId, testSkillName);

  if (orphanCheck && orphanCheck.count > 0) {
    throw new Error(`Relational Integrity Test FAILED: Temporary test record was persisted in 'project_skills' (${orphanCheck.count} row(s) found).`);
  }

  console.log("\n✓ Relational Integrity     : Verified (Foreign-key constraint specifically rejected orphan child record; 0 test records persisted).");

  console.log("\n==========================================");
  console.log("  Database check PASSED! Ready for APIs. ");
  console.log("==========================================\n");
} catch (error) {
  console.error("\n❌ Database Verification Failed:", error.message);
  process.exit(1);
}
