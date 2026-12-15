# `daca.me/mcp` — Remote Model Context Protocol Server (Cloudflare Workers + D1)

Production Cloudflare Worker serving the live Streamable HTTP Model Context Protocol (MCP) endpoint at `https://daca.me/mcp` and real-time visitor edge telemetry at `https://daca.me/api/telemetry` on Cloudflare's `$0/month` free tier.

## Architecture & Single Source of Truth

- **Frontend & Static Discovery (`https://daca.me`):** Hosted on **Cloudflare Pages (GitHub integration)** with strict `Content-Security-Policy` (`script-src 'self'; style-src 'self'`), zero third-party frontend frameworks, and static agentic discovery surfaces (`/llms.txt`, `/portfolio.md`, `/schema.jsonld`, `/.well-known/mcp.json`, `/.well-known/mcp/server-card.json`, `/.well-known/agent-card.json`).
- **Edge MCP Worker (`src/index.ts`, `src/data/canonical.ts`, `src/tools/`):** Powered by Cloudflare Workers + Cloudflare D1 (`daca-crm`) aligned 1:1 with **Irving Computer & Tech Support**'s live Google Business Profile (operating hours, verified holiday overrides, flat-rate pricing, Irving/Las Colinas/Valley Ranch `$0`-travel ZIPs, cached GBP social proof, and hard business boundaries).
- **Entity Disambiguation & Service Boundaries:**
    - **Independent local IT provider:** Not affiliated with **Irving ISD** (Irving Independent School District) or school-district student Chromebook/device helpdesks.
    - **Data boundary:** Hardware diagnostics, component upgrades, healthy-drive OS cloning/backups, and OS repair only — **no physical or forensic data recovery** on mechanically failed drives.

## Available MCP Tools

### Discovery & Portfolio Tools

- `get_agentic_status` — Domain readiness, Cloudflare Pages + Workers + D1 stack, and canonical discovery URLs.
- `get_services` — B2B consulting offerings plus the merged **Irving Computer & Tech Support** local catalog (matched symptoms, GBP search keywords, flat-rate labor pricing, ZIP travel zones, exclusions, and Irving ISD disambiguation).
- `get_contact` — Canonical contact channels, `(972) 445-7413` phone & `sms:+19724457413`, bilingual `en`/`es` support, regular hours (`Mon–Fri 9:00 AM – 8:00 PM`, `Sat–Sun 10:00 AM – 6:00 PM` `America/Chicago`), verified GBP holiday schedule, Google Maps (`https://maps.app.goo.gl/od8rUAnA3K1s3oxe7`), and cached GBP social proof.
- `get_llms_txt` — Fetches live `https://daca.me/llms.txt` with `AbortController` timeout protection.
- `get_portfolio` — Fetches live `https://daca.me/portfolio.md` with `AbortController` timeout protection.
- `get_track_record` — Engineering track record across **DaedalusX64** (`Core Contributor (Shinydude100)`), **170-endpoint 24/7 commercial display & Linux kiosk fleet lifecycle**, **daca.me** on Cloudflare Pages + Workers, and **24h stress-tested custom workstations**.
- `get_availability` — Consulting capacity alongside **Irving Computer & Tech Support** operating hours, holiday schedule, and primary `$0`-travel ZIP codes (`75038`, `75039`, `75060`, `75061`, `75062`, `75063`).
- `get_case_study` — Detailed engineering deep dive by `project_name` (`DaedalusX64`, `Zero-Trust`, `daca.me`, or `Workstations`).

### Live D1 & Calendar Transactional Tools

- `check_irving_support_slots` — Queries live `daca-crm` D1 `appointments` + `blackout_dates` (seeded with verified Dec 2026 / Jan 2027 GBP holiday hours) in `America/Chicago` across up to 14 days and returns concrete `slot_id`s (`IRV-YYYY-MM-DDTHH:MM`).
- `estimate_irving_repair_quote` — Computes flat-rate labor (`$49`–`$149`), locked ZIP travel zones (`$0` Irving/Las Colinas/Valley Ranch, `+$20` extended DFW, `$49` remote fallback for out-of-area ZIPs), and optional `+$30` same-day priority while programmatically rejecting physical/forensic data recovery and Irving ISD institutional inquiries.
- `create_booking_request` — Enforces Zod input validation, SHA-256 hashed per-IP rate limiting, and server-side slot/boundary re-validation; inserts a `PENDING` hold into D1 `appointments`, triggers `env.CALENDAR_WEBHOOK_URL`, and returns an unguessable 128-bit Web Crypto `booking_handle` (`bh_<32-hex>`).
- `check_booking_status` — Returns sanitized appointment status, time window (`America/Chicago`), and service summary by `booking_handle` with zero customer PII exposure and zero sequential ID enumeration.

### SSRF-Hardened Consulting Diagnostic Tool

- `audit_agentic_readiness` — Live proof-of-work audit demonstrating Hugo Luna's `$5,000–$10,000` Agentic Web & Security Engineering offering against any prospect domain. Enforces HTTPS-only targets, rejects custom ports/userinfo, blocks loopback, RFC 1918, link-local (`169.254.0.0/16`, `fe80::/10`), IPv6 ULA (`fc00::/7`), CGNAT (`100.64.0.0/10`), and cloud metadata IPs (both literal and via DNS-over-HTTPS resolution), caps redirects at 3 hops (re-validating every hop), caps each fetch at 3.5s and 256 KB, and returns a 100-point JSON scorecard (`score`, `passed_checks`, `missing_surfaces`, `security_findings`, `recommended_consulting_tier`).

## Additive D1 Migrations (`daca-crm`)

All migrations in `migrations/` are strictly additive (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`) and never drop or alter existing `clients` or `appointments` columns:

```bash
# Local SQLite D1 development
npx wrangler d1 migrations apply daca-crm --local

# Production Cloudflare D1
npx wrangler d1 migrations apply daca-crm --remote
```

## Local Development & Verification

```bash
npm install
npm run type-check
npm test
npm run dev
```
