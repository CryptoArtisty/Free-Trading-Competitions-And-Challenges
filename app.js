/**
 * Free Trading Comps — strict HTTPS + TLS validation before render.
 *
 * Guarantees:
 *   1. Only https:// URLs are ever rendered.
 *   2. Every displayed link is probed with fetch(no-cors). If the browser
 *      rejects (invalid/expired cert, DNS failure, timeout, mixed content,
 *      redirect-to-http), the competition is hidden.
 *   3. Expired competitions are hidden automatically.
 *   4. Auto-discovery adds new competitions — but each discovered link is
 *      validated the same way before it is ever shown.
 */

const DATA_URL = "competitions.json";
const CACHE_KEY = "ftc_discovered_cache";
const LAST_DISCOVERY_KEY = "ftc_last_discovery";
const DISCOVERY_COOLDOWN_MS = 1000 * 60 * 60 * 6; // 6 h
const VERIFY_TIMEOUT_MS = 4000;                    // per-link timeout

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

// ─── Date helpers ────────────────────────────────────────────────────────────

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
  const diffMs = end - todayStart();
  return Math.max(0, Math.round(diffMs / 86400000));
}

function daysLeftLabel(comp) {
  const d = daysLeft(comp);
  if (!isFinite(d)) return "Ongoing";
  if (d === 0) return "Ends today";
  if (d === 1) return "1 day left";
  return `${d} days left`;
}

// ─── Escaping / badges ───────────────────────────────────────────────────────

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
  if (type === "Exchange")  return "type-badge exchange";
  if (type === "Broker")    return "type-badge broker";
  if (type === "Platform")  return "type-badge platform";
  return "type-badge";
}

const linkIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

// ─── STRICT link verification ────────────────────────────────────────────────

/**
 * Returns true only if the URL is https:// and the browser can
 * establish a TLS connection to the host within the timeout.
 *
 * A rejected fetch here means the browser would show a certificate
 * warning (expired, wrong host, self-signed) OR the host is unreachable
 * (DNS failure, offline, mixed-content redirect).
 */
async function verifyLink(url, timeoutMs = VERIFY_TIMEOUT_MS) {
  if (!url || typeof url !== "string") return false;

  // Reject anything that isn't https — mixed content, http-only, etc.
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    await fetch(url, {
      method: "HEAD",
      mode: "no-cors",          // works cross-origin; still enforces TLS
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "follow",
    });
    clearTimeout(timeoutId);
    return true; // opaque response → TLS handshake succeeded
  } catch {
    return false; // cert error, DNS failure, timeout, blocked redirect, …
  }
}

/**
 * Validate an array of competitions in parallel with progress reporting.
 * Returns only the ones whose links verified successfully.
 */
async function verifyAll(comps, onProgress) {
  let done = 0;
  const results = await Promise.all(
    comps.map(async (comp) => {
      const ok = await verifyLink(comp.url);
      done++;
      if (onProgress) onProgress(done, comps.length);
      return { comp, ok };
    })
  );
  return results.filter((r) => r.ok).map((r) => r.comp);
}

// ─── Auto-discovery ─────────────────────────────────────────────────────────

const DISCOVERY_SOURCES = [
  { name: "FundedNext",    type: "Prop Firm", url: "https://fundednext.com/competition",                                    defaultTags: ["Prop Firm", "Monthly"] },
  { name: "The5ers",       type: "Prop Firm", url: "https://wp.the5ers.com/trading-competition/",                          defaultTags: ["Prop Firm", "Weekly"] },
  { name: "Blue Guardian", type: "Prop Firm", url: "https://blueguardian.com/blogs/blue-guardian-free-trading-competition", defaultTags: ["Prop Firm", "Monthly", "CFDs"] },
  { name: "FundedFast",    type: "Prop Firm", url: "https://fundedfast.com/trading-competition",                          defaultTags: ["Prop Firm", "Monthly"] },
  { name: "Bitget",        type: "Exchange",  url: "https://www.bitget.cloud/support/articles/12560603882780",             defaultTags: ["Exchange", "Crypto", "Demo"] },
  { name: "Traders Trust", type: "Broker",    url: "https://traders-trust.com/ja/promotions/worldcup",                     defaultTags: ["Broker", "Tournament"] },
];

async function discoverFromSource(source) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(source.url, {
      signal: controller.signal,
      mode: "cors",
      cache: "no-store",
    });
    clearTimeout(timeoutId);
    if (!res.ok) return [];

    const html = await res.text();
    const doc  = new DOMParser().parseFromString(html, "text/html");
    const links = doc.querySelectorAll("a[href]");

    const found = [];
    const seen  = new Set();

    links.forEach((a) => {
      const href = a.getAttribute("href");
      const text = (a.textContent || "").trim();
      if (!href || !text) return;
      if (href.startsWith("#") || href.startsWith("mailto:")) return;

      const lower = (text + " " + href).toLowerCase();
      const isCompetition =
        lower.includes("competition") ||
        lower.includes("contest") ||
        lower.includes("tournament") ||
        lower.includes("challenge") ||
        lower.includes("battle");
      if (!isCompetition) return;

      let absolute;
      try {
        absolute = new URL(href, source.url).href;
      } catch {
        return;
      }

      // https only — discovery is strict too
      if (!absolute.startsWith("https://")) return;
      if (seen.has(absolute)) return;
      seen.add(absolute);
      if (absolute === source.url) return;

      const now = new Date();
      const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
      let startDate = null, endDate = null;
      const m = text.toLowerCase().match(new RegExp(`(${months.join("|")})`));
      if (m) {
        const idx = months.indexOf(m[1]);
        if (idx >= 0) {
          startDate = `${now.getFullYear()}-${String(idx + 1).padStart(2, "0")}-01`;
          const lastDay = new Date(now.getFullYear(), idx + 1, 0).getDate();
          endDate   = `${now.getFullYear()}-${String(idx + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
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

async function runDiscovery() {
  const allNew = [];
  for (const source of DISCOVERY_SOURCES) {
    const found = await discoverFromSource(source);
    allNew.push(...found);
  }
  // Discovered links must pass the same TLS verification.
  return verifyAll(allNew);
}

// ─── Persistence ────────────────────────────────────────────────────────────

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
  } catch { /* quota */ }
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
  } catch { /* ignore */ }
}

// ─── Rendering ──────────────────────────────────────────────────────────────

function renderCard(comp) {
  const days    = daysLeft(comp);
  const urgent  = days <= 3;
  const prize   = comp.prize || "Free entry";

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
        c.firm, c.name, c.prize, c.description, ...(c.tags || []),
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
  emptyState.hidden = active.length > 0;

  activeCountEl.textContent = active.length;
  firmCountEl.textContent = new Set(active.map(c => c.firm)).size;
  freeCountEl.textContent = "Free";
}

// ─── Status ────────────────────────────────────────────────────────────────

function setStatus(msg, isError = false) {
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.hidden = !msg;
  statusEl.classList.toggle("status-error", isError);
  if (msg) {
    clearTimeout(setStatus._timer);
    setStatus._timer = setTimeout(() => {
      statusEl.hidden = true;
    }, 6000);
  }
}

// ─── Load + verify main flow ────────────────────────────────────────────────

async function loadAndVerify({ showProgress = true } = {}) {
  const res = await fetch(DATA_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const staticComps = await res.json();
  const cachedComps = loadDiscoveredCache();

  const merged = [
    ...staticComps,
    ...cachedComps.filter(c => !staticComps.some(s => s.id === c.id)),
  ];

  // 1. Drop anything expired or non-HTTPS before we even probe it.
  const candidates = merged.filter(isActive).filter(c => {
    try { return new URL(c.url).protocol === "https:"; }
    catch { return false; }
  });

  if (!candidates.length) {
    allCompetitions = [];
    render();
    setStatus("No live competitions to display.", true);
    return;
  }

  // 2. Progressive UI: show a "verifying" placeholder.
  if (showProgress) {
    grid.innerHTML = `<p class="empty-state">Verifying ${candidates.length} link(s)…</p>`;
    setStatus(`Verifying ${candidates.length} link(s)…`);
  }

  // 3. Probe every link in parallel. Failed probes never reach the grid.
  let done = 0;
  const results = await Promise.all(
    candidates.map(async (comp) => {
      const ok = await verifyLink(comp.url);
      done++;
      if (showProgress) setStatus(`Verifying links… ${done}/${candidates.length}`);
      return { comp, ok };
    })
  );

  allCompetitions = results.filter(r => r.ok).map(r => r.comp);
  const hidden = results.length - allCompetitions.length;

  render();

  if (!allCompetitions.length) {
    setStatus("No verified competitions available right now.", true);
  } else {
    setStatus(
      `Verified ${allCompetitions.length} competition(s)` +
      (hidden ? ` — hid ${hidden} unsafe or unreachable link(s).` : ".")
    );
  }
}

async function discoverAndAdd() {
  setStatus("Looking for new competitions…");
  const discovered = await runDiscovery();

  if (!discovered.length) {
    setStatus("No new competitions found.");
    markDiscoveryDone();
    return;
  }

  const existing = new Set(allCompetitions.map(c => c.id));
  const newOnes  = discovered.filter(c => !existing.has(c.id));

  if (newOnes.length) {
    allCompetitions = [...allCompetitions, ...newOnes];
    saveDiscoveredCache([...loadDiscoveredCache(), ...newOnes]);
    render();
    setStatus(`Added ${newOnes.length} verified new competition(s).`);
  } else {
    setStatus("No new competitions found.");
  }
  markDiscoveryDone();
}

async function init() {
  try {
    await loadAndVerify({ showProgress: true });

    if (shouldRunDiscovery()) {
      await discoverAndAdd();
    }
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
    await loadAndVerify({ showProgress: true });
    await discoverAndAdd();
  } catch (err) {
    console.error(err);
    setStatus("Refresh failed.", true);
  } finally {
    refreshBtn.disabled = false;
  }
});

// ─── Boot ───────────────────────────────────────────────────────────────────

init();
