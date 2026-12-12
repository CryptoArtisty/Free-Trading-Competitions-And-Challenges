# Free-Trading-Competitions-And-Challenges
Discover Free Trading Challenges 

A static GitHub Pages site that curates **free** trading competitions from reputable prop firms and exchanges. Expired competitions are automatically hidden on page load.

## Features

- **12 curated free competitions** (grow the list by editing `competitions.json`)
- **Auto-deletes expired contests** — client-side date filter
- **Links to the official source** for every competition
- **Search & filter** by type (Prop Firm, Exchange, Broker) and free-text
- **Zero payment required** — every entry is marked `Free`

## Deploy to GitHub Pages

1. Create a new public repository on GitHub (e.g. `free-trading-comps`).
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
   `https://<your-username>.github.io/free-trading-comps/`

That’s it — no build step, no server, no API keys.

## How to add or update competitions

Edit `competitions.json`. Each entry needs:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | unique string |
| `firm` | yes | e.g. `FundedNext` |
| `type` | yes | `Prop Firm`, `Exchange`, or `Broker` |
| `name` | yes | competition name |
| `prize` | yes | short prize summary |
| `entry` | yes | use `Free` |
| `startDate` | yes | ISO `YYYY-MM-DD` |
| `endDate` | yes | ISO `YYYY-MM-DD`; expired entries disappear automatically |
| `url` | yes | official source link |
| `description` | yes | 1–2 sentences |
| `tags` | no | array of strings |

> If a competition is ongoing with no fixed end date, omit `endDate` or set it far in the future.

## How expiry works

`app.js` runs entirely in the browser. On page load it compares each competition’s `endDate` to the visitor’s current date. Anything whose end date has passed is **not rendered**. No cron jobs or server-side cleanup are needed.
