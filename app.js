/**
 * Free Trading Comps — client-side renderer & expiry filter.
 *
 * 1. Load competitions from competitions.json
 * 2. Drop anything whose endDate has passed (auto-delete)
 * 3. Render cards with source links
 * 4. Apply search / type filters
 */

const DATA_URL = "competitions.json";

// DOM refs
const grid = document.getElementById("competitionGrid");
const emptyState = document.getElementById("emptyState");
const searchInput = document.getElementById("searchInput");
const typeFilters = document.getElementById("typeFilters");
const activeCountEl = document.getElementById("activeCount");
const firmCountEl = document.getElementById("firmCount");
const freeCountEl = document.getElementById("freeCount");

// State
let allCompetitions = [];
let currentType = "all";
let currentSearch = "";

// ---------- Helpers ----------

/** Return a Date at 00:00:00 local time for the given ISO date string. */
function startOfDay(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Today at 00:00:00 local time. */
function todayStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** True if the competition's endDate is today or in the future. */
function isActive(comp) {
  if (!comp.endDate) return true; // no end date = treat as ongoing
  return startOfDay(comp.endDate) >= todayStart();
}

/** Days remaining (0 = ends today). */
function daysLeft(comp) {
  if (!comp.endDate) return Infinity;
  const end = startOfDay(comp.endDate);
  const today = todayStart();
  const diffMs = end - today;
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

/** Format days-left label. */
function daysLeftLabel(comp) {
  const d = daysLeft(comp);
  if (!isFinite(d)) return "Ongoing";
  if (d === 0) return "Ends today";
  if (d === 1) return "1 day left";
  return `${d} days left`;
}

/** Escape HTML to avoid injection from JSON. */
function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Build the CSS class for the type badge. */
function typeBadgeClass(type) {
  if (type === "Prop Firm") return "type-badge prop-firm";
  if (type === "Exchange") return "type-badge exchange";
  if (type === "Broker") return "type-badge broker";
  return "type-badge";
}

/** External-link icon (inline SVG). */
const linkIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

// ---------- Rendering ----------

function renderCard(comp) {
  const days = daysLeft(comp);
  const urgent = days <= 3;
  const prize = comp.prize || "Free entry";

  return `
    <article class="card" data-type="${esc(comp.type)}">
      <div class="card-top">
        <span class="firm-name">${esc(comp.firm)}</span>
        <span class="${typeBadgeClass(comp.type)}">${esc(comp.type)}</span>
      </div>

      <h2 class="comp-name">${esc(comp.name)}</h2>

      <div class="prize-line">
        <span class="prize-label">Prize</span>
        <span class="prize-value">${esc(prize)}</span>
      </div>

      <p class="desc">${esc(comp.description)}</p>

      <div class="card-meta">
        <span class="tag">${esc(comp.entry)}</span>
        ${(comp.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join("")}
      </div>

      <div class="card-bottom">
        <span class="days-left ${urgent ? "urgent" : ""}">
          <span class="dot"></span>
          ${daysLeftLabel(comp)}
        </span>
        <a
          class="btn-source"
          href="${esc(comp.url)}"
          target="_blank"
          rel="noopener noreferrer"
        >
          View competition ${linkIcon}
        </a>
      </div>
    </article>
  `;
}

function render() {
  // 1. Filter active competitions (auto-delete expired)
  let active = allCompetitions.filter(isActive);

  // 2. Apply type filter
  if (currentType !== "all") {
    active = active.filter(c => c.type === currentType);
  }

  // 3. Apply search
  if (currentSearch.trim()) {
    const q = currentSearch.trim().toLowerCase();
    active = active.filter(c => {
      const haystack = [
        c.firm,
        c.name,
        c.prize,
        c.description,
        ...(c.tags || []),
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }

  // 4. Sort: soonest end date first (ongoing last)
  active.sort((a, b) => {
    if (!a.endDate && !b.endDate) return 0;
    if (!a.endDate) return 1;
    if (!b.endDate) return -1;
    return new Date(a.endDate) - new Date(b.endDate);
  });

  // 5. Render
  grid.innerHTML = active.map(renderCard).join("");

  // 6. Empty state
  if (active.length === 0) {
    emptyState.hidden = false;
  } else {
    emptyState.hidden = true;
  }

  // 7. Stats
  activeCountEl.textContent = active.length;
  const uniqueFirms = new Set(active.map(c => c.firm));
  firmCountEl.textContent = uniqueFirms.size;
  freeCountEl.textContent = "Free";
}

// ---------- Event listeners ----------

typeFilters.addEventListener("click", (e) => {
  const btn = e.target.closest(".filter-btn");
  if (!btn) return;

  typeFilters.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  currentType = btn.dataset.type;
  render();
});

searchInput.addEventListener("input", (e) => {
  currentSearch = e.target.value;
  render();
});

// ---------- Init ----------

async function init() {
  try {
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    allCompetitions = await res.json();
    render();
  } catch (err) {
    console.error("Failed to load competitions:", err);
    grid.innerHTML = `<p class="empty-state">Unable to load competitions. Please try again later.</p>`;
  }
}

init();
