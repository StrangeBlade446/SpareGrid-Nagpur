# Contributing to SpareGrid · Nagpur

Thank you for your interest in contributing to SpareGrid. Contributions that improve reliability, usability, accessibility, documentation, or test coverage are welcome.

## Prerequisites

- **Node.js** `>= 22.18.0` (required for the built-in `node:sqlite` module)
- **npm** (included with Node.js)
- No external API keys or cloud services are required to develop or run tests.

## Local Setup

```sh
git clone https://github.com/StrangeBlade446/SpareGrid-Nagpur.git
cd SpareGrid-Nagpur
npm ci
npm run dev
```

Open `http://localhost:3000`. Both the web client and API endpoints (`/api/exchange`, `/api/stockroom`, `/ocr/*`) run on the same port.

To test against an empty, temporary database:

- **macOS / Linux (POSIX):**
  ```sh
  HOST=127.0.0.1 DB_PATH=:memory: npm start
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:HOST = "127.0.0.1"; $env:DB_PATH = ":memory:"; npm start
  ```

## Workflow

1. Fork the repository and create a feature or fix branch from `main`.
2. Keep changes focused and small—one logical change per pull request.
3. Follow the existing TypeScript, React, and CSS conventions (`strict: true`, minimal dependencies, self-hosted assets, accessible dialogs, and reduced-motion support).
4. Add or update tests under `tests/` when changing behavior in `src/`, `server.mjs`, `database.mjs`, or `scripts/`.
5. Update relevant Markdown docs in `docs/` when changing API contracts, import rules, or UI flows.

## Commit Messages

Use clear [Conventional Commits](https://www.conventionalcommits.org/) prefixes matching the repository history:

- `feat(<scope>):` new feature or user-facing capability
- `fix(<scope>):` bug fix
- `docs:` documentation updates
- `test:` test additions or fixes
- `refactor:` code restructuring without behavior changes
- `ci:` workflow or repository automation updates
- `chore:` tooling, config, or maintenance

## Required Checks Before Opening a PR

Run all of the following from the repository root:

```sh
npm run check
npm test
npm run build
node scripts/review-stock.mjs examples/stock.csv
```

For UI changes, also walk through the manual verification checklist in [docs/checks.md](docs/checks.md), including keyboard navigation, reduced motion, narrow mobile layouts, and offline recovery.

## Reporting Bugs & Suggesting Features

Use the GitHub issue templates:

- **Bug reports:** include Node.js version, browser/OS, screen size, input method, motion preference, and reproduction steps. Use `example.org` test contacts and never share `X-Workspace-Key` values in issues or screenshots.
- **Feature requests:** describe the maintenance/stockroom workflow problem, proposed behavior, and any pilot constraints.

## Scope & Safety Notes

- Keep product illustrations, fonts, and OCR assets local—do not introduce mandatory external API keys or trackers.
- Do not commit `.sqlite*` databases, `data/`, `node_modules/`, `dist/`, or `.env` files.
- All automated tests must run cleanly against isolated SQLite stores without network access.
