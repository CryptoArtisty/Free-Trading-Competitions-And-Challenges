/**
 * Free Trading Comps — client-side renderer with:
 *   1. Link validation before rendering
 *   2. Auto-discovery of new competitions from source pages
 *   3. Automatic removal of expired contests
 *   4. Search & type filtering
 */

const DATA_URL = "competitions.json";
const CACHE_KEY = "ftc_discovered_cache";
const LAST_DISCOVERY_KEY = "ftc_last_discovery";
const DISCOVERY_COOLDOWN_MS = 1000 * 60 * 60 * 6; // 6 hours between auto‑discoveries

// ─── DOM refs ────────────────────────────────────────────────────────────────
const grid = document.getElementById("competitionGrid");
const emptyState = document.getElementById("emptyState");
const searchInput = document.getElementById("searchInput");
const typeFilters = document.getElementById("typeFilters");
const activeCountEl = document.getElementById("activeCount");
const firmCountEl = document.getElementById("firmCount");
const freeCountEl = document.getElementById("freeCount");
const refreshBtn = document.getElementById("refreshBtn");
const statusEl = document.getElementById("status");

// ─── State ───────────────────────────────────────────────────────────────────
let allCompetitions = [];
let currentType = "all";
let currentSearch = "";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function startOfDay(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function todayStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function isActive(comp) {
  if (!comp.endDate) return true;
  return startOfDay(comp.endDate) >= todayStart();
}

function daysLeft(comp) {
  if (!comp.endDate) return Infinity;
  const end = startOfDay(comp.endDate);
  const today = todayStart();
  const diffMs = end - today;
  return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
}

function daysLeftLabel(comp) {
  const d = daysLeft(comp);
  if (!isFinite(d)) return "Ongoing";
  if (d === 0) return "Ends today";
  if (d === 1) return "1 day left";
  return `${d} days left`;
}

function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function typeBadgeClass(type) {
  if (type === "Prop Firm") return "type-badge prop-firm";
  if (type === "Exchange") return "type-badge exchange";
  if (type === "Broker") return "type-badge broker";
  if (type === "Platform") return "type-badge platform";
  return "type-badge";
}

const linkIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

// ─── Link validation ────────────────────────────────────────────────────────

/**
 * Validate a URL by attempting a HEAD request.
 * Uses `mode: "no-cors"` for cross‑origin requests to avoid CORS errors.
 * A rejected promise means the link is unreachable.
 */
async function validateUrl(url) {
  if (!url || !url.startsWith("http")) return false;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000); // 8 s timeout
    const res = await fetch(url, {
      method: "HEAD",
      mode: "no-cors",
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeoutId);
    // In no-cors mode the response is opaque, but a successful network
    // round‑trip means the host is reachable.
    return true;
  } catch {
    return false;
  }
}

/**
 * Filter an array of competitions down to those whose `url` validates.
 * Runs validations in parallel (max 5 at a time to avoid hammering hosts).
 */
async function filterValidCompetitions(comps) {
  const results = [];
  const queue = [...comps];
  const concurrency = 5;

  async function worker() {
    while (queue.length) {
      const comp = queue.shift();
      if (!comp) continue;
      const ok = await validateUrl(comp.url);
      if (ok) results.push(comp);
    }
  }

  await Promise.all(
    Array.from({ length: concurrency }, () => worker())
  );
  return results;
}

// ─── Auto‑discovery ─────────────────────────────────────────────────────────

/**
 * Source definitions for auto‑discovery.
 * Each entry describes a page to scrape for new competition links.
 * The parser is intentionally generic: it looks for <a> tags whose text
 * or href contains keywords like "competition", "contest", "tournament".
 */
const DISCOVERY_SOURCES = [
  {
    name: "FundedNext",
    type: "Prop Firm",
    url: "https://fundednext.com/competition",
    defaultTags: ["Prop Firm", "Monthly"],
  },
  {
    name: "The5ers",
    type: "Prop Firm",
    url: "https://wp.the5ers.com/trading-competition/",
    defaultTags: ["Prop Firm", "Weekly"],
  },
  {
    name: "Blue Guardian",
    type: "Prop Firm",
    url: "https://blueguardian.com/blogs/blue-guardian-free-trading-competition",
    defaultTags: ["Prop Firm", "Monthly", "CFDs"],
  },
  {
    name: "FundedFast",
    type: "Prop Firm",
    url: "https://fundedfast.com/trading-competition",
    defaultTags: ["Prop Firm", "Monthly"],
  },
  {
    name: "Bitget",
    type: "Exchange",
    url: "https://www.bitget.cloud/support/articles/12560603882780",
    defaultTags: ["Exchange", "Crypto", "Demo"],
  },
  {
    name: "Traders Trust",
    type: "Broker",
    url: "https://traders-trust.com/ja/promotions/worldcup",
    defaultTags: ["Broker", "Tournament"],
  },
];

/**
 * Attempt to fetch a source page and extract competition‑like links.
 * Returns an array of partial competition objects.
 * If CORS blocks the fetch, the function silently returns an empty array.
 */
async function discoverFromSource(source) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(source.url, {
      signal: controller.signal,
      mode: "cors",
      cache: "no-store",
    });
    clearTimeout(timeoutId);
    if (!res.ok) return [];

    const html = await res.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const links = doc.querySelectorAll("a[href]");

    const found = [];
    const seen = new Set();

    links.forEach((a) => {
      const href = a.getAttribute("href");
      const text = (a.textContent || "").trim();

      if (!href || !text) return;
      // Skip anchors, mailto, etc.
      if (href.startsWith("#") || href.startsWith("mailto:")) return;

      const lower = (text + " " + href).toLowerCase();
      const isCompetition =
        lower.includes("competition") ||
        lower.includes("contest") ||
        lower.includes("tournament") ||
        lower.includes("challenge") ||
        lower.includes("battle");

      if (!isCompetition) return;

      // Resolve relative URLs
      let absolute;
      try {
        absolute = new URL(href, source.url).href;
      } catch {
        return;
      }

      if (seen.has(absolute)) return;
      seen.add(absolute);

      // Avoid linking back to the same source page
      if (absolute === source.url) return;

      // Try to guess dates from text (simple heuristic)
      const now = new Date();
      const monthNames = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
      let startDate = null;
      let endDate = null;
      const monthMatch = text.match(new RegExp(`(${monthNames.join("|")})`, "i"));
      if (monthMatch) {
        const m = monthNames.indexOf(monthMatch[1].toLowerCase());
        if (m >= 0) {
          startDate = `${now.getFullYear()}-${String(m + 1).padStart(2, "0")}-01`;
          const lastDay = new Date(now.getFullYear(), m + 1, 0).getDate();
          endDate = `${now.getFullYear()}-${String(m + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
        }
      }

      found.push({
        id: `discovered-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        firm: source.name,
        type: source.type,
        name: text.slice(0, 80),
        prize: "See source page",
        entry: "Free",
        startDate,
        endDate,
        url: absolute,
        description: `Discovered competition from ${source.name}. Verify details on the source page.`,
        tags: [...source.defaultTags, "Auto-Discovered"],
        _discovered: true,
      });
    });

    return found;
  } catch {
    return [];
  }
}

/**
 * Run auto‑discovery across all sources, validate links, and return
 * a de‑duplicated array of new competitions.
 */
async function runDiscovery() {
  const allNew = [];

  for (const source of DISCOVERY_SOURCES) {
    const found = await discoverFromSource(source);
    allNew.push(...found);
  }

  // Validate discovered links before accepting them
  const valid = await filterValidCompetitions(allNew);
  return valid;
}

/**
 * Persist discovered competitions in localStorage so they survive
 * page reloads, and merge them with the static list.
 */
function loadDiscoveredCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDiscoveredCache(comps) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(comps));
  } catch {
    /* quota exceeded — ignore */
  }
}

function shouldRunDiscovery() {
  try {
    const last = localStorage.getItem(LAST_DISCOVERY_KEY);
    if (!last) return true;
    return Date.now() - Number(last) > DISCOVERY_COOLDOWN_MS;
  } catch {
    return true;
  }
}

function markDiscoveryDone() {
  try {
    localStorage.setItem(LAST_DISCOVERY_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

// ─── Rendering ───────────────────────────────────────────────────────────────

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
  let active = allCompetitions.filter(isActive);

  if (currentType !== "all") {
    active = active.filter(c => c.type === currentType);
  }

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

  active.sort((a, b) => {
    if (!a.endDate && !b.endDate) return 0;
    if (!a.endDate) return 1;
    if (!b.endDate) return -1;
    return new Date(a.endDate) - new Date(b.endDate);
  });

  grid.innerHTML = active.map(renderCard).join("");

  if (active.length === 0) {
    emptyState.hidden = false;
  } else {
    emptyState.hidden = true;
  }

  activeCountEl.textContent = active.length;
  const uniqueFirms = new Set(active.map(c => c.firm));
  firmCountEl.textContent = uniqueFirms.size;
  freeCountEl.textContent = "Free";
}

// ─── Status helpers ─────────────────────────────────────────────────────────

function setStatus(msg, isError = false) {
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.hidden = false;
  statusEl.classList.toggle("status-error", isError);
  if (msg) {
    clearTimeout(setStatus._timer);
    setStatus._timer = setTimeout(() => {
      statusEl.hidden = true;
    }, 6000);
  }
}

// ─── Main flow ──────────────────────────────────────────────────────────────

async function init() {
  try {
    // 1. Load static competitions
    const res = await fetch(DATA_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const staticComps = await res.json();

    // 2. Load any previously discovered competitions
    const cachedComps = loadDiscoveredCache();

    // 3. Merge (static wins on duplicate IDs)
    const merged = [
      ...staticComps,
      ...cachedComps.filter(c => !staticComps.some(s => s.id === c.id)),
    ];

    // 4. Validate all links (parallel, 5 at a time)
    setStatus("Checking links…");
    allCompetitions = await filterValidCompetitions(merged);

    // 5. Run auto‑discovery if cooldown has elapsed
    if (shouldRunDiscovery()) {
      setStatus("Looking for new competitions…");
      const discovered = await runDiscovery();

      if (discovered.length) {
        const existingIds = new Set(allCompetitions.map(c => c.id));
        const newOnes = discovered.filter(c => !existingIds.has(c.id));
        if (newOnes.length) {
          allCompetitions = [...allCompetitions, ...newOnes];
          saveDiscoveredCache([
            ...loadDiscoveredCache(),
            ...newOnes,
          ]);
          setStatus(`Added ${newOnes.length} new competition(s).`);
        } else {
          setStatus("No new competitions found.");
        }
      } else {
        setStatus("No new competitions found.");
      }
      markDiscoveryDone();
    }

    // 6. Final render
    render();
  } catch (err) {
    console.error("Failed to load competitions:", err);
    grid.innerHTML = `<p class="empty-state">Unable to load competitions. Please try again later.</p>`;
    setStatus("Failed to load competitions.", true);
  }
}

// ─── Event listeners ────────────────────────────────────────────────────────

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

refreshBtn.addEventListener("click", async () => {
  setStatus("Refreshing…");
  refreshBtn.disabled = true;

  try {
    const res = await fetch(DATA_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const staticComps = await res.json();
    const cachedComps = loadDiscoveredCache();
    const merged = [
      ...staticComps,
      ...cachedComps.filter(c => !staticComps.some(s => s.id === c.id)),
    ];

    setStatus("Checking links…");
    allCompetitions = await filterValidCompetitions(merged);

    // Force a fresh discovery on manual refresh
    setStatus("Looking for new competitions…");
    const discovered = await runDiscovery();
    if (discovered.length) {
      const existingIds = new Set(allCompetitions.map(c => c.id));
      const newOnes = discovered.filter(c => !existingIds.has(c.id));
      if (newOnes.length) {
        allCompetitions = [...allCompetitions, ...newOnes];
        saveDiscoveredCache([...loadDiscoveredCache(), ...newOnes]);
        setStatus(`Added ${newOnes.length} new competition(s).`);
      } else {
        setStatus("No new competitions found.");
      }
    } else {
      setStatus("No new competitions found.");
    }
    markDiscoveryDone();
    render();
  } catch (err) {
    console.error(err);
    setStatus("Refresh failed.", true);
  } finally {
    refreshBtn.disabled = false;
  }
});

// ─── Boot ───────────────────────────────────────────────────────────────────

init();
