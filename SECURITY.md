# Security Policy

## Supported Versions

SpareGrid · Nagpur is a working pilot. Security fixes are applied to the latest commit on the `main` branch.

| Version | Supported |
| --- | --- |
| `1.0.x` (`main`) | Yes |

## Security Model & Pilot Boundaries

SpareGrid is designed as a portable pilot for trusted industrial groups:

- **Workspace keys:** Each browser profile generates a random UUID sent in the `X-Workspace-Key` header. Only its digest is stored on the server.
- **Private replies & contact release:** Post ownership is enforced server-side. Replies are visible only to the post owner and the sender. Owner contact details are released only to the selected respondent.
- **Local OCR by default:** Label scanning uses Tesseract.js in the browser. Regular OCR photos stay in browser memory unless the operator explicitly opts into a local Ollama vision model via `SPAREGRID_VISION_MODEL`.
- **Self-reported data:** Stock quantities, specs, workshop directory entries, and identities are self-reported. Do not treat alternative offers or directory links as engineering certifications.
- **Not yet hardened for open public internet rollout:** Before broad public deployment, add verified business accounts, key recovery, moderation, rate limiting, stock expiry, pagination beyond 1,000 posts, and contact-data retention policies.

See [docs/api.md](docs/api.md) and the **Pilot boundaries** section in [README.md](README.md) for details.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities, exposed workspace keys, or private contact data.

Instead:

1. Use **GitHub Private Vulnerability Reporting** under the repository's **Security** tab (`Security → Advisories → Report a vulnerability`), if enabled.
2. Include a clear description, affected endpoint or file, steps to reproduce using synthetic data (such as `example.org` addresses), and potential impact.

If Private Vulnerability Reporting is unavailable, open a minimal issue asking the maintainer (`@StrangeBlade446`) for a private contact channel—without posting exploit details or sensitive data.

We aim to acknowledge reports within **5 business days** and provide a status update or remediation plan once verified.

## Safe Testing Guidelines

- Use isolated or in-memory SQLite databases (`DB_PATH=:memory:`) when testing.
- Never paste real `X-Workspace-Key` values, production `.sqlite` files, or real business phone numbers/emails into issues, screenshots, or pull requests.
