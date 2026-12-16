import { describe, expect, it } from "vitest";
import { handleWellKnownSearch, SEARCH_ENTRIES } from "../src/search.js";

function search(qs: string, method = "GET") {
	const url = new URL(`https://daca.me/.well-known/search${qs}`);
	return handleWellKnownSearch(new Request(url, { method }), url);
}

describe("/.well-known/search", () => {
	it("returns Markdown with required headers", async () => {
		const res = search("?q=repair");
		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
		expect(res.headers.get("Accept-Query")).toBe("q");
		expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
	});

	it("matches entries by normalized, case-insensitive terms", async () => {
		const body = await search("?q=%20%20N64%20%20%20Emulator%20").text();
		expect(body.startsWith("# Search results for: N64 Emulator\n")).toBe(true);
		expect(body).toContain("## [DaedalusX64 — N64 Emulator & Color Combiner Lab](https://daca.me/DaedalusX64/)");
		expect(body).not.toContain("https://daca.me/support/");
	});

	it("ranks the best match first", async () => {
		const body = await search("?q=mcp+booking+irving").text();
		const first = body.split("\n").find((l) => l.startsWith("## "));
		expect(first).toBe("## [daca.me Remote MCP Server](https://daca.me/mcp)");
	});

	it("falls back to all entries for empty or unmatched queries", async () => {
		for (const qs of ["", "?q=", "?q=zzzqqq"]) {
			const body = await search(qs).text();
			for (const e of SEARCH_ENTRIES) expect(body).toContain(`## [${e.title}](${e.url})`);
		}
		expect((await search("").text()).startsWith("# Search results for: all\n")).toBe(true);
	});

	it("collapses newlines so the query cannot inject Markdown headings", async () => {
		const body = await search("?q=a%0A%23%20injected").text();
		expect(body.split("\n")[0]).toBe("# Search results for: a # injected");
	});

	it("rejects non-GET methods", () => {
		const res = search("?q=x", "POST");
		expect(res.status).toBe(405);
		expect(res.headers.get("Allow")).toBe("GET");
	});
});
