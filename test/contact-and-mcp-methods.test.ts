import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { handleContactRequest, resetContactRateLimitStore } from "../src/contact.js";
import { handleStatelessMcpHttp } from "../src/mcp-server.js";
import type { ZeroPiiMcpLogEvent } from "../src/tools/phase4.js";

function createMockContactDb(options?: { failRun?: boolean }) {
	const inserted: Array<unknown[]> = [];
	const db = {
		prepare(sql: string) {
			return {
				sql,
				bind(...values: unknown[]) {
					return {
						async run() {
							if (options?.failRun) {
								throw new Error("D1 unavailable");
							}
							inserted.push(values);
							return { success: true };
						},
					};
				},
			};
		},
	} as unknown as D1Database;
	return { db, inserted };
}

function makeContactRequest(
	body: unknown,
	headers: Record<string, string> = {},
	method = "POST",
	path = "/api/contact",
) {
	const init: RequestInit = {
		method,
		headers: {
			"Content-Type": "application/json",
			"CF-Connecting-IP": "198.51.100.42",
			"User-Agent": "Vitest-Suite/1.0",
			...headers,
		},
	};
	if (method === "POST") {
		init.body = typeof body === "string" ? body : JSON.stringify(body);
	}
	return new Request(`https://daca.me${path}`, init);
}

describe("stateless /mcp HTTP method enforcement", () => {
	it("returns 405 with Allow: POST, OPTIONS and zero-PII log on GET /mcp (plain and SSE)", async () => {
		for (const headers of [{} as Record<string, string>, { Accept: "text/event-stream" }]) {
			const logs: ZeroPiiMcpLogEvent[] = [];
			const res = await handleStatelessMcpHttp(
				new Request("https://daca.me/mcp", { method: "GET", headers }),
				{},
				{ colo: "DFW", onLog: (ev) => logs.push(ev) },
			);

			expect(res.status).toBe(405);
			expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
			expect(res.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
			expect(res.headers.get("traceparent")).toMatch(
				/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/,
			);

			const body = (await res.json()) as {
				jsonrpc: string;
				error: { code: number; message: string };
			};
			expect(body.jsonrpc).toBe("2.0");
			expect(body.error.code).toBe(-32000);
			expect(logs).toHaveLength(1);
			expect(logs[0]).toMatchObject({
				event: "mcp_http_request",
				http_method: "GET",
				rpc_method: "method_not_allowed",
				status_code: 405,
				colo: "DFW",
			});
		}
	});

	it("returns 405 with Allow: POST, OPTIONS on DELETE /mcp", async () => {
		const res = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", { method: "DELETE" }),
		);
		expect(res.status).toBe(405);
		expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
	});

	it("returns 204 with Access-Control-Allow-Methods: POST, OPTIONS on OPTIONS /mcp", async () => {
		const res = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", { method: "OPTIONS" }),
		);
		expect(res.status).toBe(204);
		expect(res.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
	});
});

describe("/api/contact D1 intake handler & Worker routing", () => {
	beforeEach(() => {
		resetContactRateLimitStore();
	});

	it("handles OPTIONS preflight with 204 and strict security headers", async () => {
		const res = await handleContactRequest(makeContactRequest(null, {}, "OPTIONS"));
		expect(res.status).toBe(204);
		expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
		expect(res.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
		expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
		expect(res.headers.get("X-Frame-Options")).toBe("DENY");
		expect(res.headers.get("Cache-Control")).toBe("no-store");
	});

	it("rejects GET with 405", async () => {
		const res = await handleContactRequest(makeContactRequest(null, {}, "GET"));
		expect(res.status).toBe(405);
		expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
		const json = (await res.json()) as { success: boolean };
		expect(json.success).toBe(false);
	});

	it("rejects malformed JSON and non-object payloads with 400", async () => {
		const badJson = await handleContactRequest(makeContactRequest("{not-json"));
		expect(badJson.status).toBe(400);

		const arr = await handleContactRequest(makeContactRequest(["hello"]));
		expect(arr.status).toBe(400);
	});

	it("validates required fields and returns offending field names", async () => {
		const res = await handleContactRequest(
			makeContactRequest({
				name: "A",
				email: "bad-email",
				inquiry_type: "invalid_type",
				message: "short",
			}),
		);
		expect(res.status).toBe(400);
		const json = (await res.json()) as { success: boolean; fields: string[] };
		expect(json.success).toBe(false);
		expect(json.fields).toEqual(["name", "email", "inquiry_type", "message"]);
	});

	it("returns silent 200 decoy ticket on honeypot hit without touching D1", async () => {
		const { db, inserted } = createMockContactDb();
		const res = await handleContactRequest(
			makeContactRequest({ website: "https://spam.example" }),
			{ DB: db },
		);
		expect(res.status).toBe(200);
		const json = (await res.json()) as { success: boolean; ticket: string; status: string };
		expect(json.success).toBe(true);
		expect(json.status).toBe("received");
		expect(json.ticket).toMatch(/^INQ-[0-9A-F]{8}$/);
		expect(inserted).toHaveLength(0);
	});

	it("inserts valid inquiry into contact_inquiries and returns 201", async () => {
		const { db, inserted } = createMockContactDb();
		const res = await handleContactRequest(
			makeContactRequest({
				name: "Jordan Rivera",
				email: "Jordan@Example.com",
				organization: "North Texas Clinic",
				inquiry_type: "enterprise_network",
				message: "Need a segmented Wi-Fi 6E and VLAN refresh across two floors.",
			}),
			{ DB: db },
		);
		expect(res.status).toBe(201);
		const json = (await res.json()) as { success: boolean; ticket: string; status: string };
		expect(json.success).toBe(true);
		expect(json.status).toBe("received");
		expect(json.ticket).toMatch(/^INQ-[0-9A-F]{8}$/);
		expect(inserted).toHaveLength(1);
		expect(inserted[0][0]).toBe(json.ticket);
		expect(inserted[0][1]).toBe("Jordan Rivera");
		expect(inserted[0][2]).toBe("jordan@example.com");
		expect(inserted[0][3]).toBe("North Texas Clinic");
		expect(inserted[0][4]).toBe("enterprise_network");
		expect(inserted[0][6]).toMatch(/^[0-9a-f]{16}$/);
		expect(inserted[0][8]).toBe("new");
	});

	it("returns 503 when D1 binding is missing or throws", async () => {
		const payload = {
			name: "Jordan Rivera",
			email: "jordan@example.com",
			inquiry_type: "cloudflare_mcp",
			message: "Looking to review our Cloudflare Worker MCP architecture.",
		};
		const missingRes = await handleContactRequest(makeContactRequest(payload), {});
		expect(missingRes.status).toBe(503);

		const { db } = createMockContactDb({ failRun: true });
		const failRes = await handleContactRequest(makeContactRequest(payload), { DB: db });
		expect(failRes.status).toBe(503);
	});

	it("enforces per-IP rate limit of 5 requests per minute with 429", async () => {
		const { db } = createMockContactDb();
		for (let i = 0; i < 5; i++) {
			const res = await handleContactRequest(makeContactRequest({ website: "bot" }), {
				DB: db,
			});
			expect(res.status).toBe(200);
		}
		const blocked = await handleContactRequest(makeContactRequest({ website: "bot" }), {
			DB: db,
		});
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get("Retry-After")).toBe("60");
	});

	it("wires /api/contact and /api/contact/ to handleContactRequest in src/index.ts", async () => {
		const indexSrc = readFileSync(resolve(process.cwd(), "src/index.ts"), "utf8");
		expect(indexSrc).toContain('import { handleContactRequest } from "./contact.js";');
		expect(indexSrc).toContain(
			'if (url.pathname === "/api/contact" || url.pathname === "/api/contact/")',
		);
		expect(indexSrc).toContain("return handleContactRequest(request, env);");

		const { db } = createMockContactDb();
		const r1 = await handleContactRequest(makeContactRequest(null, {}, "GET", "/api/contact"), {
			DB: db,
		});
		expect(r1.status).toBe(405);

		const r2 = await handleContactRequest(
			makeContactRequest(null, {}, "OPTIONS", "/api/contact/"),
			{ DB: db },
		);
		expect(r2.status).toBe(204);
	});
});
