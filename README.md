# `daca.me/mcp` — Stateless Streamable HTTP MCP Server (Cloudflare Workers + D1)

Production Cloudflare Worker (`v2.0.0`) serving the stateless Streamable HTTP Model Context Protocol (MCP) endpoint at `https://daca.me/mcp` and real-time visitor edge telemetry at `https://daca.me/api/telemetry` on Cloudflare's `$0/month` free tier.

## Architecture & Protocol Highlights

- **Stateless Streamable HTTP (`src/mcp-server.ts` & `src/index.ts`):** Executes per-request stateless `WebStandardStreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) directly at the Cloudflare Worker edge with zero session-state lock-in and formal `outputSchema`, `structuredContent`, and tool `annotations` (`readOnlyHint`, `idempotentHint`, `destructiveHint`, `openWorldHint`) on every tool.
- **Single Source of Truth (`src/data/canonical.ts`):** Aligned 1:1 with **Irving Computer & Tech Support**'s live Google Business Profile (regular hours `Mon–Fri 6:30 PM – 8:00 PM` evening appointments `6:30 / 7:15 / 8:00 PM`, `Sat–Sun 10:00 AM – 6:00 PM` `America/Chicago`, verified Dec 2026 / Jan 2027 holiday overrides, flat-rate pricing, `$0`-travel Irving/Las Colinas/Valley Ranch ZIPs `75038`–`75063`, cached GBP social proof, explicit **Irving ISD** disambiguation, and hard physical/forensic data recovery exclusions).
- **W3C `traceparent` Zero-PII Observability (`src/tools/phase4.ts`):** Propagates W3C Trace Context (`00-<trace-id>-<span-id>-<flags>`) and logs structured edge request telemetry (`rpc_method`, `primitive_target`, `duration_ms`, `colo`) without ever logging customer arguments, contact details, ZIP codes, IPs, or booking handles.

## MCP Resources (`daca://...`)

- `daca://llms.txt` (`text/plain`) — Canonical `llmstxt.org` discovery briefing with cache metadata.
- `daca://portfolio.md` (`text/markdown`) — Hugo Luna's systems & security architecture portfolio.
- `daca://scripts/win_maintenance_routine.ps1` (`text/x-powershell`) — Production 6-stage Windows BSOD & DISM/SFC recovery PowerShell routine.
- `daca://case-studies/{project_id}` (`application/json` template + enumerated list) — Deep dives for `DaedalusX64`, `Zero-Trust` (24/7 commercial display & endpoint fleet), `daca.me`, and `Workstations`.

## MCP Prompts

- `triage_pc_issue` — Bilingual (`en` / `es`) local PC, laptop, network, and workstation intake workflow enforcing service boundaries, flat-rate quoting, and live D1 slot lookup.
- `scope_agentic_audit` — Executive B2B Agentic Web & Strict CSP diagnostic scoping prompt powered by `audit_agentic_readiness`.

## Available MCP Tools

### Public Discovery & Portfolio Tools (Anonymous)

- `get_agentic_status` — Domain readiness, Cloudflare Pages + Workers + D1 stack, and canonical discovery URLs.
- `get_services` — Consulting offerings plus the merged 11-service **Irving Computer & Tech Support** catalog, ZIP travel zones, exclusions, and Irving ISD disambiguation.
- `get_contact` — Canonical contact channels, `(972) 445-7413` / `sms:+19724457413`, `en`/`es`, GBP hours/holidays, Google Maps (`https://maps.app.goo.gl/od8rUAnA3K1s3oxe7`), and cached GBP social proof.
- `get_llms_txt` — Fetches live `https://daca.me/llms.txt` with `AbortController` timeout protection.
- `get_portfolio` — Fetches live `https://daca.me/portfolio.md` with `AbortController` timeout protection.
- `get_track_record` — Engineering track record across **DaedalusX64** (`Core Contributor (Shinydude100)`), **24/7 commercial display & hardened Linux endpoint fleet lifecycle**, **daca.me**, and **custom workstations**.
- `get_availability` — Consulting capacity plus **Irving Computer & Tech Support** regular hours, holiday schedule, and primary `$0`-travel ZIPs.
- `get_case_study` — Detailed engineering deep dive by `project_name` (`DaedalusX64`, `Zero-Trust`, `daca.me`, or `Workstations`).

### Live D1 & Calendar Transactional Tools (Anonymous, Rate-Limited)

- `check_irving_support_slots` — Queries live `daca-crm` D1 `appointments` + `blackout_dates` in `America/Chicago` (up to 14 days) and returns concrete `IRV-YYYY-MM-DDTHH:MM` `slot_id`s.
- `estimate_irving_repair_quote` — Computes flat-rate labor (`$49`–`$149`), ZIP travel fees (`$0` primary, `+$20` extended DFW, `$49` remote fallback), and `+$30` priority while rejecting physical/forensic data recovery and Irving ISD requests.
- `create_booking_request` — Validates inputs, boundaries, and live D1 slot availability; inserts a `PENDING` hold, fires `env.CALENDAR_WEBHOOK_URL`, and returns an opaque 128-bit Web Crypto `booking_handle` (`bh_<32-hex>`).
- `check_booking_status` — Returns sanitized appointment status and `America/Chicago` window by `booking_handle` with zero customer PII exposure.

### SSRF-Hardened Proof-of-Work Diagnostic Tool (Anonymous, Rate-Limited)

- `audit_agentic_readiness` — Audits any prospect HTTPS domain across `robots.txt`, `sitemap.xml`, `/llms.txt`, `/.well-known/*`, JSON-LD, `Accept: text/markdown`, and `CSP`/`HSTS`/`COOP`/`X-Content-Type-Options` with multi-layer SSRF + DNS-over-HTTPS + 3-hop manual redirect defenses.

### Private Admin CRM Tier (Cloudflare Zero Trust RS256 JWT Gated)

- `list_pending_bookings` — Lists `daca-crm` bookings when authenticated via `Cf-Access-Jwt-Assertion` or `Authorization: Bearer <jwt>` verified against `https://<CF_ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` and `CF_ACCESS_AUD`.
- `update_booking_status` — Updates ticket status/paid amount in `daca-crm` behind Cloudflare Zero Trust RS256 JWT verification.

## Local Development & Verification

```bash
npm install
npx wrangler d1 migrations apply daca-crm --local
npm run type-check
npm test
npm run dev
```
