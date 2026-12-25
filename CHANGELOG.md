# Changelog

All notable changes to **SpareGrid · Nagpur** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-12-25

### Added

#### Repository & Open-Source Packaging
- MIT `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, and `CHANGELOG.md`.
- `.gitattributes` line-ending normalization and binary asset markers.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) running type checks, automated tests, production build, and stock-preview CLI checks on Node.js 22 and 24.
- Structured GitHub issue templates and pull request template.
- Expanded `README.md` with architecture overview, feature summary, documentation index, and Windows/POSIX local run commands.

#### Alternative Offers & Nearby Repairs
- Added supplier alternative-offer proposals (`Request board → Offer this part → Offer type → Propose an alternative`) with required alternate code and difference/check notes validated via Zod (`src/Forms.tsx`, `src/service.ts`).
- Added requester-facing related listings and partial-lot comparison below the original specification (`src/Options.tsx`, `src/options.ts`, `src/options.css`).
- Added bundled **Nearby repair options** workshop directory filtered by part category and sorted by request area, with zero external Maps API keys required.
- Added six automated tests in `tests/options.test.mjs` and walkthrough guide in [docs/alternatives.md](docs/alternatives.md) (104 total tests).

#### Stockroom · PS 02, Twist S2
- Added private shelf-by-shelf inventory register at `/#stockroom` (`src/Stockroom.tsx`, `src/PhotoPreview.tsx`, `src/stockroom.css`, `src/stockroom.ts`, `src/stockService.ts`).
- Added additive `stockroom` SQLite table (`stockroom.sql`) with revision tracking and per-workspace unique identity keys.
- Added in-browser OCR label scanning via Tesseract.js served locally from `/ocr/*` (`src/scanner.ts`), plus sample label workflow and repeatable upload fixture (`examples/roller-chain.jpg`).
- Added optional local Ollama vision estimation behind `SPAREGRID_VISION_MODEL` for unlabelled parts.
- Added CSV export, printable shift handover sheet, duplicate-count review, verified-name reuse, and one-click public marketplace draft creation.
- Added 12 Stockroom tests in `tests/stockroom.test.mjs` and architecture guide (`docs/SpareGrid-Stockroom-Architecture.pdf` / `.docx`).

#### Core Marketplace Exchange & Bulk Import
- Shared industrial spare-parts exchange for Nagpur (`Hingna MIDC`, `Butibori MIDC`, `MIHAN`, `Wadi`, `Kalamna`, `Nagpur Central`) using React 19, TypeScript, Vite 8, Node.js built-in SQLite (`node:sqlite`), and Zod.
- Workspace-key (`X-Workspace-Key`) ownership model keeping replies private to owner and sender, revealing owner contact only to the selected respondent.
- Structured supplier quotes with pickup delay and optional INR total, plus offer sorting and comparison.
- Bulk CSV, TSV, and plain-text stock import (up to 25 rows / 100 KB) and offline preview CLI (`scripts/review-stock.mjs`).
- Self-hosted Inter font (SIL OFL), Lucide icons, category product illustrations, reduced-motion support, and keyboard-accessible dialogs.
- Initial 86 automated tests covering assets, catalogue, database transactions, exchange actions, handoffs, imports, offers, publishing, review CLI, search, and suggestions.
