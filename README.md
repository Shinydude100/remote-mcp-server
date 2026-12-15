# `daca.me/mcp` — Remote Model Context Protocol Server (Cloudflare Workers)

Production Cloudflare Worker serving the live Streamable HTTP Model Context Protocol (MCP) endpoint at `https://daca.me/mcp` and real-time visitor edge telemetry at `https://daca.me/api/telemetry` on Cloudflare's `$0/month` free tier.

## Architecture & Single Source of Truth

- **Frontend & Static Discovery (`https://daca.me`):** Hosted on **Cloudflare Pages (GitHub integration)** with strict `Content-Security-Policy` (`script-src 'self'; style-src 'self'`), zero third-party frontend frameworks, and static agentic discovery surfaces (`/llms.txt`, `/portfolio.md`, `/schema.jsonld`, `/.well-known/mcp.json`, `/.well-known/mcp/server-card.json`, `/.well-known/agent-card.json`).
- **Edge MCP Worker (`src/index.ts` & `src/data/canonical.ts`):** Powered by Cloudflare Workers and typed canonical data (`src/data/canonical.ts`) aligned 1:1 with **Irving Computer & Tech Support**'s live Google Business Profile (operating hours, verified holiday overrides, flat-rate pricing, Irving/Las Colinas/Valley Ranch `$0`-travel ZIPs, cached GBP social proof, and hard business boundaries).
- **Entity Disambiguation & Service Boundaries:**
    - **Independent local IT provider:** Not affiliated with **Irving ISD** (Irving Independent School District) or school-district student Chromebook/device helpdesks.
    - **Data boundary:** Hardware diagnostics, component upgrades, healthy-drive OS cloning/backups, and OS repair only — **no physical or forensic data recovery** on mechanically failed drives.

## Available MCP Tools

- `get_agentic_status` — Domain readiness, Cloudflare Pages + Workers hosting stack, and canonical discovery URLs.
- `get_services` — B2B consulting offerings plus the merged **Irving Computer & Tech Support** local catalog (matched symptoms, GBP search keywords, flat-rate labor pricing, ZIP travel zones, exclusions, and Irving ISD disambiguation).
- `get_contact` — Canonical contact channels, `(972) 445-7413` phone & `sms:+19724457413`, bilingual `en`/`es` support, regular hours (`Mon–Fri 9:00 AM – 8:00 PM`, `Sat–Sun 10:00 AM – 6:00 PM` `America/Chicago`), verified GBP holiday schedule, Google Maps (`https://maps.app.goo.gl/od8rUAnA3K1s3oxe7`), and cached GBP social proof.
- `get_llms_txt` — Fetches live `https://daca.me/llms.txt` with `AbortController` timeout protection.
- `get_portfolio` — Fetches live `https://daca.me/portfolio.md` with `AbortController` timeout protection.
- `get_track_record` — Engineering track record across **DaedalusX64** (`Core Contributor (Shinydude100)` — N64 RDP-to-PSP GU combiners & Allegrex VFPU SIMD), **170-endpoint 24/7 commercial display & Linux kiosk fleet lifecycle**, **daca.me** on Cloudflare Pages + Workers, and **24h stress-tested custom workstations**.
- `get_availability` — Consulting capacity alongside **Irving Computer & Tech Support** operating hours, holiday schedule, and primary `$0`-travel ZIP codes (`75038`, `75039`, `75060`, `75061`, `75062`, `75063`).
- `get_case_study` — Detailed engineering deep dive by `project_name` (`DaedalusX64`, `Zero-Trust`, `daca.me`, or `Workstations`).

## Connect an MCP Client

Configure any Streamable HTTP MCP client (Claude Desktop, Cursor, Cloudflare AI Playground, or `mcp-remote`) against `https://daca.me/mcp`:

```json
{
	"mcpServers": {
		"daca-me": {
			"command": "npx",
			"args": ["mcp-remote", "https://daca.me/mcp"]
		}
	}
}
```

## Local Development & Verification

```bash
npm install
npm run type-check
npm test
npm run dev
```
