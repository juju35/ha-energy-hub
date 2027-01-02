# Repository guide for agents

## Commits
- Write every commit message in **English**, following **Conventional Commits**:
  `type(scope): subject` — types: `feat`, `fix`, `chore`, `docs`, `style`, `refactor`,
  `perf`, `test`, `build`, `ci`, `revert`. Subject in imperative mood, lower case,
  no trailing period, ≤ 72 chars.
- Author identity must be **juju35** (`juju35 <julienstephan29@gmail.com>`), never an assistant identity.
- Messages are checked by **commitlint** (Conventional Commits) via the pre-commit
  `commit-msg` hook; run `pre-commit install` once so the hook is active locally.
- **External contributions**: add the contributor as a commit **co-author** (their GitHub
  noreply address) **only** when they supplied a patch/PR, a translation or a validated
  profile — never for a mere idea or feature issue.
- Keep history clean and linear: small, focused commits, one logical change each.
- `main` is protected by a ruleset: **squash-merge only**, the commit message is the PR
  **title + description** (not the commit list, so the screenshots bot's commits never
  reach `main`); tags follow a `v*` ruleset.

## Before opening a PR — run the checks locally
CI mirrors these; running them first avoids round-trips:
```sh
npm ci && node scripts/build-frontend.mjs   # assembles the frontend files (not committed) the checks below read
pre-commit run -a
vulture custom_components .vulture_whitelist.py --min-confidence 60
npx --yes jscpd@5.4.2 .
pytest
node --test test/*.test.mjs
```

## Releasing — how it works here
**No merge publishes a release**, a `feat` or a `fix` included: a release is started by hand only, with the Release
workflow (`gh workflow run release.yml`), when the maintainer asks for it. It publishes the version of `main` if it
has no tag yet. The notes
gather the CHANGELOG sections of every version since the previous tag.
`release-notes.sh` opens them with a call for support (Buy Me a Coffee, a star): never write these in the CHANGELOG.
**Never create a tag by hand.**

The `Version consistency` check (validate.yml) requires the **same version in every place**,
or the release fails.

## Bumping the version
This is an **INTEGRATION** repo. A bump is complete only when **every** file below
carries the new version, updated together in one commit:
1. `CHANGELOG.md` → add a "## X.Y.Z - YYYY-MM-DD" section at the top (`### Features` | `Fixes` | `Performance` | `Maintenance`).
2. `custom_components/energy_hub/manifest.json` → `"version": "X.Y.Z"`.
3. `custom_components/energy_hub/const.py` → `VERSION: Final = "X.Y.Z"`.
4. `src/energy-hub-panel/core.js` → `ENERGY_HUB_PANEL_VERSION = 'X.Y.Z'` (assembled into `custom_components/energy_hub/frontend/energy-hub-panel.js`).
- Bump rule: `fix` → patch, `feat` → minor, breaking change → major.
- **Bump only when what users install changes** (shipped code, translations, assets of the
  release). CI, workflows, tests, screenshots, README, lint config, CLAUDE.md: no bump, no
  CHANGELOG entry, no version in the title (e.g. `ci: …`, `docs: …`, `test: …`, `chore: …`).
- A change that waits for the next version goes under `## Unreleased` at the top of the changelog, without a
  bump; the next bump turns that heading into its own `## X.Y.Z - YYYY-MM-DD` section.
- A bumping PR/commit title carries the version in parentheses, e.g. `feat: new option (X.Y.Z)`.

## Architecture
- `analytics/`: pure Python, no Home Assistant import, no numpy — clear sky, KPIs, clipping, soiling,
  degradation, shading, mismatch, batteries, cells, finance. Each module cites the method it follows;
  `tests/test_analytics.py` checks them against synthetic series whose answer is known.
- `profiles/*.yaml`: one per integration — entity regexes per role (on the entity's object id),
  strings/units, battery fields, sign conventions, capabilities. New ones start as `status: beta` and
  become `stable` once a user validated them (issue template *Profile validation*).
  A `supplier:` section names the entities beside a meter known by its statistics (`statistic`, whose group is the
  subscription, `entities`, `invoices`, `sync`, `attributes`).
- `meter_days.py` and `invoices.py` answer the panel on request, out of the snapshot: the days of the meters, and the
  bills, for administrators only (never in a snapshot, a sensor, the history or the diagnostics).
- `sources.py` detects the installation (Energy dashboard prefs → profiles → YAML, YAML wins);
  `history.py` integrates readings into buckets, bins and daily records; `engine.py` builds the
  snapshot the panel and the sensors read; `demo.py` simulates an installation.
- The panel (`frontend/energy-hub-panel.js`, assembled from `src/energy-hub-panel/`) is one vanilla custom element, MDI paths inlined,
  en/fr strings inside; it only renders the snapshot (no computation beyond the payback slider).
- After a change of the demo or of the snapshot's shape: `python scripts/screenshots.py --refresh-fixture`
  (a test fails while `test/fixtures/demo.json` is stale).

## README layout
- Header order: H1, then the badge row, then the repo's **own logo** centered under the badges —
  `<p align="center"><img src=".../custom_components/energy_hub/brand/icon.png" width="120"></p>`.
- Keep the call for support under the logo (the Buy Me a Coffee button and a star, short): the Marketplace hides the badge row.
- **Brand logos**: under `## Supported integrations`, a centered `<p align="center">` row of the
  logos of the integrations it builds on, each linking to the integration.
- Keep image `width`/`height` bounded so it doesn't render oversized (HACS/Marketplace).
- Keep the **user guide** badge and the "Read the user guide" button under the intro, linking to
  https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/.
- The README is consumed by the **homeassistant-projects** showcase site at build — keep its
  structure intact. Keep the **Marketplace** install section (badge/button, "Settings →
  Marketplace → Add from link") and the **Buy Me a Coffee** link; the public description must
  not mention the author's city.

## Supported integrations
This builds on other Home Assistant integrations, so keep the `## Supported integrations` section (title verbatim) listing the HA integrations it works on top of, with a link to each, in step with `profiles/`.

## Source layout
- The hand-written frontend is split into ES modules: `src/energy-hub-panel/` (entry `src/energy-hub-panel/index.js`). `scripts/build-frontend.mjs` (`scripts/bundle.mjs`)
  assembles each into `custom_components/energy_hub/frontend/energy-hub-panel.js`, the classic script Home Assistant serves: modules concatenated in
  the order of the entry file, import lines removed, `export` keywords dropped. The assembled files are **not
  committed** (`.gitignore`): build them before the tests, the screenshots and the release zip.
  Smaller frontend files (under ~40 KB) stay hand-written in `custom_components/energy_hub/frontend/`.
- Modules share one scope once assembled, so keep top-level names unique across modules; a new module must be listed
  in its `index.js`.
- Strings: English in `src/energy-hub-panel/strings.js` (`EH_I18N`); the other languages stay JSON files in `custom_components/energy_hub/frontend/i18n/<lang>.json` (committed, fetched on demand).
- The release adds a `.gz` next to each JavaScript file: Home Assistant serves it in the file's place. Replacing a file of an
  installed release by hand means removing its `.gz` too.
- The release minifies the frontend with `scripts/minify.mjs` (esbuild) before the zip; sources, tests and screenshots keep the readable files.

## Translations
- English is the source. Keep every language in sync when a user-facing string changes.
- Languages to keep in sync: en, fr, de, es, it, nl, pt, pl, sr, sr-Latn, ro, da, sv, bg, ru, uk, hu, sk, cs, sl, lv, el (no Irish or Maltese).
- Integration strings: `custom_components/energy_hub/translations/*.json`.
- Panel strings: English in `EH_I18N.en` inside the panel; every other language in
  `custom_components/energy_hub/frontend/i18n/<lang>.json`, fetched on demand (list in `EH_LANGS`).
- Tests check that every language has exactly the English keys and placeholders.

## User guide (docs/) — keep it in step with every change
The user guide at https://juju35.github.io/homeassistant-projects/projects/ha-energy-hub/manual/ is built with Astro (`cd docs && npm ci && npm run build`,
into `docs/dist/`, not committed) to check it; `pages.yml` publishes the old addresses, which lead there, at each merge on `main` that touches
`docs/` and at each release (`release.yml` calls it) — but **nothing updates its content by itself**: the agent does.
It shares its layout with every ha-* user guide (`docs/src/`, shared: change only `docs/guide.config.mjs` and
`docs/content/` here; see `docs/README.md`).
- **Any PR that changes what a user sees or does** (a panel tab or box, a setting, a YAML key, an option, a sensor,
  an alert or its rule, a threshold or a delay, a supported integration, an install step, a default) **updates the
  matching page of `docs/content/` in the same PR**, as it updates the README. A `feat` or `fix` with no change in
  `docs/` must say why in the PR description (e.g. "internal only").
- Where to look: `getting-started.md` (install, options, demo, update), `check-detection.md` (Settings → Sources and
  Installation, entities per role), `complete-setup.md` (planes, inverter, tariff, cost, batteries, consumers,
  strings / panels, panel vs YAML precedence), `panel-tour.md` (one section per tab), `alerts.md` (alert table with
  the rules of `alert_rule` in `src/energy-hub-panel/strings.js`, notifications, event, sensors), `glossary.md`
  (terms shown in the panel), `troubleshooting.md` (FAQ, "How long before…" table of the learning delays; last).
- Facts come from the code, not from memory: labels from `strings.js` (English), keys and precedence from `config.py`,
  delays from the `MIN_DAYS` constants (`analytics/`) and `COMPARATOR_MIN_DAYS` (`views.py`). A new tab, sub-tab or
  page gets its section; a new page needs `title`, `order`, `icon` (an MDI name) and `subtitle` in its front matter.
- The guide is for users, in plain English: what to click or write and why, short sentences, no internals. Each page
  opens with `> [!SUMMARY]` (in short) and each feature gets a `> [!EXAMPLE]`; callouts `> [!TIP]` / `> [!NOTE]` /
  `> [!WARNING]`. The full YAML reference stays in the README; the guide links to it rather than copying it (jscpd
  scans `docs/` too).
- Screenshots: `![alt](shot:overview|760)` shows `screenshots/light-overview.png` of `main`, switched to its
  `dark-*` twin with the theme. A capture the guide needs must also be shown in the README (`check_screenshots.py`).
- `docs/` changes alone are `docs:` PRs: no bump, no CHANGELOG entry.

## Screenshots — do not edit or commit them by hand
The Screenshots workflow regenerates them on the PR branch and commits them as the
`juju35-screenshots[bot]` GitHub App, so the PR checks re-run on that commit by themselves.
They are English, with light/dark twins, rendered from the demo fixture (never real data).
No capture that serves no purpose: every file in `screenshots/` is shown in the README, and the README shows only captures the scripts render — `scripts/check_screenshots.py` (pre-commit hook `screenshots-used`, run in CI) fails otherwise. A capture no longer shown is removed from the screenshot list and deleted; a new one is added to the README with its twin. Tests on `screenshots/` flag only orphan files, never a capture just listed and not rendered yet (the workflow commits it after the first push).

## Conventions
- Prefer YAML over UI configuration; keep configurations minimal; test iteratively.
- Keep `ha-*` repos **independent**: no shared/factored code across repos — duplication is fine.
- English-only README and screenshots; mock/neutral data in any published screenshot.
- Call it the **Marketplace** (Home Assistant 2026.11), not HACS, in docs, issue comments
  and user replies.
- Reply to GitHub issues in the **language of the issue / reporter**, not French by default.
