# Free-Trading-Competitions-And-Challenges
Discover Free Trading Challenges 

A static GitHub Pages site that curates **free** trading competitions from reputable prop firms and exchanges.

## Features

- **14 verified free competitions** (grow the list by editing `competitions.json`)
- **Link validation** — every source URL is checked before the card is rendered
- **Auto‑discovery** — periodically scans source pages for new competitions and adds them automatically
- **Auto‑deletes expired contests** — client‑side date filter
- **Search & filter** by type (Prop Firm, Exchange, Broker, Platform) and free‑text
- **Zero payment required** — every entry is marked `Free`

## Deploy to GitHub Pages

1. Create a new public repository on GitHub.
2. Upload these files to the repository root:
   - `index.html`
   - `styles.css`
   - `app.js`
   - `competitions.json`
   - `README.md`
3. In the repository, go to **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **Deploy from a branch**.
5. Select the `main` branch and the `/ (root)` folder, then click **Save**.
6. GitHub will publish the site at:
   `https://<your-username>.github.io/<repo-name>/`

No build step, no server, no API keys.

## How link validation works

`app.js` runs `validateUrl()` against every competition URL before rendering. It sends a lightweight `HEAD` request in `no-cors` mode with an 8‑second timeout. If the request fails (network error, DNS failure, timeout), the competition is **not displayed**. This ensures broken links never reach the visitor.

## How auto‑discovery works

`app.js` defines a `DISCOVERY_SOURCES` array — a list of official pages to scan. When the cooldown (6 hours) has elapsed, the script:

1. Fetches each source page (where CORS allows).
2. Parses the HTML for `<a>` tags whose text or href contains keywords like *competition*, *contest*, *tournament*, or *battle*.
3. Builds candidate competition objects.
4. Validates each candidate URL.
5. Merges new, valid entries into the list and caches them in `localStorage`.

If a source blocks cross‑origin requests (CORS), discovery for that source is skipped silently. You can still add competitions manually via `competitions.json`.

## How to add or update competitions

Edit `competitions.json`. Each entry needs:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | unique string |
| `firm` | yes | e.g. `FundedNext` |
| `type` | yes | `Prop Firm`, `Exchange`, `Broker`, or `Platform` |
| `name` | yes | competition name |
| `prize` | yes | short prize summary |
| `entry` | yes | use `Free` |
| `startDate` | yes | ISO `YYYY-MM-DD` |
| `endDate` | yes | ISO `YYYY-MM-DD`; expired entries disappear automatically |
| `url` | yes | official source link — validated before display |
| `description` | yes | 1–2 sentences |
| `tags` | no | array of strings |

## Manual discovery

Click the **↻ Refresh** button in the UI to force a fresh link check and discovery pass outside the 6‑hour cooldown.
