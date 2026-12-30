import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	classifyBeaconBot,
	handleBeaconRequest,
	sanitizeBeaconEvent,
	sanitizeBeaconPage,
	sanitizeBeaconRefHost,
} from "../src/beacon.js";

function createLocalBeaconD1(): { db: D1Database; raw: DatabaseSync } {
	const raw = new DatabaseSync(":memory:");
	const migrationSql = fs.readFileSync(
		path.join(process.cwd(), "migrations/0003_beacon_hits.sql"),
		"utf8",
	);
	raw.exec(migrationSql);

	function makeStatement(sql: string, boundValues: unknown[] = []) {
		return {
			bind(...values: unknown[]) {
				return makeStatement(sql, values);
			},
			async run() {
				const stmt = raw.prepare(sql);
				const info = stmt.run(...(boundValues as never[]));
				return {
					results: [],
					success: true,
					meta: { changes: info.changes, last_row_id: info.lastInsertRowid },
				};
			},
		};
	}

	const db = {
		prepare(sql: string) {
			return makeStatement(sql);
		},
	} as unknown as D1Database;

	return { db, raw };
}

function createMockCtx() {
	const pending: Promise<unknown>[] = [];
	const ctx: Pick<ExecutionContext, "waitUntil"> = {
		waitUntil(promise: Promise<unknown>) {
			pending.push(promise);
		},
	};
	return {
		ctx,
		pending,
		async flush() {
			await Promise.all(pending);
		},
	};
}

function makeBeaconRequest(
	body: unknown,
	headers: Record<string, string> = {},
	method = "POST",
	pathname = "/api/beacon",
): Request {
	const init: RequestInit = {
		method,
		headers: {
			"Content-Type": "text/plain;charset=UTF-8",
			"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
			...headers,
		},
	};
	if (method === "POST" && body !== undefined) {
		init.body = typeof body === "string" ? body : JSON.stringify(body);
	}
	return new Request(`https://daca.me${pathname}`, init);
}

describe("/api/beacon privacy-first D1 hit counter", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns 204 with same-origin https://daca.me CORS on OPTIONS", async () => {
		const res = await handleBeaconRequest(makeBeaconRequest(undefined, {}, "OPTIONS"));
		expect(res.status).toBe(204);
		expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://daca.me");
		expect(res.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
		expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
		expect(res.headers.get("Cache-Control")).toBe("no-store");
		expect(res.headers.get("Set-Cookie")).toBeNull();
		expect(await res.text()).toBe("");
	});

	it("returns 405 with Allow: POST, OPTIONS on GET, DELETE, PUT, and HEAD", async () => {
		for (const method of ["GET", "DELETE", "PUT", "HEAD"]) {
			const res = await handleBeaconRequest(makeBeaconRequest(undefined, {}, method));
			expect(res.status).toBe(405);
			expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
			expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://daca.me");
			expect(res.headers.get("Cache-Control")).toBe("no-store");
			expect(res.headers.get("Set-Cookie")).toBeNull();
		}
	});

	it("rejects bad, empty, non-object, or oversized JSON with 400 and zero D1 writes", async () => {
		const { db, raw } = createLocalBeaconD1();
		const { ctx, pending } = createMockCtx();

		for (const badBody of ["{malformed", "", "[]", "null", '"str"', "42", "x".repeat(5000)]) {
			const res = await handleBeaconRequest(makeBeaconRequest(badBody), { DB: db }, ctx);
			expect(res.status).toBe(400);
			expect(res.headers.get("Cache-Control")).toBe("no-store");
			expect(res.headers.get("Set-Cookie")).toBeNull();
		}

		expect(pending).toHaveLength(0);
		const rows = raw.prepare("SELECT * FROM hits").all();
		expect(rows).toHaveLength(0);
	});

	it("upserts human POST hits via ctx.waitUntil, increments count on conflict, and does not console.log", async () => {
		const { db, raw } = createLocalBeaconD1();
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const fixedNow = new Date("2026-12-30T15:04:05Z");

		const firstCtx = createMockCtx();
		const res1 = await handleBeaconRequest(
			makeBeaconRequest({
				page: "/DaedalusX64/?utm_source=secret#combiner",
				event: "book_click",
				ref: "https://news.ycombinator.com/item?id=99999",
			}),
			{ DB: db },
			firstCtx.ctx,
			{ now: fixedNow },
		);

		expect(res1.status).toBe(204);
		expect(res1.headers.get("Cache-Control")).toBe("no-store");
		expect(res1.headers.get("Access-Control-Allow-Origin")).toBe("https://daca.me");
		expect(res1.headers.get("Set-Cookie")).toBeNull();
		expect(firstCtx.pending).toHaveLength(1);
		await firstCtx.flush();

		const secondCtx = createMockCtx();
		const res2 = await handleBeaconRequest(
			makeBeaconRequest({
				page: "/DaedalusX64/",
				event: "book_click",
				ref: "news.ycombinator.com",
			}),
			{ DB: db },
			secondCtx.ctx,
			{ now: fixedNow },
		);
		expect(res2.status).toBe(204);
		await secondCtx.flush();

		expect(logSpy).not.toHaveBeenCalled();

		const rows = raw
			.prepare("SELECT day, page, event, ref_host, bot, count FROM hits")
			.all() as Array<Record<string, unknown>>;
		expect(rows).toEqual([
			{
				day: "2026-12-30",
				page: "/DaedalusX64/",
				event: "book_click",
				ref_host: "news.ycombinator.com",
				bot: "human",
				count: 2,
			},
		]);
	});

	it("classifies AI bot User-Agents, logs structured zero-PII JSON, and upserts bot counts", async () => {
		const { db, raw } = createLocalBeaconD1();
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		const fixedNow = new Date("2026-12-30T18:00:00Z");

		const samples: Array<[string, string]> = [
			["Mozilla/5.0 (compatible; GPTBot/1.1; +https://openai.com/gptbot)", "GPTBot"],
			["Mozilla/5.0 AppleWebKit/537.36 (compatible; ChatGPT-User/1.0)", "ChatGPT-User"],
			["OAI-SearchBot/1.0 (+https://openai.com/searchbot)", "OAI-SearchBot"],
			["Mozilla/5.0 (compatible; claudebot/1.0; +https://anthropic.com)", "ClaudeBot"],
			["Mozilla/5.0 (compatible; PerplexityBot/1.0)", "PerplexityBot"],
			["Mozilla/5.0 (compatible; Google-Extended)", "Google-Extended"],
			["Mozilla/5.0 (Applebot-Extended/1.0)", "Applebot-Extended"],
			["Mozilla/5.0 (compatible; Bytespider)", "Bytespider"],
			["Mozilla/5.0 (compatible; Gemini-Deep-Research/1.0)", "Gemini"],
			["meta-externalagent/1.1 (+https://developers.facebook.com)", "Meta-ExternalAgent"],
		];

		for (const [ua, expectedBot] of samples) {
			expect(classifyBeaconBot(ua)).toBe(expectedBot);
			const mockCtx = createMockCtx();
			const res = await handleBeaconRequest(
				makeBeaconRequest(
					{ page: "/", ref: "https://chatgpt.com/c/opaque-thread" },
					{
						"User-Agent": ua,
						"CF-Connecting-IP": "203.0.113.77",
						Cookie: "session=should_never_be_read",
					},
				),
				{ DB: db },
				mockCtx.ctx,
				{ now: fixedNow },
			);
			expect(res.status).toBe(204);
			await mockCtx.flush();
		}

		expect(logSpy).toHaveBeenCalledTimes(samples.length);
		const firstLoggedRaw = String(logSpy.mock.calls[0][0]);
		expect(firstLoggedRaw).not.toContain("203.0.113.77");
		expect(firstLoggedRaw).not.toContain("should_never_be_read");
		expect(firstLoggedRaw).not.toContain("opaque-thread");

		const firstLogged = JSON.parse(firstLoggedRaw) as Record<string, unknown>;
		expect(firstLogged).toEqual({
			type: "beacon_ai_hit",
			day: "2026-12-30",
			page: "/",
			event: "pageview",
			ref_host: "chatgpt.com",
			bot: "GPTBot",
		});

		const rows = raw.prepare("SELECT bot, count FROM hits ORDER BY bot").all();
		expect(rows).toHaveLength(samples.length);
	});

	it("sanitizes and caps page (<=120), event ([a-z0-9_-], <=40, default pageview), and ref hostname (default direct)", () => {
		const longPage = `/${"a".repeat(180)}?secret=1`;
		expect(sanitizeBeaconPage(longPage)).toHaveLength(120);
		expect(sanitizeBeaconPage("https://daca.me/support/?email=a@b.com#top")).toBe("/support/");
		expect(sanitizeBeaconPage("")).toBe("/");
		expect(sanitizeBeaconPage(null)).toBe("/");

		expect(sanitizeBeaconEvent("call_click")).toBe("call_click");
		expect(sanitizeBeaconEvent("x".repeat(60))).toBe("x".repeat(40));
		expect(sanitizeBeaconEvent("DROP TABLE hits;")).toBe("pageview");
		expect(sanitizeBeaconEvent("")).toBe("pageview");
		expect(sanitizeBeaconEvent(undefined)).toBe("pageview");

		expect(sanitizeBeaconRefHost("https://Perplexity.AI/search?q=irving+pc")).toBe(
			"perplexity.ai",
		);
		expect(sanitizeBeaconRefHost("github.com/Shinydude100")).toBe("github.com");
		expect(sanitizeBeaconRefHost("http://192.168.1.1/admin")).toBe("direct");
		expect(sanitizeBeaconRefHost("javascript:alert(1)")).toBe("direct");
		expect(sanitizeBeaconRefHost("")).toBe("direct");
		expect(sanitizeBeaconRefHost(undefined)).toBe("direct");
	});

	it("wires /api/beacon in src/index.ts without altering /mcp, /api/contact, or /api/telemetry", () => {
		const indexSrc = fs.readFileSync(path.join(process.cwd(), "src/index.ts"), "utf8");
		expect(indexSrc).toContain('import { handleBeaconRequest } from "./beacon.js";');
		expect(indexSrc).toContain(
			'if (url.pathname === "/api/beacon" || url.pathname === "/api/beacon/")',
		);
		expect(indexSrc).toContain("return handleBeaconRequest(request, env, ctx);");
		expect(indexSrc).toContain(
			'if (url.pathname === "/api/contact" || url.pathname === "/api/contact/")',
		);
		expect(indexSrc).toContain('if (url.pathname === "/mcp")');
		expect(indexSrc).toContain('if (url.pathname === "/api/telemetry")');
	});
});
