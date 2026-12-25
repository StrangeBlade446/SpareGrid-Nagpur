# SpareGrid · Nagpur

[![CI](https://github.com/StrangeBlade446/SpareGrid-Nagpur/actions/workflows/ci.yml/badge.svg)](https://github.com/StrangeBlade446/SpareGrid-Nagpur/actions/workflows/ci.yml)
[![Node.js >= 22.18](https://img.shields.io/badge/node-%3E%3D22.18.0-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React 19](https://img.shields.io/badge/react-19.2-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript 5.9](https://img.shields.io/badge/typescript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite 8](https://img.shields.io/badge/vite-8.4-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![SQLite built-in](https://img.shields.io/badge/sqlite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

SpareGrid is a working pilot for **The Missing Spare Part** across Nagpur's industrial belts (`Hingna MIDC`, `Butibori MIDC`, `MIHAN`, `Wadi`, `Kalamna`, and `Nagpur Central`). Maintenance teams search nearby inventory or post an urgent requirement. A dealer, repair shop, or neighbouring factory can list surplus stock, scan shelf labels into a private stockroom register, propose alternative parts, respond privately, and arrange a pickup—with zero external API keys required.

![Exploded steel bearing](public/bearing.webp)

## Contents

- [Highlights](#highlights)
- [Quick start](#quick-start)
- [Architecture](#architecture)
- [Alternative offers and nearby repairs](#alternative-offers-and-nearby-repairs)
- [Stockroom · PS 02, Twist S2](#stockroom--ps-02-twist-s2)
- [Marketplace workflow & handoff](#marketplace-workflow--handoff)
- [Stock import & offline CLI](#stock-import--offline-cli)
- [Documentation index](#documentation-index)
- [Hosting & environment variables](#hosting--environment-variables)
- [Pilot boundaries](#pilot-boundaries)
- [Project layout](#project-layout)
- [Contributing, security & license](#contributing-security--license)

## Highlights

| Capability | What it does |
| --- | --- |
| **Parts Exchange** | Search nearby stock or post urgent requests across 6 Nagpur areas and 10 part categories, with private replies, structured quotes, offer comparison, and reservation handoffs. |
| **Alternative Offers & Repairs** | Suppliers can propose alternate part numbers with mandatory fit/difference notes; buyers see partial lots, related listings, and a bundled local repair-workshop fallback when no full match exists. |
| **Stockroom (`/#stockroom`)** | Rebuild missing storeroom records one shelf at a time using local in-browser Tesseract.js OCR (or optional Ollama vision), count-review prompts, CSV export, and printable shift handover sheets. |
| **Bulk Import & CLI** | Paste spreadsheet cells, upload CSV/TSV/text (up to 25 rows / 100 KB), review inferred categories, or inspect files offline with `scripts/review-stock.mjs`. |
| **Self-contained Pilot** | Single Node.js server using built-in `node:sqlite`, self-hosted Inter font, local WebP illustrations, and local `/ocr/*` model assets. No cloud DB or Maps key needed. |

## Quick start

Use **Node.js 22.18 or newer** and **npm**. The server uses the built-in `node:sqlite` module.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Both the web UI and API run on the same port.

### Common scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Node server with Vite middleware on port 3000 (`127.0.0.1`). |
| `npm run check` | Runs strict TypeScript type checking (`tsc --noEmit`). |
| `npm test` | Runs the automated Node test suite (`node --test tests/*.test.mjs`, 104 tests). |
| `npm run build` | Type-checks and builds the production React bundle into `dist/`. |
| `npm start` | Serves the built client, API routes, and SQLite store on port 3000. |

To review a fresh, temporary database without touching disk:

- **macOS / Linux (POSIX):**
  ```sh
  HOST=127.0.0.1 DB_PATH=:memory: npm start
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:HOST = "127.0.0.1"; $env:DB_PATH = ":memory:"; npm start
  ```

The production build compiles the React interface with Vite after type checking. The Node server serves the built client, handles the exchange and stockroom APIs, and initializes SQLite automatically. A static file host alone won't run the shared exchange.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser Workspace (local X-Workspace-Key)"]
    UI["React 19 + TypeScript + Vite UI"]
    OCR["Tesseract.js OCR (WASM worker)"]
  end

  subgraph Server["Node.js HTTP Server (server.mjs)"]
    EX["/api/exchange (src/service.ts)"]
    SR["/api/stockroom (src/stockService.ts)"]
    ASSETS["/ocr/* & static dist/"]
  end

  subgraph Storage["Local Storage"]
    DB[("SQLite (node:sqlite)\nposts · replies · stockroom")]
    OLLAMA["Optional Ollama Vision\n127.0.0.1:11434"]
  end

  UI -->|GET / POST JSON| EX
  UI -->|GET / POST JSON| SR
  UI -->|Load local model| ASSETS
  OCR -.->|Confirmed fields only| UI
  EX --> DB
  SR --> DB
  SR -.->|Opt-in: SPAREGRID_VISION_MODEL| OLLAMA
```

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.9 (`strict`), Vite 8, Lucide icons, self-hosted Inter font |
| **Validation** | Zod 4 (shared runtime schemas for exchange, quotes, alternatives, and stockroom) |
| **OCR & Vision** | Tesseract.js 6 + `@tesseract.js-data/eng` served from `/ocr/*`; optional local Ollama vision |
| **Backend & DB** | Node.js `http` server (`>= 22.18.0`), built-in `node:sqlite` (WAL mode, FK constraints) |
| **Testing & CI** | `node:test` + `node:assert/strict` (104 tests), GitHub Actions matrix on Node 22 & 24 |

## Alternative offers and nearby repairs

Open **Request board → Offer this part → Offer type → Propose an alternative**. The requester sees the proposal below the original part in **My requests → Manage request**, together with related live listings and partial lots. **Nearby repair options** opens at the bottom when no full match or original quote is available.

See the [demo, architecture and workshop sources](docs/alternatives.md). This release has **104 automated tests**. Earlier PDF guides describe the Stockroom and marketplace releases.

## Stockroom · PS 02, Twist S2

The storekeeper has retired. Rebuild the missing inventory one shelf at a time without needing a previous stock file. Open [Stockroom](http://localhost:3000/#stockroom) or choose **List a part → Scan labels**.

1. Choose **Scan sample labels**. Review the two highlighted labels, confirm each count, and save the drafts. Practice records stay separate from actual inventory.
2. For a real scan, photograph a printed English label or upload a JPG, PNG, or WebP. Crop and rotate as needed. Check the proposed code, category, quantity, and bin against the physical shelf. Use manual entry for unreadable labels.
3. Search for a part, export a CSV, or print a shift handover sheet. An identical part and bin triggers a count review. The app reuses verified names for matching part codes when previous names and categories agree.
4. **List publicly** starts a separate marketplace draft with just the name, code, category, and quantity. Check it before publishing. Manage counts independently of public listings.

For a repeatable upload demo, use [roller-chain.jpg](examples/roller-chain.jpg) in a test profile. Look for `RK-904`, 9 units, and `Rack C / Shelf 5`. Unlike the built-in sample, this file is treated as a normal upload.

**Read the [Stockroom architecture and demo guide](docs/SpareGrid-Stockroom-Architecture.pdf)** or [edit the Word version](docs/SpareGrid-Stockroom-Architecture.docx). It explains the 90-second pitch, data flow, full technology stack, endpoint contracts, setup, checks, and limitations. The marketplace guides below describe the preceding release. The Stockroom release included the original 86 tests plus 12 Stockroom tests.

### Recognition and storage

- The default scanner uses Tesseract.js in the browser. No API key is needed. Keep the Node server running so the browser can load the worker, model, and WebAssembly files from the app. Only confirmed stock fields are stored in SQLite. Regular OCR photos stay in browser memory.
- For unlabelled objects, optionally run Ollama on the Node machine, install a vision model, and set `SPAREGRID_VISION_MODEL` before startup. Page 6 of the guide has commands for Windows, macOS, and Linux. Opting in sends a resized image to the application server for model processing. Treat all suggestions as estimates.
- The private register belongs to the current browser workspace. Keep that profile and export regular copies. Back up any existing database before upgrading. On startup, the application adds the `stockroom` table to the same database. Keep the same site origin, browser profile, and database path to retain access.
- The Stockroom code lives in `src/Stockroom.tsx`, `src/PhotoPreview.tsx`, `src/stockroom.css`, `src/scanner.ts`, `src/stockroom.ts`, `src/stockService.ts`, and `stockroom.sql`. See [Stockroom tests](tests/stockroom.test.mjs) for worked API examples.

## Marketplace workflow & handoff

Open the [pitch and feature guide](docs/SpareGrid-Pitch-and-Features.pdf) for the one-minute pitch, three-profile demo, and judge questions. See the [technical walkthrough](docs/SpareGrid-Technical-Guide.pdf) for setup, data flow, matching, and troubleshooting. Editable Word versions are in the same folder.

- **Request board → Offer a part** finds live requests from other teams. Use **Open to me** for unanswered opportunities or **Matches my stock** for requests one of your listings could cover.
- **Offer this part** opens the supplier form. Optionally draft from matching stock. Provide a pickup delay in minutes and an optional whole-rupee total. Check quantities and fit before sending. A sample preview sends nothing. **List this part** on a sample requirement starts a separate real stock form.
- **My activity** has dedicated links for [My listings](http://localhost:3000/#activity/listings), [My requests](http://localhost:3000/#activity/requests), and [Sent replies](http://localhost:3000/#activity/replies). Each action returns to its relevant section.
- **Compare offers** appears when the owner opens a request with two or more replies. Sort by newest, earliest pickup, or lowest total. Selecting an offer reserves that request only. Update any separate stock listing manually.

### Try a complete handoff

1. Open the app in two separate browser profiles (for example, a normal window and a private window). Each receives a separate random workspace key.
2. As the factory, post a request for a part with its specification, quantity, area, and urgency. Use a test email such as `plant@example.org`.
3. As the supplier, open **Request board**, select the request, and choose **Offer this part**. Reply with availability, the pickup window, and a different test email.
4. In the first window, open **My activity**. The feed refreshes every 20 seconds, on focus, and on manual refresh. Choose the reply and confirm. The post leaves the open board and the selected supplier can see the factory’s contact.
5. Coordinate pickup outside the app. The owner can then mark the handoff complete. The same process works from a stock listing through **Request pickup**.

Open your own request in **My activity** to see possible nearby stock matches. The app compares normalized part numbers, checks available units, and ranks eligible listings by area. A name match is used when a code is missing. Confirm compatibility with the supplier.

Sample listings illustrate the interface and never accept replies. Hide them under **Filters** to see only user posts. Photos illustrate categories. Distances are rough area estimates used for sorting. Confirm stock, fit, condition, identity, and the collection point directly with the other party.

## Stock import & offline CLI

Choose **List a part → Import stock**. Paste spreadsheet cells, upload CSV, or enter one name per line. Quoted fields and tab-separated values are supported. Use up to 25 rows per batch. A header is optional. Review quantities and inferred categories before publishing.

```csv
name,code,quantity,details
Deep groove bearing,6205-2RS,6,Double seal
"Ball valve, brass",BV-25,2,1 inch
M18 proximity sensor,,1,
```

Missing quantities default to one and imported condition is unspecified. For records kept on paper, a descriptive name, quantity, area, and business contact are enough to get started.

To inspect a stock file locally before opening the website, run the preview from the repository root. It prints a JSON report and leaves the exchange untouched:

```sh
node scripts/review-stock.mjs examples/stock.csv
```

## Documentation index

| Document | Format | Covers |
| --- | --- | --- |
| [Alternative offers & repairs](docs/alternatives.md) | Markdown | Demo script, architecture, workshop sources, and checks |
| [Exchange API](docs/api.md) | Markdown | Feed, publication format, quotes, visibility, and status codes |
| [Supplier import guide](docs/import.md) | Markdown | CSV/TSV/paper examples, error troubleshooting, and CLI usage |
| [Release checks](docs/checks.md) | Markdown | Pointer/keyboard, reduced motion, mobile, offline recovery, and handoff rehearsal |
| Stockroom architecture & demo | [PDF](docs/SpareGrid-Stockroom-Architecture.pdf) · [DOCX](docs/SpareGrid-Stockroom-Architecture.docx) | 90-second pitch, OCR/Ollama data flow, endpoints, and setup |
| Pitch & features | [PDF](docs/SpareGrid-Pitch-and-Features.pdf) · [DOCX](docs/SpareGrid-Pitch-and-Features.docx) | One-minute pitch, three-profile demo, and judge Q&A |
| Technical guide | [PDF](docs/SpareGrid-Technical-Guide.pdf) · [DOCX](docs/SpareGrid-Technical-Guide.docx) | Setup, data flow, matching logic, and troubleshooting |
| [Changelog](CHANGELOG.md) | Markdown | Release history and test progression |

## Hosting & environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listening port. |
| `HOST` | `127.0.0.1` (dev) / `0.0.0.0` (start) | Bind address. |
| `DB_PATH` | `data/sparegrid.sqlite` | SQLite database file path (or `:memory:` for temporary testing). |
| `SPAREGRID_VISION_MODEL` | *(unset)* | Optional local Ollama vision model for unlabelled object inspection. |

- Use a Node web service with a persistent writable disk. Run `npm ci && npm run build` during build and `npm start` for the service. Use HTTPS.
- Set `DB_PATH` to an absolute SQLite file on the persistent volume.
- Run one application instance per SQLite file. Back up the database with SQLite-aware tools. No API keys or external media services are required.
- This checkout is the portable Node edition. A private hosted edition can use the same React UI and exchange logic with managed SQL storage.

### Vercel demo deployment

The repository also includes `vercel.json`, `scripts/copy-ocr.mjs`, and serverless Web API handlers under `api/` (`api/exchange.mjs`, `api/stockroom.mjs`) so it can deploy directly to Vercel with local in-browser Tesseract.js OCR assets bundled into `dist/ocr/`.

> **Note:** On Vercel, the default adapter uses ephemeral `/tmp/sparegrid.sqlite` storage (no external database required). Data resets on serverless cold starts and is not shared across scaled instances. For a durable multi-user pilot, swap `api/_db.mjs` to a persistent database (such as Turso/libSQL or Neon Postgres) or deploy `server.mjs` on a Node host with a persistent volume. Optional Ollama vision (`SPAREGRID_VISION_MODEL`) only runs where Ollama is reachable on `127.0.0.1:11434`.

## Pilot boundaries

- The portable app uses a browser-held random key. Only its digest is stored on the server. Bookmarks and location preferences are device-local. Losing browser storage loses management access to guest posts.
- The API checks post ownership, keeps replies private to sender and recipient, and releases the owner's contact to the selected respondent. Stock and identities are self-reported. Confirmation reserves the entire post. List any remaining quantity separately.
- Start with a small group in Hingna MIDC and agree on a named inventory contact per business. Track time to first reply, request-to-close time, and actual successful pickups with the participants. Expand area by area once supply coverage improves.
- Before a public rollout, add verified business accounts, recovery, moderation, rate limiting, stock expiry, paginated results beyond the pilot feed of 1,000 posts, and a retention policy for contact data. There is no live GPS, payment processing, supplier integration, or automated delivery.

## Project layout

```text
SpareGrid-Nagpur/
├── .github/                 # CI workflow, issue forms, PR template
├── docs/                    # Markdown, PDF, and DOCX guides
├── examples/                # Sample CSV, TSV, paper list, and roller-chain.jpg
├── public/                  # Self-hosted Inter font, favicon, WebP part images
├── scripts/
│   └── review-stock.mjs     # Offline CSV/TSV/text stock preview CLI
├── src/
│   ├── Exchange.tsx         # Navigation, filtering, saved items, activity, pointer FX
│   ├── Forms.tsx            # Listing, import, request, quote, and handoff dialogs
│   ├── Options.tsx          # Alternative offers and nearby repair leads UI
│   ├── PhotoPreview.tsx     # Label image crop/rotate preview
│   ├── Stockroom.tsx        # Private shelf-by-shelf register UI
│   ├── model.ts             # Normalization, CSV parser, distances, sample data
│   ├── options.ts           # Alternative matching and workshop directory
│   ├── scanner.ts           # Local Tesseract.js OCR wrapper
│   ├── service.ts           # Exchange API validation and persistence
│   ├── stockroom.ts         # Stockroom helpers and identity keys
│   ├── stockService.ts      # Stockroom API and optional Ollama vision
│   └── *.css                # Core, stockroom, and options stylesheets
├── tests/                   # 104 automated Node tests and fixtures
├── database.mjs             # node:sqlite adapter and migrations
├── schema.sql               # Exchange tables (posts, replies)
├── stockroom.sql            # Additive stockroom table migration
└── server.mjs               # HTTP server, API dispatch, static & /ocr/* serving
```

## Contributing, security & license

- Contributions are welcome—see [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md).
- To report a security issue privately, see [SECURITY.md](SECURITY.md).
- Source code is licensed under the [MIT License](LICENSE).
- Inter is self-hosted under the [SIL Open Font License](public/inter-LICENSE.txt). Interface icons use [Lucide](https://lucide.dev/). Product images are generated illustrations.
