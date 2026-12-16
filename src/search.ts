/**
 * Lightweight `/.well-known/search` endpoint for daca.me.
 *
 * Lets AI agents query core site routes, services, and MCP capabilities as
 * Markdown with zero external search indexes, storage bindings, or quotas.
 */

export interface SearchEntry {
	title: string;
	url: string;
	summary: string;
	keywords: string[];
}

export const SEARCH_ENTRIES: readonly SearchEntry[] = [
	{
		title: "Hugo Luna — Systems & Security Architect",
		url: "https://daca.me/",
		summary:
			"24/7 commercial display & Linux kiosk fleets (170+ endpoints), Zero Trust endpoint hardening, custom workstations, and Cloudflare Edge/MCP architecture.",
		keywords: ["portfolio", "consulting", "fleet", "security", "linux", "ubuntu", "cloudflare"],
	},
	{
		title: "Irving Computer & Tech Support",
		url: "https://daca.me/support/",
		summary:
			"Flat-rate local PC repair, diagnostics, OS migration, custom workstation builds, and bilingual EN/ES booking in Irving & DFW, TX.",
		keywords: ["repair", "pc", "dallas", "dfw", "booking", "spanish", "espanol", "build"],
	},
	{
		title: "DaedalusX64 — N64 Emulator & Color Combiner Lab",
		url: "https://daca.me/DaedalusX64/",
		summary:
			"C++ & MIPS VFPU reverse-engineering showcase with an interactive 2-cycle N64 RDP to Sony PSP GU color combiner playground.",
		keywords: ["n64", "psp", "emulator", "emulation", "rdp", "vfpu", "mips", "nintendo"],
	},
	{
		title: "daca.me Remote MCP Server",
		url: "https://daca.me/mcp",
		summary:
			"Stateless Streamable HTTP MCP server exposing live Irving repair availability, quote estimation, booking requests, and agentic readiness audits.",
		keywords: ["mcp", "tools", "agent", "ai", "json-rpc", "availability", "quote", "audit"],
	},
];

const MAX_QUERY_LENGTH = 200;

/** Collapses whitespace (incl. newlines) and trims/limits the raw query for safe echoing. */
export function normalizeQuery(raw: string): string {
	return raw.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH);
}

/** Lowercases the normalized query and splits it into unique search terms. */
export function toSearchTerms(query: string): string[] {
	return [...new Set(query.toLowerCase().split(" ").filter(Boolean))];
}

/** Returns entries ranked by matched-term count; falls back to all entries when nothing matches. */
export function searchEntries(terms: string[]): readonly SearchEntry[] {
	if (terms.length === 0) return SEARCH_ENTRIES;

	const scored = SEARCH_ENTRIES.map((entry, index) => {
		const haystack = [entry.title, entry.url, entry.summary, ...entry.keywords]
			.join(" ")
			.toLowerCase();
		const score = terms.reduce((n, term) => (haystack.includes(term) ? n + 1 : n), 0);
		return { entry, index, score };
	}).filter((s) => s.score > 0);

	if (scored.length === 0) return SEARCH_ENTRIES;

	return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.entry);
}

export function renderSearchMarkdown(query: string, entries: readonly SearchEntry[]): string {
	const lines = [`# Search results for: ${query || "all"}`, ""];
	for (const entry of entries) {
		lines.push(`## [${entry.title}](${entry.url})`, "", entry.summary, "");
	}
	return lines.join("\n");
}

export function handleWellKnownSearch(request: Request, url: URL): Response {
	if (request.method !== "GET") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: { Allow: "GET", "Content-Type": "text/plain; charset=utf-8" },
		});
	}

	const query = normalizeQuery(url.searchParams.get("q") || "");
	const body = renderSearchMarkdown(query, searchEntries(toSearchTerms(query)));

	return new Response(body, {
		status: 200,
		headers: {
			"Content-Type": "text/markdown; charset=utf-8",
			"Accept-Query": "q",
			"Cache-Control": "public, max-age=300",
			"Access-Control-Allow-Origin": "*",
			"X-Content-Type-Options": "nosniff",
		},
	});
}
