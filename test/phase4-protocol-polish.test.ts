import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleStatelessMcpHttp } from "../src/mcp-server.js";
import type { ZeroPiiMcpLogEvent } from "../src/tools/phase4.js";

function createTestD1(): D1Database {
	const raw = new DatabaseSync(":memory:");
	raw.exec(
		fs.readFileSync(path.join(process.cwd(), "migrations/0001_phase2_mcp_support.sql"), "utf8"),
	);

	function makeStmt(sql: string, bound: unknown[] = []) {
		return {
			bind(...vals: unknown[]) {
				return makeStmt(sql, vals);
			},
			async all<T = Record<string, unknown>>() {
				return {
					results: raw.prepare(sql).all(...(bound as never[])) as T[],
					success: true,
					meta: {},
				};
			},
			async first<T = Record<string, unknown>>(col?: string) {
				const row = raw.prepare(sql).get(...(bound as never[])) as
					| Record<string, unknown>
					| undefined;
				if (!row) return null;
				return col ? ((row[col] as T) ?? null) : (row as T);
			},
			async run() {
				const info = raw.prepare(sql).run(...(bound as never[]));
				return {
					results: [],
					success: true,
					meta: { changes: info.changes, last_row_id: info.lastInsertRowid },
				};
			},
			async raw() {
				return [];
			},
		};
	}

	return {
		prepare: (sql: string) => makeStmt(sql),
		async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
			const out = [];
			for (const s of stmts) out.push(await s.run());
			return out;
		},
		async exec(sql: string) {
			raw.exec(sql);
			return { count: 1, duration: 0 };
		},
		async dump() {
			return new ArrayBuffer(0);
		},
		withSession() {
			return this;
		},
	} as unknown as D1Database;
}

function toBase64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function jsonToBase64Url(obj: unknown): string {
	return toBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

async function signRs256Jwt(
	privateKey: CryptoKey,
	kid: string,
	claims: Record<string, unknown>,
): Promise<string> {
	const headerB64 = jsonToBase64Url({ alg: "RS256", typ: "JWT", kid });
	const payloadB64 = jsonToBase64Url(claims);
	const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
	const sigBuf = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, signingInput);
	return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

describe("Phase 4 Protocol Polish — Stateless Streamable HTTP, Resources, Prompts, outputSchema, traceparent & Zero Trust JWT", () => {
	it("serves stateless Streamable HTTP initialize, tools/list (with outputSchema & annotations), resources/list, resources/read, and prompts/get", async () => {
		const logs: ZeroPiiMcpLogEvent[] = [];
		const deps = {
			db: createTestD1(),
			fetchTextSurface: async (url: string) => {
				if (url.endsWith("/win_maintenance_routine.ps1")) {
					return "#Requires -RunAsAdministrator\nWrite-Output 'STAGE 01'";
				}
				return `# Mock surface for ${url}`;
			},
			now: new Date("2026-12-21T16:00:00Z"),
		};

		const rpc = async (body: unknown, headers: Record<string, string> = {}) => {
			const res = await handleStatelessMcpHttp(
				new Request("https://daca.me/mcp", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						...headers,
					},
					body: JSON.stringify(body),
				}),
				deps,
				{ colo: "DFW", onLog: (ev) => logs.push(ev) },
			);
			expect(res.status).toBe(200);
			expect(res.headers.get("traceparent")).toMatch(
				/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/,
			);
			// Stateless: no mcp-session-id header required or emitted
			expect(res.headers.get("mcp-session-id")).toBeNull();
			return (await res.json()) as Record<string, unknown>;
		};

		// 1. Initialize
		const initJson = (await rpc({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-03-26",
				capabilities: {},
				clientInfo: { name: "vitest-phase4", version: "1.0.0" },
			},
		})) as {
			result: { serverInfo: { version: string }; capabilities: Record<string, unknown> };
		};
		expect(initJson.result.serverInfo.version).toBe("2.0.0");
		expect(initJson.result.capabilities).toHaveProperty("tools");
		expect(initJson.result.capabilities).toHaveProperty("resources");
		expect(initJson.result.capabilities).toHaveProperty("prompts");

		// 2. Stateless tools/list without any session header — verify outputSchema & annotations on every tool
		const toolsList = (await rpc({
			jsonrpc: "2.0",
			id: 2,
			method: "tools/list",
			params: {},
		})) as {
			result: {
				tools: Array<{
					name: string;
					outputSchema?: Record<string, unknown>;
					annotations?: Record<string, boolean>;
				}>;
			};
		};
		expect(toolsList.result.tools).toHaveLength(15);
		for (const tool of toolsList.result.tools) {
			expect(tool.outputSchema, `${tool.name} missing outputSchema`).toBeDefined();
			expect(tool.annotations, `${tool.name} missing annotations`).toEqual(
				expect.objectContaining({
					readOnlyHint: expect.any(Boolean),
					idempotentHint: expect.any(Boolean),
					destructiveHint: expect.any(Boolean),
					openWorldHint: expect.any(Boolean),
				}),
			);
		}

		// 3. MCP Resources (`daca://...`) list & read with cache metadata
		const resList = (await rpc({
			jsonrpc: "2.0",
			id: 3,
			method: "resources/list",
			params: {},
		})) as { result: { resources: Array<{ uri: string; _meta?: Record<string, unknown> }> } };
		const uris = resList.result.resources.map((r) => r.uri);
		expect(uris).toEqual(
			expect.arrayContaining([
				"daca://llms.txt",
				"daca://portfolio.md",
				"daca://scripts/win_maintenance_routine.ps1",
				"daca://case-studies/DaedalusX64",
				"daca://case-studies/Zero-Trust",
				"daca://case-studies/daca.me",
				"daca://case-studies/Workstations",
			]),
		);

		const ps1Read = (await rpc({
			jsonrpc: "2.0",
			id: 4,
			method: "resources/read",
			params: { uri: "daca://scripts/win_maintenance_routine.ps1" },
		})) as {
			result: {
				contents: Array<{
					uri: string;
					mimeType: string;
					text: string;
					_meta: Record<string, string>;
				}>;
			};
		};
		expect(ps1Read.result.contents[0].mimeType).toBe("text/x-powershell");
		expect(ps1Read.result.contents[0].text).toContain("#Requires -RunAsAdministrator");
		expect(ps1Read.result.contents[0]._meta.cacheControl).toContain("max-age=3600");

		const caseRead = (await rpc({
			jsonrpc: "2.0",
			id: 5,
			method: "resources/read",
			params: { uri: "daca://case-studies/DaedalusX64" },
		})) as { result: { contents: Array<{ text: string }> } };
		expect(JSON.parse(caseRead.result.contents[0].text).role).toBe(
			"Core Contributor (Shinydude100)",
		);

		// 4. MCP Prompts (`triage_pc_issue` in EN/ES & `scope_agentic_audit`)
		const promptsList = (await rpc({
			jsonrpc: "2.0",
			id: 6,
			method: "prompts/list",
			params: {},
		})) as { result: { prompts: Array<{ name: string }> } };
		expect(promptsList.result.prompts.map((p) => p.name)).toEqual(
			expect.arrayContaining(["triage_pc_issue", "scope_agentic_audit"]),
		);

		const esPrompt = (await rpc({
			jsonrpc: "2.0",
			id: 7,
			method: "prompts/get",
			params: {
				name: "triage_pc_issue",
				arguments: {
					symptoms: "Pantalla rota en laptop HP",
					zip_code: "75063",
					preferred_language: "es",
				},
			},
		})) as { result: { messages: Array<{ content: { text: string } }> } };
		expect(esPrompt.result.messages[0].content.text).toContain(
			"Irving Computer & Tech Support",
		);
		expect(esPrompt.result.messages[0].content.text).toContain(
			"NO estamos afiliados a Irving ISD",
		);

		const auditPrompt = (await rpc({
			jsonrpc: "2.0",
			id: 8,
			method: "prompts/get",
			params: {
				name: "scope_agentic_audit",
				arguments: {
					prospect_domain: "example.com",
					business_goal: "Deploy Cloudflare Worker MCP server",
				},
			},
		})) as { result: { messages: Array<{ content: { text: string } }> } };
		expect(auditPrompt.result.messages[0].content.text).toContain("audit_agentic_readiness");
		expect(auditPrompt.result.messages[0].content.text).toContain("$5,000–$10,000");
	});

	it("propagates W3C traceparent, validates structuredContent, and emits strictly zero-PII logs on booking requests", async () => {
		const logs: ZeroPiiMcpLogEvent[] = [];
		const db = createTestD1();
		const incomingTrace = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

		const res = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json, text/event-stream",
					traceparent: incomingTrace,
					"cf-connecting-ip": "198.51.100.88",
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 10,
					method: "tools/call",
					params: {
						name: "create_booking_request",
						arguments: {
							slot_id: "IRV-2026-12-22T18:30",
							service_type: "laptop_repair",
							customer_name: "Lucia Vargas",
							customer_phone_or_email: "972-555-0155",
							zip_code: "75063",
							issue_summary:
								"Laptop overheating and shutting down during video calls",
							preferred_language: "es",
							priority_dispatch: false,
						},
					},
				}),
			}),
			{
				db,
				now: new Date("2026-12-21T16:00:00Z"),
			},
			{ colo: "DFW", onLog: (ev) => logs.push(ev) },
		);

		expect(res.status).toBe(200);
		const echoedTrace = res.headers.get("traceparent") ?? "";
		expect(echoedTrace.startsWith("00-4bf92f3577b34da6a3ce929d0e0e4736-")).toBe(true);
		expect(echoedTrace).not.toBe(incomingTrace); // New child span ID generated

		const body = (await res.json()) as {
			result: {
				isError?: boolean;
				structuredContent: { created: boolean; booking_handle: string };
			};
		};
		expect(body.result.isError).toBeFalsy();
		expect(body.result.structuredContent.created).toBe(true);
		expect(body.result.structuredContent.booking_handle).toMatch(/^bh_[a-f0-9]{32}$/);

		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatchObject({
			event: "mcp_http_request",
			trace_id: "4bf92f3577b34da6a3ce929d0e0e4736",
			parent_span_id: "00f067aa0ba902b7",
			rpc_method: "tools/call",
			primitive_target: "create_booking_request",
			status_code: 200,
			colo: "DFW",
		});

		// Zero PII in logs (no customer name, phone, IP, ZIP, issue summary, or booking handle)
		const serializedLog = JSON.stringify(logs[0]);
		expect(serializedLog).not.toContain("Lucia");
		expect(serializedLog).not.toContain("972-555-0155");
		expect(serializedLog).not.toContain("198.51.100.88");
		expect(serializedLog).not.toContain("75063");
		expect(serializedLog).not.toContain("bh_");
	});

	it("gates list_pending_bookings and update_booking_status behind cryptographic Cloudflare Zero Trust RS256 JWT validation", async () => {
		const db = createTestD1();
		const fixedNow = new Date("2026-12-21T16:00:00Z");
		const nowSec = Math.floor(fixedNow.getTime() / 1000);

		// Generate real 2048-bit RSA keypair via Web Crypto
		const keyPair = await crypto.subtle.generateKey(
			{
				name: "RSASSA-PKCS1-v1_5",
				modulusLength: 2048,
				publicExponent: new Uint8Array([1, 0, 1]),
				hash: "SHA-256",
			},
			true,
			["sign", "verify"],
		);
		const publicJwk = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKey;
		const kid = "cf-access-key-2026";
		const teamDomain = "daca-ops.cloudflareaccess.com";
		const expectedAud = "aud-daca-mcp-admin-991122";

		const mockJwksFetch = async (input: string | URL | Request) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === `https://${teamDomain}/cdn-cgi/access/certs`) {
				return new Response(
					JSON.stringify({ keys: [{ ...publicJwk, kid, alg: "RS256", use: "sig" }] }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response("Not Found", { status: 404 });
		};

		// Seed one PENDING booking via public create_booking_request
		await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "tools/call",
					params: {
						name: "create_booking_request",
						arguments: {
							slot_id: "IRV-2026-12-22T19:15",
							service_type: "ssd_ram_upgrade",
							customer_name: "Admin Test Client",
							customer_phone_or_email: "972-555-0166",
							zip_code: "75060",
							issue_summary: "Upgrade workstation to 64GB DDR5 RAM",
							preferred_language: "en",
							priority_dispatch: false,
						},
					},
				}),
			}),
			{ db, now: fixedNow },
			{ onLog: () => {} },
		);

		// 1. Anonymous request to list_pending_bookings -> REJECTED
		const anonRes = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 2,
					method: "tools/call",
					params: { name: "list_pending_bookings", arguments: {} },
				}),
			}),
			{
				db,
				cfAccessTeamDomain: teamDomain,
				cfAccessAud: expectedAud,
				fetchImpl: mockJwksFetch,
				now: fixedNow,
			},
			{ onLog: () => {} },
		);
		const anonBody = (await anonRes.json()) as {
			result: { isError: boolean; structuredContent: { ok: boolean; error_code: string } };
		};
		expect(anonBody.result.isError).toBe(true);
		expect(anonBody.result.structuredContent.error_code).toBe("MISSING_ZERO_TRUST_TOKEN");

		// 2. Wrong-audience JWT -> REJECTED
		const wrongAudJwt = await signRs256Jwt(keyPair.privateKey, kid, {
			iss: `https://${teamDomain}`,
			aud: ["wrong-audience"],
			sub: "hugo@daca.me",
			exp: nowSec + 3600,
			nbf: nowSec - 10,
		});
		const wrongAudRes = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Cf-Access-Jwt-Assertion": wrongAudJwt,
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 3,
					method: "tools/call",
					params: { name: "list_pending_bookings", arguments: {} },
				}),
			}),
			{
				db,
				cfAccessTeamDomain: teamDomain,
				cfAccessAud: expectedAud,
				fetchImpl: mockJwksFetch,
				now: fixedNow,
			},
			{ onLog: () => {} },
		);
		const wrongAudBody = (await wrongAudRes.json()) as {
			result: { isError: boolean; structuredContent: { error_code: string } };
		};
		expect(wrongAudBody.result.isError).toBe(true);
		expect(wrongAudBody.result.structuredContent.error_code).toBe("INVALID_ZERO_TRUST_JWT");

		// 3. Valid Cloudflare Zero Trust RS256 JWT -> list_pending_bookings & update_booking_status SUCCEED
		const validJwt = await signRs256Jwt(keyPair.privateKey, kid, {
			iss: `https://${teamDomain}`,
			aud: [expectedAud],
			email: "hugo.luna.sec@gmail.com",
			exp: nowSec + 3600,
			nbf: nowSec - 10,
		});

		const listRes = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Cf-Access-Jwt-Assertion": validJwt,
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 4,
					method: "tools/call",
					params: {
						name: "list_pending_bookings",
						arguments: { status_filter: "PENDING" },
					},
				}),
			}),
			{
				db,
				cfAccessTeamDomain: teamDomain,
				cfAccessAud: expectedAud,
				fetchImpl: mockJwksFetch,
				now: fixedNow,
			},
			{ onLog: () => {} },
		);
		const listBody = (await listRes.json()) as {
			result: {
				isError?: boolean;
				structuredContent: {
					ok: boolean;
					count: number;
					bookings: Array<{ ticket_number: string }>;
				};
			};
		};
		expect(listBody.result.isError).toBeFalsy();
		expect(listBody.result.structuredContent.ok).toBe(true);
		expect(listBody.result.structuredContent.count).toBe(1);
		const ticketNumber = listBody.result.structuredContent.bookings[0].ticket_number;

		const updateRes = await handleStatelessMcpHttp(
			new Request("https://daca.me/mcp", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${validJwt}`,
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 5,
					method: "tools/call",
					params: {
						name: "update_booking_status",
						arguments: {
							ticket_number: ticketNumber,
							status: "COMPLETED",
							paid_amount: 99,
						},
					},
				}),
			}),
			{
				db,
				cfAccessTeamDomain: teamDomain,
				cfAccessAud: expectedAud,
				fetchImpl: mockJwksFetch,
				now: fixedNow,
			},
			{ onLog: () => {} },
		);
		const updateBody = (await updateRes.json()) as {
			result: {
				isError?: boolean;
				structuredContent: {
					ok: boolean;
					updated_status: string;
					google_review_url?: string;
				};
			};
		};
		expect(updateBody.result.isError).toBeFalsy();
		expect(updateBody.result.structuredContent.updated_status).toBe("COMPLETED");
		expect(updateBody.result.structuredContent.google_review_url).toContain(
			"ChIJ1ceeQYJlWyARoo9PS0Bn71w",
		);
	});
});
