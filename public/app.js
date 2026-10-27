/**
 * ProjectMatch - Client-Side Application Logic (app.js)
 * ----------------------------------------------------
 * Connects the UI to the backend REST API endpoints:
 *   GET    /api/auth/me        - Establish session user profile
 *   POST   /api/auth/register  - Register new university account
 *   POST   /api/auth/login     - Authenticate credentials
 *   POST   /api/auth/logout    - Revoke current session
 *   GET    /api/projects       - List & search projects (with owner names)
 *   GET    /api/projects/:id   - Fetch single project
 *   POST   /api/projects       - Create a new project (requires auth)
 *   PUT    /api/projects/:id   - Update project (owner only)
 *   DELETE /api/projects/:id   - Delete project (owner only)
 */

// Global State
const state = {
  currentUser: null, // { id, full_name, email, student_index, created_at } or null
  projects: [],
  editingId: null,
  deletingId: null,
  searchDebounceTimer: null,
  studentSkills: [],
  isMatchingActive: false,
  previousSortValue: "newest"
};

// DOM Element References
const DOM = {
  // Navigation & Auth Area
  navAuthArea: document.getElementById("navAuthArea"),

  // Hub Controls
  searchInput: document.getElementById("searchInput"),
  categoryFilter: document.getElementById("categoryFilter"),
  statusFilter: document.getElementById("statusFilter"),
  sortBySelect: document.getElementById("sortBySelect"),
  openCreateBtn: document.getElementById("openCreateBtn"),
  projectsCount: document.getElementById("projectsCount"),
  projectsGrid: document.getElementById("projectsGrid"),

  // Skill Matcher Controls
  studentSkillsInput: document.getElementById("studentSkillsInput"),
  findMatchesBtn: document.getElementById("findMatchesBtn"),
  clearMatchesBtn: document.getElementById("clearMatchesBtn"),
  matcherActiveBanner: document.getElementById("matcherActiveBanner"),
  activeSkillsList: document.getElementById("activeSkillsList"),

  // Auth Modal
  authModal: document.getElementById("authModal"),
  closeAuthModalBtn: document.getElementById("closeAuthModalBtn"),
  tabSignIn: document.getElementById("tabSignIn"),
  tabRegister: document.getElementById("tabRegister"),
  loginFormWrapper: document.getElementById("loginFormWrapper"),
  registerFormWrapper: document.getElementById("registerFormWrapper"),
  loginForm: document.getElementById("loginForm"),
  registerForm: document.getElementById("registerForm"),
  loginEmail: document.getElementById("loginEmail"),
  loginPassword: document.getElementById("loginPassword"),
  loginErrorMessage: document.getElementById("loginErrorMessage"),
  submitLoginBtn: document.getElementById("submitLoginBtn"),
  registerFullName: document.getElementById("registerFullName"),
  registerEmail: document.getElementById("registerEmail"),
  registerStudentIndex: document.getElementById("registerStudentIndex"),
  registerPassword: document.getElementById("registerPassword"),
  registerErrorMessage: document.getElementById("registerErrorMessage"),
  submitRegisterBtn: document.getElementById("submitRegisterBtn"),
  switchToRegister: document.getElementById("switchToRegister"),
  switchToLogin: document.getElementById("switchToLogin"),

  // Create / Edit Modal
  projectModal: document.getElementById("projectModal"),
  modalTitle: document.getElementById("modalTitle"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  cancelModalBtn: document.getElementById("cancelModalBtn"),
  projectForm: document.getElementById("projectForm"),
  formErrorMessage: document.getElementById("formErrorMessage"),
  submitProjectBtn: document.getElementById("submitProjectBtn"),

  // Form Fields
  projectTitle: document.getElementById("projectTitle"),
  projectCategory: document.getElementById("projectCategory"),
  projectTeamSize: document.getElementById("projectTeamSize"),
  projectEmail: document.getElementById("projectEmail"),
  projectStatus: document.getElementById("projectStatus"),
  projectSkills: document.getElementById("projectSkills"),
  projectDescription: document.getElementById("projectDescription"),

  // Delete Modal
  deleteModal: document.getElementById("deleteModal"),
  deleteProjectTitle: document.getElementById("deleteProjectTitle"),
  closeDeleteModalBtn: document.getElementById("closeDeleteModalBtn"),
  cancelDeleteBtn: document.getElementById("cancelDeleteBtn"),
  confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),

  // Toast Container
  toastContainer: document.getElementById("toastContainer")
};

// ==========================================
// Toast Notification System
// ==========================================
function showToast(message, type = "success") {
  if (!DOM.toastContainer) return;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${type === "success" ? "✓" : "⚠"}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="Close notification">&times;</button>
  `;

  // Close button handler
  toast.querySelector(".toast-close").addEventListener("click", () => {
    toast.classList.add("toast-hiding");
    setTimeout(() => toast.remove(), 250);
  });

  DOM.toastContainer.appendChild(toast);

  // Auto-dismiss after 3.8 seconds
  setTimeout(() => {
    if (toast.isConnected) {
      toast.classList.add("toast-hiding");
      setTimeout(() => toast.remove(), 250);
    }
  }, 3800);
}

// Helper to escape user text and prevent XSS
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ==========================================
// Authentication State & UI Management
// ==========================================

// Check initial authentication state from session cookie
async function checkAuthState() {
  try {
    const res = await fetch("/api/auth/me");
    if (!res.ok) {
      state.currentUser = null;
      renderNavAuth();
      return;
    }

    const data = await res.json();
    if (data.authenticated && data.user) {
      state.currentUser = data.user;
    } else {
      state.currentUser = null;
    }
  } catch (err) {
    console.error("Auth status verification failed:", err);
    state.currentUser = null;
  }
  renderNavAuth();
}

// Update navbar authentication controls based on state.currentUser
function renderNavAuth() {
  if (!DOM.navAuthArea) return;

  if (state.currentUser) {
    DOM.navAuthArea.innerHTML = `
      <div class="user-chip" title="${escapeHtml(state.currentUser.email)} (${escapeHtml(state.currentUser.student_index)})">
        <span class="user-avatar">👤</span>
        <span class="user-name">${escapeHtml(state.currentUser.full_name)}</span>
      </div>
      <button type="button" id="logoutBtn" class="secondary-button nav-logout-btn">Log Out</button>
    `;

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", handleLogout);
    }
  } else {
    DOM.navAuthArea.innerHTML = `
      <button type="button" id="openLoginBtn" class="nav-text-btn">Sign In</button>
      <button type="button" id="openRegisterBtn" class="nav-button">Register</button>
    `;

    const openLoginBtn = document.getElementById("openLoginBtn");
    const openRegisterBtn = document.getElementById("openRegisterBtn");
    if (openLoginBtn) openLoginBtn.addEventListener("click", () => openAuthModal("login"));
    if (openRegisterBtn) openRegisterBtn.addEventListener("click", () => openAuthModal("register"));
  }
}

// Open Auth Modal (switching to specified tab)
function openAuthModal(mode = "login") {
  if (!DOM.authModal) return;
  switchAuthTab(mode);
  DOM.authModal.hidden = false;

  if (mode === "login" && DOM.loginEmail) {
    DOM.loginEmail.focus();
  } else if (mode === "register" && DOM.registerFullName) {
    DOM.registerFullName.focus();
  }
}

// Close Auth Modal and reset input forms
function closeAuthModal() {
  if (!DOM.authModal) return;
  DOM.authModal.hidden = true;

  if (DOM.loginForm) DOM.loginForm.reset();
  if (DOM.registerForm) DOM.registerForm.reset();
  if (DOM.loginErrorMessage) DOM.loginErrorMessage.hidden = true;
  if (DOM.registerErrorMessage) DOM.registerErrorMessage.hidden = true;
}

// Switch between "Sign In" and "Register" tabs
function switchAuthTab(mode) {
  if (DOM.loginErrorMessage) DOM.loginErrorMessage.hidden = true;
  if (DOM.registerErrorMessage) DOM.registerErrorMessage.hidden = true;

  if (mode === "login") {
    if (DOM.tabSignIn) {
      DOM.tabSignIn.classList.add("active");
      DOM.tabSignIn.setAttribute("aria-selected", "true");
    }
    if (DOM.tabRegister) {
      DOM.tabRegister.classList.remove("active");
      DOM.tabRegister.setAttribute("aria-selected", "false");
    }
    if (DOM.loginFormWrapper) DOM.loginFormWrapper.hidden = false;
    if (DOM.registerFormWrapper) DOM.registerFormWrapper.hidden = true;
  } else {
    if (DOM.tabRegister) {
      DOM.tabRegister.classList.add("active");
      DOM.tabRegister.setAttribute("aria-selected", "true");
    }
    if (DOM.tabSignIn) {
      DOM.tabSignIn.classList.remove("active");
      DOM.tabSignIn.setAttribute("aria-selected", "false");
    }
    if (DOM.registerFormWrapper) DOM.registerFormWrapper.hidden = false;
    if (DOM.loginFormWrapper) DOM.loginFormWrapper.hidden = true;
  }
}

// Handle Login submission (POST /api/auth/login)
async function handleLoginSubmit(event) {
  event.preventDefault();

  const email = DOM.loginEmail ? DOM.loginEmail.value.trim() : "";
  const password = DOM.loginPassword ? DOM.loginPassword.value : "";

  if (!email || !password) {
    DOM.loginErrorMessage.textContent = "Please enter both university email and password.";
    DOM.loginErrorMessage.hidden = false;
    return;
  }

  DOM.loginErrorMessage.hidden = true;
  const btnText = DOM.submitLoginBtn.querySelector(".btn-text");
  const btnSpinner = DOM.submitLoginBtn.querySelector(".btn-spinner");
  DOM.submitLoginBtn.disabled = true;
  if (btnText) btnText.hidden = true;
  if (btnSpinner) btnSpinner.hidden = false;

  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Login failed (HTTP ${res.status})`);
    }

    state.currentUser = data.user;
    renderNavAuth();
    closeAuthModal();
    showToast(`Welcome back, ${data.user.full_name}!`, "success");

    // Refresh projects list to update ownership badges & edit/delete controls
    fetchProjects();
  } catch (err) {
    console.error("Login error:", err.message);
    DOM.loginErrorMessage.textContent = err.message;
    DOM.loginErrorMessage.hidden = false;
  } finally {
    DOM.submitLoginBtn.disabled = false;
    if (btnText) btnText.hidden = false;
    if (btnSpinner) btnSpinner.hidden = true;
  }
}

// Handle Registration submission (POST /api/auth/register)
async function handleRegisterSubmit(event) {
  event.preventDefault();

  const full_name = DOM.registerFullName ? DOM.registerFullName.value.trim() : "";
  const email = DOM.registerEmail ? DOM.registerEmail.value.trim() : "";
  const student_index = DOM.registerStudentIndex ? DOM.registerStudentIndex.value.trim() : "";
  const password = DOM.registerPassword ? DOM.registerPassword.value : "";

  // Client validation
  if (!full_name || full_name.length < 2) {
    DOM.registerErrorMessage.textContent = "Full name must be at least 2 characters long.";
    DOM.registerErrorMessage.hidden = false;
    return;
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email || !emailRegex.test(email)) {
    DOM.registerErrorMessage.textContent = "Please enter a valid university email address.";
    DOM.registerErrorMessage.hidden = false;
    return;
  }
  if (!student_index || student_index.length < 3) {
    DOM.registerErrorMessage.textContent = "Student index number must be at least 3 characters long.";
    DOM.registerErrorMessage.hidden = false;
    return;
  }
  if (!password || password.length < 8) {
    DOM.registerErrorMessage.textContent = "Password must be at least 8 characters long.";
    DOM.registerErrorMessage.hidden = false;
    return;
  }
  if (password.length > 128) {
    DOM.registerErrorMessage.textContent = "Password cannot exceed 128 characters.";
    DOM.registerErrorMessage.hidden = false;
    return;
  }

  DOM.registerErrorMessage.hidden = true;
  const btnText = DOM.submitRegisterBtn.querySelector(".btn-text");
  const btnSpinner = DOM.submitRegisterBtn.querySelector(".btn-spinner");
  DOM.submitRegisterBtn.disabled = true;
  if (btnText) btnText.hidden = true;
  if (btnSpinner) btnSpinner.hidden = false;

  try {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ full_name, email, student_index, password })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Registration failed (HTTP ${res.status})`);
    }

    state.currentUser = data.user;
    renderNavAuth();
    closeAuthModal();
    showToast(`Account created! Welcome to ProjectMatch, ${data.user.full_name}!`, "success");

    // Refresh projects list to update ownership badges & edit/delete controls
    fetchProjects();
  } catch (err) {
    console.error("Registration error:", err.message);
    DOM.registerErrorMessage.textContent = err.message;
    DOM.registerErrorMessage.hidden = false;
  } finally {
    DOM.submitRegisterBtn.disabled = false;
    if (btnText) btnText.hidden = false;
    if (btnSpinner) btnSpinner.hidden = true;
  }
}

// Handle Logout action (POST /api/auth/logout)
async function handleLogout() {
  try {
    const res = await fetch("/api/auth/logout", { method: "POST" });
    if (!res.ok) {
      throw new Error(`Logout failed (HTTP ${res.status})`);
    }

    state.currentUser = null;
    renderNavAuth();
    showToast("You have been signed out.", "success");

    // Refresh projects to revert ownership badges and hide edit/delete controls
    fetchProjects();
  } catch (err) {
    console.error("Logout error:", err);
    showToast("Logout failed. Please try again.", "error");
  }
}

// ==========================================
// 1. Fetch & Display Projects (GET)
// ==========================================
async function fetchProjects() {
  const searchTerm = DOM.searchInput ? DOM.searchInput.value.trim() : "";
  const category = DOM.categoryFilter ? DOM.categoryFilter.value : "All";
  const status = DOM.statusFilter ? DOM.statusFilter.value : "All";

  // Build query string
  const params = new URLSearchParams();
  if (searchTerm) params.append("search", searchTerm);
  if (category && category !== "All") params.append("category", category);
  if (status && status !== "All") params.append("status", status);

  // Show loading indicator
  DOM.projectsGrid.innerHTML = `
    <div class="hub-loading">
      <div class="spinner"></div>
      <p>Loading projects from database...</p>
    </div>
  `;
  DOM.projectsCount.textContent = "Fetching...";

  try {
    const url = `/api/projects${params.toString() ? "?" + params.toString() : ""}`;
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Server returned HTTP ${response.status}`);
    }

    const projects = await response.json();
    state.projects = projects;
    applySortAndRender();
  } catch (error) {
    console.error("Failed to fetch projects:", error);
    DOM.projectsGrid.innerHTML = `
      <div class="hub-empty-state hub-error-state">
        <div class="empty-icon">⚠️</div>
        <h3>Unable to load projects</h3>
        <p>Please check if the server is running, then try refreshing.</p>
        <button type="button" class="secondary-button" onclick="fetchProjects()">Try Again</button>
      </div>
    `;
    DOM.projectsCount.textContent = "Error loading projects";
    showToast("Failed to connect to the server.", "error");
  }
}

// ==========================================
// Skill Matcher & Sorting Logic
// ==========================================

// Parse, trim, lowercase and deduplicate student/project skills
function parseSkillsList(inputString) {
  if (!inputString || typeof inputString !== "string") return [];
  const rawSkills = inputString.split(",");
  const seen = new Set();
  const uniqueSkills = [];

  for (const raw of rawSkills) {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (lower.length > 0 && !seen.has(lower)) {
      seen.add(lower);
      uniqueSkills.push(trimmed);
    }
  }

  return uniqueSkills;
}

// Calculate match metrics for a project against normalized student skills
function calculateProjectMatch(project, studentSkillsLowerSet) {
  const rawSkills = project.skills || [];
  const seen = new Set();
  const uniqueProjectSkills = [];

  for (const raw of rawSkills) {
    const trimmed = String(raw).trim();
    const lower = trimmed.toLowerCase();
    if (lower.length > 0 && !seen.has(lower)) {
      seen.add(lower);
      uniqueProjectSkills.push({ original: trimmed, lower: lower });
    }
  }

  const totalRequired = uniqueProjectSkills.length;

  // Case 1: Project with no required skills - Open to all (avoid division by zero)
  if (totalRequired === 0) {
    return {
      isOpenToAll: true,
      matchPercentage: null,
      matchedCount: 0,
      totalRequired: 0,
      matchedSkillsSet: new Set()
    };
  }

  // Case 2: Project with required skills
  const matchedSkillsSet = new Set();
  let matchedCount = 0;

  for (const skillObj of uniqueProjectSkills) {
    if (studentSkillsLowerSet.has(skillObj.lower)) {
      matchedCount++;
      matchedSkillsSet.add(skillObj.lower);
    }
  }

  // Match percentage = (matching unique required skills / total unique required skills) * 100
  const matchPercentage = Math.round((matchedCount / totalRequired) * 100);

  return {
    isOpenToAll: false,
    matchPercentage: matchPercentage,
    matchedCount: matchedCount,
    totalRequired: totalRequired,
    matchedSkillsSet: matchedSkillsSet
  };
}

// Rank projects by match score (highest to lowest, zero matches kept at bottom)
function sortProjectsByMatch(projects) {
  return [...projects].sort((a, b) => {
    const matchA = a._matchData;
    const matchB = b._matchData;

    // Numerical rank: Open to all projects get 49.9 so they rank after 50%+ matches, above 0%
    const scoreA = matchA?.isOpenToAll ? 49.9 : (matchA?.matchPercentage ?? 0);
    const scoreB = matchB?.isOpenToAll ? 49.9 : (matchB?.matchPercentage ?? 0);

    if (scoreB !== scoreA) {
      return scoreB - scoreA; // Descending
    }

    // Tie-breaker 1: More total matched skills comes first
    const countA = matchA?.matchedCount || 0;
    const countB = matchB?.matchedCount || 0;
    if (countB !== countA) {
      return countB - countA;
    }

    // Tie-breaker 2: Newest first
    const dateA = new Date(a.created_at || 0).getTime();
    const dateB = new Date(b.created_at || 0).getTime();
    if (dateB !== dateA) return dateB - dateA;
    return (b.id || 0) - (a.id || 0);
  });
}

// Standard attribute sorting (when skill matching is inactive)
function sortProjects(projects, sortBy) {
  const sorted = [...projects];

  switch (sortBy) {
    case "newest":
      return sorted.sort((a, b) => {
        const dateA = new Date(a.created_at || 0).getTime();
        const dateB = new Date(b.created_at || 0).getTime();
        if (dateB !== dateA) return dateB - dateA;
        return (b.id || 0) - (a.id || 0);
      });

    case "oldest":
      return sorted.sort((a, b) => {
        const dateA = new Date(a.created_at || 0).getTime();
        const dateB = new Date(b.created_at || 0).getTime();
        if (dateA !== dateB) return dateA - dateB;
        return (a.id || 0) - (b.id || 0);
      });

    case "title-asc":
      return sorted.sort((a, b) => (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base" }));

    case "title-desc":
      return sorted.sort((a, b) => (b.title || "").localeCompare(a.title || "", undefined, { sensitivity: "base" }));

    case "team-asc":
      return sorted.sort((a, b) => (Number(a.team_size) || 0) - (Number(b.team_size) || 0));

    case "team-desc":
      return sorted.sort((a, b) => (Number(b.team_size) || 0) - (Number(a.team_size) || 0));

    default:
      return sorted;
  }
}

// Applies active matching or standard sorting, then renders
function applySortAndRender() {
  let listToRender;

  if (state.isMatchingActive && state.studentSkills.length > 0) {
    const studentSkillsLowerSet = new Set(state.studentSkills.map((s) => s.toLowerCase()));

    // Calculate match data for all projects currently in state
    for (const project of state.projects) {
      project._matchData = calculateProjectMatch(project, studentSkillsLowerSet);
    }

    listToRender = sortProjectsByMatch(state.projects);
  } else {
    // Clear any previous match data
    for (const project of state.projects) {
      delete project._matchData;
    }
    const sortBy = DOM.sortBySelect ? DOM.sortBySelect.value : "newest";
    listToRender = sortProjects(state.projects, sortBy);
  }

  renderProjects(listToRender);
}

// Handlers for Matcher actions
function handleFindMatches() {
  const inputVal = DOM.studentSkillsInput ? DOM.studentSkillsInput.value.trim() : "";
  if (!inputVal) {
    showToast("Please enter at least one skill to match against.", "error");
    if (DOM.studentSkillsInput) DOM.studentSkillsInput.focus();
    return;
  }

  const uniqueSkills = parseSkillsList(inputVal);
  if (uniqueSkills.length === 0) {
    showToast("Please enter valid skill names.", "error");
    return;
  }

  state.isMatchingActive = true;
  state.studentSkills = uniqueSkills;

  // Save current sort value and disable standard sort dropdown while matching is active
  if (DOM.sortBySelect && !DOM.sortBySelect.disabled) {
    state.previousSortValue = DOM.sortBySelect.value;
    DOM.sortBySelect.disabled = true;
  }

  // Update UI indicators
  if (DOM.matcherActiveBanner) {
    DOM.matcherActiveBanner.hidden = false;
  }
  if (DOM.activeSkillsList) {
    DOM.activeSkillsList.textContent = uniqueSkills.join(", ");
  }
  if (DOM.clearMatchesBtn) {
    DOM.clearMatchesBtn.hidden = false;
  }

  applySortAndRender();
  showToast(`Ranked projects for: ${uniqueSkills.join(", ")}`, "success");
}

function handleClearMatches() {
  state.isMatchingActive = false;
  state.studentSkills = [];

  if (DOM.studentSkillsInput) {
    DOM.studentSkillsInput.value = "";
  }
  if (DOM.matcherActiveBanner) {
    DOM.matcherActiveBanner.hidden = true;
  }
  if (DOM.clearMatchesBtn) {
    DOM.clearMatchesBtn.hidden = true;
  }

  // Restore sort dropdown
  if (DOM.sortBySelect) {
    DOM.sortBySelect.disabled = false;
    DOM.sortBySelect.value = state.previousSortValue || "newest";
  }

  applySortAndRender();
  showToast("Skill match cleared. Standard order restored.", "success");
}

// Render project cards to the DOM (incorporating ownership logic, data attributes, and safe HTML escaping)
function renderProjects(projects) {
  // Update status count
  const count = projects.length;
  if (state.isMatchingActive) {
    DOM.projectsCount.textContent = `Showing ${count} ${count === 1 ? "project" : "projects"} (ranked by skill compatibility)`;
  } else {
    DOM.projectsCount.textContent = `Showing ${count} ${count === 1 ? "project" : "projects"}`;
  }

  // Handle empty state
  if (count === 0) {
    DOM.projectsGrid.innerHTML = `
      <div class="hub-empty-state">
        <div class="empty-icon">📂</div>
        <h3>No projects found</h3>
        <p>No projects match your current search or filter criteria. Be the first to add one!</p>
        <button type="button" class="primary-button" onclick="handleOpenCreate()">+ Post a Project</button>
      </div>
    `;
    return;
  }

  // Generate cards
  DOM.projectsGrid.innerHTML = projects
    .map((project) => {
      const isOpen = project.status === "Open";
      const statusBadgeClass = isOpen ? "badge-open" : "badge-closed";
      const match = project._matchData;

      // Determine ownership status
      const isOwnedByCurrentUser = state.currentUser && project.owner_id === state.currentUser.id;
      const isCommunityProject = project.owner_id === null || project.owner_id === undefined;

      // Ownership badge
      let ownerBadgeHtml = "";
      let ownerLabelText = "";
      if (isOwnedByCurrentUser) {
        ownerBadgeHtml = `<span class="owner-badge owner-badge-yours" title="You created this project">⭐ Your Project</span>`;
        ownerLabelText = `You (${escapeHtml(state.currentUser.full_name)})`;
      } else if (isCommunityProject) {
        ownerBadgeHtml = `<span class="owner-badge owner-badge-community" title="Public community project (open access)">🏛️ Community Project</span>`;
        ownerLabelText = `Community Project (Open Access)`;
      } else {
        const ownerDisplayName = project.owner_name ? project.owner_name : "Student";
        ownerBadgeHtml = `<span class="owner-badge owner-badge-other" title="Created by student member">👤 ${escapeHtml(ownerDisplayName)}</span>`;
        ownerLabelText = escapeHtml(ownerDisplayName);
      }

      // Construct match badge
      let matchBadgeHtml = "";
      let perfectMatchClass = "";

      if (state.isMatchingActive && match) {
        if (match.isOpenToAll) {
          matchBadgeHtml = `<span class="match-badge match-open-all">🌟 Open to All Skills</span>`;
        } else if (match.matchPercentage === 100) {
          perfectMatchClass = "card-perfect-match";
          matchBadgeHtml = `<span class="match-badge match-100">⭐ 100% Match</span>`;
        } else if (match.matchPercentage >= 70) {
          matchBadgeHtml = `<span class="match-badge match-high">${match.matchPercentage}% Match</span>`;
        } else if (match.matchPercentage >= 40) {
          matchBadgeHtml = `<span class="match-badge match-mid">${match.matchPercentage}% Match</span>`;
        } else if (match.matchPercentage > 0) {
          matchBadgeHtml = `<span class="match-badge match-low">${match.matchPercentage}% Match</span>`;
        } else {
          matchBadgeHtml = `<span class="match-badge match-zero">0% Match</span>`;
        }
      }

      // Construct skills list with matching highlight
      const skillsHtml = (project.skills || [])
        .map((skill) => {
          const isMatched =
            state.isMatchingActive &&
            match &&
            match.matchedSkillsSet &&
            match.matchedSkillsSet.has(skill.trim().toLowerCase());

          if (isMatched) {
            return `<span class="skill-tag skill-tag-matched"><span class="skill-check">✓</span> ${escapeHtml(skill)}</span>`;
          }
          return `<span class="skill-tag">${escapeHtml(skill)}</span>`;
        })
        .join("");

      // Action buttons: Only show Edit & Delete controls if the project is owned by current user.
      // Uses safe data-action and data-project-id attributes without dynamic inline JS handlers.
      let cardFooterHtml = "";
      if (isOwnedByCurrentUser) {
        cardFooterHtml = `
          <div class="project-card-footer">
            <button
              type="button"
              class="card-action-btn edit-btn"
              data-action="edit"
              data-project-id="${project.id}"
              aria-label="Edit project"
            >
              ✏️ Edit
            </button>
            <button
              type="button"
              class="card-action-btn delete-btn"
              data-action="delete"
              data-project-id="${project.id}"
              aria-label="Delete project"
            >
              🗑️ Delete
            </button>
          </div>
        `;
      } else {
        // For community or other students' projects, show Contact action (never edit or delete)
        cardFooterHtml = `
          <div class="project-card-footer card-footer-public">
            <a href="mailto:${escapeHtml(project.contact_email)}" class="card-action-btn contact-btn">
              ✉️ Contact Team
            </a>
          </div>
        `;
      }

      return `
        <article class="project-card ${perfectMatchClass}" data-id="${project.id}">
          <div class="project-card-header">
            <div class="project-meta-top">
              <div class="badges-left">
                <span class="category-badge">${escapeHtml(project.category)}</span>
                ${ownerBadgeHtml}
              </div>
              <div class="badges-right">
                ${matchBadgeHtml}
                <span class="status-badge ${statusBadgeClass}">
                  <span class="status-dot"></span>
                  ${escapeHtml(project.status)}
                </span>
              </div>
            </div>
            <h3 class="project-title">${escapeHtml(project.title)}</h3>
          </div>

          <p class="project-description">${escapeHtml(project.description)}</p>

          <div class="project-details">
            <div class="detail-item">
              <span class="detail-label">Project Owner:</span>
              <span class="detail-value">${ownerLabelText}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Team Needed:</span>
              <span class="detail-value">👥 ${project.team_size} student${project.team_size > 1 ? "s" : ""}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Contact:</span>
              <a href="mailto:${escapeHtml(project.contact_email)}" class="contact-link">
                ✉️ ${escapeHtml(project.contact_email)}
              </a>
            </div>
          </div>

          <div class="project-skills-wrapper">
            <span class="skills-label">Required Skills:</span>
            <div class="skills-list">
              ${skillsHtml || '<span class="no-skills-note">Open to all skill sets</span>'}
            </div>
          </div>

          ${cardFooterHtml}
        </article>
      `;
    })
    .join("");
}

// ==========================================
// Event Delegation Handler for Projects Grid
// ==========================================
function handleProjectsGridClick(event) {
  const actionBtn = event.target.closest("button[data-action]");
  if (!actionBtn || !DOM.projectsGrid || !DOM.projectsGrid.contains(actionBtn)) {
    return;
  }

  const action = actionBtn.getAttribute("data-action");
  const rawId = actionBtn.getAttribute("data-project-id");
  const projectId = Number(rawId);

  if (!Number.isInteger(projectId) || projectId <= 0) {
    return;
  }

  if (action === "edit") {
    openEditModal(projectId);
  } else if (action === "delete") {
    // Read the project from state.projects using the numeric project ID
    const project = state.projects.find((p) => p.id === projectId);
    if (!project) {
      showToast("Project not found.", "error");
      return;
    }
    // Pass title through ordinary JavaScript to delete modal
    openDeleteModal(projectId, project.title);
  }
}

// ==========================================
// 2. Create & Edit Modal Operations (POST & PUT)
// ==========================================

// Trigger create modal, requiring user authentication
function handleOpenCreate() {
  if (!state.currentUser) {
    showToast("Please sign in or register to post a project.", "error");
    openAuthModal("login");
    return;
  }
  openCreateModal();
}

function openCreateModal() {
  state.editingId = null;
  DOM.modalTitle.textContent = "Post a New Project";
  DOM.submitProjectBtn.querySelector(".btn-text").textContent = "Create Project";
  DOM.formErrorMessage.hidden = true;
  DOM.formErrorMessage.textContent = "";

  // Reset form
  DOM.projectForm.reset();
  DOM.projectStatus.value = "Open";
  DOM.projectCategory.value = "Web";
  DOM.projectTeamSize.value = "3";

  // Pre-fill contact email with user's verified university email
  if (state.currentUser && state.currentUser.email) {
    DOM.projectEmail.value = state.currentUser.email;
  }

  DOM.projectModal.hidden = false;
  DOM.projectTitle.focus();
}

async function openEditModal(id) {
  if (!state.currentUser) {
    showToast("Please sign in to edit your project.", "error");
    openAuthModal("login");
    return;
  }

  // Pre-check client-side ownership
  const cached = state.projects.find((p) => p.id === id);
  if (cached && (cached.owner_id === null || cached.owner_id !== state.currentUser.id)) {
    showToast("You are not authorized to edit this project.", "error");
    return;
  }

  state.editingId = id;
  DOM.modalTitle.textContent = "Edit Project";
  DOM.submitProjectBtn.querySelector(".btn-text").textContent = "Save Changes";
  DOM.formErrorMessage.hidden = true;
  DOM.formErrorMessage.textContent = "";

  try {
    const response = await fetch(`/api/projects/${id}`);
    if (!response.ok) {
      throw new Error(`Failed to load project details (HTTP ${response.status})`);
    }

    const project = await response.json();

    // Verify ownership once more against fresh backend record
    if (project.owner_id === null || project.owner_id !== state.currentUser.id) {
      showToast("Community projects or projects owned by other students cannot be edited.", "error");
      return;
    }

    // Populate inputs
    DOM.projectTitle.value = project.title || "";
    DOM.projectCategory.value = project.category || "Web";
    DOM.projectTeamSize.value = project.team_size || 3;
    DOM.projectEmail.value = project.contact_email || "";
    DOM.projectStatus.value = project.status || "Open";
    DOM.projectSkills.value = (project.skills || []).join(", ");
    DOM.projectDescription.value = project.description || "";

    DOM.projectModal.hidden = false;
    DOM.projectTitle.focus();
  } catch (error) {
    console.error("Error opening edit modal:", error);
    showToast("Could not load project details for editing.", "error");
  }
}

function closeProjectModal() {
  DOM.projectModal.hidden = true;
  DOM.projectForm.reset();
  state.editingId = null;
}

// Client-side input validation helper
function validateForm() {
  const title = DOM.projectTitle.value.trim();
  const description = DOM.projectDescription.value.trim();
  const email = DOM.projectEmail.value.trim();
  const teamSize = Number(DOM.projectTeamSize.value);

  if (title.length < 3) {
    return "Project title must be at least 3 characters long.";
  }
  if (title.length > 100) {
    return "Project title cannot exceed 100 characters.";
  }
  if (description.length < 10) {
    return "Description must be at least 10 characters long.";
  }
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 20) {
    return "Team size must be a number between 1 and 20.";
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return "Please enter a valid email address.";
  }

  return null; // All valid
}

// Submit handler for both POST (Create) and PUT (Update)
async function handleFormSubmit(event) {
  event.preventDefault();

  if (!state.currentUser) {
    showToast("Authentication required. Please sign in.", "error");
    closeProjectModal();
    openAuthModal("login");
    return;
  }

  // Client validation
  const clientError = validateForm();
  if (clientError) {
    DOM.formErrorMessage.textContent = clientError;
    DOM.formErrorMessage.hidden = false;
    return;
  }

  DOM.formErrorMessage.hidden = true;

  // Prepare payload
  const skillsArray = DOM.projectSkills.value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const payload = {
    title: DOM.projectTitle.value.trim(),
    category: DOM.projectCategory.value,
    team_size: Number(DOM.projectTeamSize.value),
    contact_email: DOM.projectEmail.value.trim(),
    status: DOM.projectStatus.value,
    skills: skillsArray,
    description: DOM.projectDescription.value.trim()
  };

  // Button loading state
  const btnText = DOM.submitProjectBtn.querySelector(".btn-text");
  const btnSpinner = DOM.submitProjectBtn.querySelector(".btn-spinner");
  DOM.submitProjectBtn.disabled = true;
  btnText.hidden = true;
  btnSpinner.hidden = false;

  const isEditing = state.editingId !== null;
  const url = isEditing ? `/api/projects/${state.editingId}` : "/api/projects";
  const method = isEditing ? "PUT" : "POST";

  try {
    const response = await fetch(url, {
      method: method,
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (response.status === 401) {
      showToast("Session expired or authentication required. Please sign in.", "error");
      closeProjectModal();
      checkAuthState();
      openAuthModal("login");
      return;
    }

    if (response.status === 403) {
      showToast(result.error || "Forbidden: You are not authorized to modify this project.", "error");
      DOM.formErrorMessage.textContent = result.error || "You are not authorized to modify this project.";
      DOM.formErrorMessage.hidden = false;
      return;
    }

    if (!response.ok) {
      throw new Error(result.error || `HTTP error ${response.status}`);
    }

    closeProjectModal();
    showToast(isEditing ? "Project updated successfully!" : "Project created successfully!", "success");
    fetchProjects(); // Reload list
  } catch (error) {
    console.error("Save project error:", error);
    DOM.formErrorMessage.textContent = error.message;
    DOM.formErrorMessage.hidden = false;
  } finally {
    DOM.submitProjectBtn.disabled = false;
    btnText.hidden = false;
    btnSpinner.hidden = true;
  }
}

// ==========================================
// 3. Delete Confirmation Dialog (DELETE)
// ==========================================
function openDeleteModal(id, title) {
  if (!state.currentUser) {
    showToast("Please sign in to delete your project.", "error");
    openAuthModal("login");
    return;
  }

  const cached = state.projects.find((p) => p.id === id);
  if (cached && (cached.owner_id === null || cached.owner_id !== state.currentUser.id)) {
    showToast("You are not authorized to delete this project.", "error");
    return;
  }

  state.deletingId = id;
  const projectTitle = typeof title === "string" && title.trim().length > 0
    ? title
    : (cached && cached.title ? cached.title : "this project");

  if (DOM.deleteProjectTitle) {
    DOM.deleteProjectTitle.textContent = `"${projectTitle}"`;
  }
  if (DOM.deleteModal) {
    DOM.deleteModal.hidden = false;
  }
}

function closeDeleteModal() {
  DOM.deleteModal.hidden = true;
  state.deletingId = null;
}

async function handleConfirmDelete() {
  if (!state.deletingId) return;

  const id = state.deletingId;
  DOM.confirmDeleteBtn.disabled = true;
  DOM.confirmDeleteBtn.textContent = "Deleting...";

  try {
    const response = await fetch(`/api/projects/${id}`, {
      method: "DELETE"
    });

    const result = await response.json();

    if (response.status === 401) {
      showToast("Session expired. Please sign in.", "error");
      closeDeleteModal();
      checkAuthState();
      openAuthModal("login");
      return;
    }

    if (response.status === 403) {
      showToast(result.error || "Forbidden: You are not authorized to delete this project.", "error");
      closeDeleteModal();
      return;
    }

    if (!response.ok) {
      throw new Error(result.error || `Failed to delete (HTTP ${response.status})`);
    }

    closeDeleteModal();
    showToast("Project deleted successfully.", "success");
    fetchProjects(); // Reload list
  } catch (error) {
    console.error("Delete error:", error);
    showToast(`Error: ${error.message}`, "error");
  } finally {
    DOM.confirmDeleteBtn.disabled = false;
    DOM.confirmDeleteBtn.textContent = "Delete Project";
  }
}

// ==========================================
// Event Listeners & Initialization
// ==========================================
function initEventListeners() {
  // Search input with debounce (wait 300ms after user stops typing)
  if (DOM.searchInput) {
    DOM.searchInput.addEventListener("input", () => {
      clearTimeout(state.searchDebounceTimer);
      state.searchDebounceTimer = setTimeout(fetchProjects, 300);
    });
  }

  // Filter dropdown changes
  if (DOM.categoryFilter) {
    DOM.categoryFilter.addEventListener("change", fetchProjects);
  }
  if (DOM.statusFilter) {
    DOM.statusFilter.addEventListener("change", fetchProjects);
  }
  if (DOM.sortBySelect) {
    DOM.sortBySelect.addEventListener("change", applySortAndRender);
  }

  // Projects Grid Action Delegation (Edit / Delete)
  if (DOM.projectsGrid) {
    DOM.projectsGrid.addEventListener("click", handleProjectsGridClick);
  }

  // Skill Matcher event listeners
  if (DOM.findMatchesBtn) {
    DOM.findMatchesBtn.addEventListener("click", handleFindMatches);
  }
  if (DOM.clearMatchesBtn) {
    DOM.clearMatchesBtn.addEventListener("click", handleClearMatches);
  }
  if (DOM.studentSkillsInput) {
    DOM.studentSkillsInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleFindMatches();
      }
    });
    DOM.studentSkillsInput.addEventListener("input", () => {
      if (state.isMatchingActive && DOM.studentSkillsInput.value.trim() === "") {
        handleClearMatches();
      }
    });
  }

  // Auth Modal & Form event listeners
  if (DOM.tabSignIn) {
    DOM.tabSignIn.addEventListener("click", () => switchAuthTab("login"));
  }
  if (DOM.tabRegister) {
    DOM.tabRegister.addEventListener("click", () => switchAuthTab("register"));
  }
  if (DOM.switchToRegister) {
    DOM.switchToRegister.addEventListener("click", (e) => {
      e.preventDefault();
      switchAuthTab("register");
    });
  }
  if (DOM.switchToLogin) {
    DOM.switchToLogin.addEventListener("click", (e) => {
      e.preventDefault();
      switchAuthTab("login");
    });
  }
  if (DOM.closeAuthModalBtn) {
    DOM.closeAuthModalBtn.addEventListener("click", closeAuthModal);
  }
  if (DOM.loginForm) {
    DOM.loginForm.addEventListener("submit", handleLoginSubmit);
  }
  if (DOM.registerForm) {
    DOM.registerForm.addEventListener("submit", handleRegisterSubmit);
  }

  // Project Post button (+ Post a Project checks auth state)
  if (DOM.openCreateBtn) {
    DOM.openCreateBtn.addEventListener("click", handleOpenCreate);
  }

  // Project Modal open / close
  if (DOM.closeModalBtn) {
    DOM.closeModalBtn.addEventListener("click", closeProjectModal);
  }
  if (DOM.cancelModalBtn) {
    DOM.cancelModalBtn.addEventListener("click", closeProjectModal);
  }
  if (DOM.projectForm) {
    DOM.projectForm.addEventListener("submit", handleFormSubmit);
  }

  // Delete modal open / close
  if (DOM.closeDeleteModalBtn) {
    DOM.closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
  }
  if (DOM.cancelDeleteBtn) {
    DOM.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  }
  if (DOM.confirmDeleteBtn) {
    DOM.confirmDeleteBtn.addEventListener("click", handleConfirmDelete);
  }

  // Close modals when clicking the dark overlay outside dialogs
  window.addEventListener("click", (e) => {
    if (e.target === DOM.authModal) closeAuthModal();
    if (e.target === DOM.projectModal) closeProjectModal();
    if (e.target === DOM.deleteModal) closeDeleteModal();
  });

  // Close modals on Escape key
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (DOM.authModal && !DOM.authModal.hidden) closeAuthModal();
      if (DOM.projectModal && !DOM.projectModal.hidden) closeProjectModal();
      if (DOM.deleteModal && !DOM.deleteModal.hidden) closeDeleteModal();
    }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  // 1. Attach event listeners normally
  initEventListeners();

  // 2. Resolve initial authentication state first
  await checkAuthState();

  // 3. Fetch and render projects only after authentication state has been resolved
  await fetchProjects();
});

// Expose modal openers to global scope for button onclick handlers or external integration
window.handleOpenCreate = handleOpenCreate;
window.openCreateModal = openCreateModal;
window.openEditModal = openEditModal;
window.openDeleteModal = openDeleteModal;
window.openAuthModal = openAuthModal;
window.closeAuthModal = closeAuthModal;
window.fetchProjects = fetchProjects;
window.applySortAndRender = applySortAndRender;
window.handleFindMatches = handleFindMatches;
window.handleClearMatches = handleClearMatches;
