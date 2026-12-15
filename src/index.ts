import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { z } from "zod";
import {
	buildAgenticStatusPayload,
	buildAvailabilityPayload,
	buildCaseStudyPayload,
	buildContactPayload,
	buildServicesPayload,
	buildTrackRecordPayload,
	fetchCanonicalTextSurface,
} from "./tools/phase1.js";
import {
	CheckBookingStatusInputSchema,
	CheckSlotsInputSchema,
	CreateBookingInputSchema,
	EstimateQuoteInputSchema,
	checkBookingStatus,
	checkIrvingSupportSlots,
	createBookingRequest,
	estimateIrvingRepairQuote,
} from "./tools/phase2.js";
import { AuditAgenticReadinessInputSchema, auditAgenticReadiness } from "./tools/phase3.js";

function extractClientIp(extra?: {
	requestInfo?: { headers?: Record<string, string | string[] | undefined> };
}): string {
	const headers = extra?.requestInfo?.headers;
	if (!headers) return "anonymous";
	const cfIp = headers["cf-connecting-ip"];
	if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
	const xff = headers["x-forwarded-for"];
	if (typeof xff === "string" && xff.trim()) {
		return xff.split(",")[0].trim();
	}
	return "anonymous";
}

export class MyMCP extends McpAgent<Env> {
	server = new McpServer({
		name: "daca-mcp-server",
		version: "1.2.0",
	});

	async init() {
		this.server.registerTool(
			"get_agentic_status",
			{
				description:
					"Returns the agentic readiness status, Cloudflare Pages + Workers + D1 stack, and discovery surfaces of daca.me",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify(buildAgenticStatusPayload(), null, 2),
					},
				],
			}),
		);

		this.server.registerTool(
			"get_services",
			{
				description:
					"Lists consulting offerings and Irving Computer & Tech Support local DFW services, flat-rate pricing, ZIP travel zones, symptoms, exclusions, and Irving ISD disambiguation",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify(buildServicesPayload(), null, 2),
					},
				],
			}),
		);

		this.server.registerTool(
			"get_contact",
			{
				description:
					"Returns canonical contact information, Irving Computer & Tech Support GBP hours & holiday schedule, social proof, and professional links for Hugo Luna",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify(buildContactPayload(), null, 2),
					},
				],
			}),
		);

		this.server.registerTool(
			"get_llms_txt",
			{
				description:
					"Fetches and returns the canonical /llms.txt discovery document from daca.me",
				inputSchema: {},
			},
			async () => {
				const text = await fetchCanonicalTextSurface("https://daca.me/llms.txt");
				return {
					content: [{ type: "text", text }],
				};
			},
		);

		this.server.registerTool(
			"get_portfolio",
			{
				description:
					"Fetches and returns the canonical /portfolio.md engineering overview from daca.me",
				inputSchema: {},
			},
			async () => {
				const text = await fetchCanonicalTextSurface("https://daca.me/portfolio.md");
				return {
					content: [{ type: "text", text }],
				};
			},
		);

		this.server.registerTool(
			"get_track_record",
			{
				description:
					"Returns Hugo Luna's engineering track record across DaedalusX64 (Core Contributor), 170-endpoint 24/7 display/kiosk fleet lifecycle, daca.me on Cloudflare Pages + Workers, and custom workstations",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify(buildTrackRecordPayload(), null, 2),
					},
				],
			}),
		);

		this.server.registerTool(
			"get_availability",
			{
				description:
					"Returns consulting availability plus Irving Computer & Tech Support regular operating hours, verified GBP holiday schedule, and primary $0-travel Irving/Las Colinas/Valley Ranch ZIPs",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify(buildAvailabilityPayload(), null, 2),
					},
				],
			}),
		);

		this.server.registerTool(
			"get_case_study",
			{
				description:
					"Returns a detailed engineering case study by project name (DaedalusX64, Zero-Trust, daca.me, or Workstations)",
				inputSchema: {
					project_name: z
						.string()
						.describe(
							"Project name: DaedalusX64, Zero-Trust, daca.me, or Workstations",
						),
				},
			},
			async ({ project_name }) => {
				const result = buildCaseStudyPayload(project_name);
				if (!result.found) {
					return {
						content: [{ type: "text", text: result.message }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: JSON.stringify(result.study, null, 2),
						},
					],
				};
			},
		);

		// =========================================================================
		// Phase 2: Live D1 & Calendar Transactional MCP Tools (Irving Computer & Tech Support)
		// =========================================================================

		this.server.registerTool(
			"check_irving_support_slots",
			{
				description:
					"Queries live Cloudflare D1 bookings and GBP holiday blackout_dates in America/Chicago (up to 14 days) and returns concrete slot_ids plus (972) 445-7413 call/SMS fallback",
				inputSchema: CheckSlotsInputSchema,
			},
			async (args) => {
				const payload = await checkIrvingSupportSlots(this.env?.DB, args);
				return {
					isError: !payload.ok,
					content: [
						{
							type: "text",
							text: JSON.stringify(payload, null, 2),
						},
					],
				};
			},
		);

		this.server.registerTool(
			"estimate_irving_repair_quote",
			{
				description:
					"Computes flat-rate labor, Irving/Las Colinas/Valley Ranch ($0) vs. extended DFW (+$20) travel fees, and optional same-day priority (+$30), while rejecting physical/forensic data recovery and Irving ISD requests",
				inputSchema: EstimateQuoteInputSchema,
			},
			async (args) => {
				const payload = estimateIrvingRepairQuote(args);
				return {
					isError: !payload.eligible,
					content: [
						{
							type: "text",
							text: JSON.stringify(payload, null, 2),
						},
					],
				};
			},
		);

		this.server.registerTool(
			"create_booking_request",
			{
				description:
					"Validates slot availability, ZIP zone, and business boundaries, records a PENDING appointment hold in Cloudflare D1, dispatches the Google Calendar notification webhook, and returns an opaque booking_handle",
				inputSchema: CreateBookingInputSchema,
			},
			async (args, extra) => {
				const payload = await createBookingRequest(
					{
						db: this.env?.DB,
						calendarWebhookUrl: this.env?.CALENDAR_WEBHOOK_URL,
						clientIp: extractClientIp(
							extra as {
								requestInfo?: {
									headers?: Record<string, string | string[] | undefined>;
								};
							},
						),
						waitUntil: (promise) => this.ctx.waitUntil(promise),
					},
					args,
				);
				return {
					isError: !payload.created,
					content: [
						{
							type: "text",
							text: JSON.stringify(payload, null, 2),
						},
					],
				};
			},
		);

		this.server.registerTool(
			"check_booking_status",
			{
				description:
					"Looks up sanitized appointment hold status, time window, and service summary by opaque booking_handle with zero customer PII exposure",
				inputSchema: CheckBookingStatusInputSchema,
			},
			async (args) => {
				const payload = await checkBookingStatus(this.env?.DB, args);
				return {
					isError: !payload.found,
					content: [
						{
							type: "text",
							text: JSON.stringify(payload, null, 2),
						},
					],
				};
			},
		);

		// =========================================================================
		// Phase 3: SSRF-Hardened Proof-of-Work Diagnostic Tool
		// =========================================================================

		this.server.registerTool(
			"audit_agentic_readiness",
			{
				description:
					"SSRF-hardened live diagnostic auditing any prospect domain across robots.txt, sitemap.xml, /llms.txt, /.well-known/mcp.json, /.well-known/mcp/server-card.json, /.well-known/agent-card.json, JSON-LD, Accept: text/markdown negotiation, and security headers (CSP, HSTS, COOP, X-Content-Type-Options)",
				inputSchema: AuditAgenticReadinessInputSchema,
			},
			async (args, extra) => {
				const payload = await auditAgenticReadiness(args, {
					db: this.env?.DB,
					clientIp: extractClientIp(
						extra as {
							requestInfo?: {
								headers?: Record<string, string | string[] | undefined>;
							};
						},
					),
				});
				return {
					isError: !payload.ok,
					content: [
						{
							type: "text",
							text: JSON.stringify(payload, null, 2),
						},
					],
				};
			},
		);
	}
}

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		const url = new URL(request.url);

		if (url.pathname === "/mcp") {
			return MyMCP.serve("/mcp").fetch(request, env, ctx);
		}

		// Real edge telemetry endpoint
		if (url.pathname === "/api/telemetry") {
			const cf = request.cf as Record<string, unknown> | undefined;
			const headers = request.headers;

			const telemetry = {
				timestamp: new Date().toISOString(),
				ray: headers.get("cf-ray") || "unknown",
				colo: cf?.colo || "unknown",
				country: cf?.country || "unknown",
				city: cf?.city || "unknown",
				region: cf?.region || "unknown",
				latitude: cf?.latitude || "unknown",
				longitude: cf?.longitude || "unknown",
				timezone: cf?.timezone || "unknown",
				tlsVersion: headers.get("tls-version") || "unknown",
				tlsCipher: headers.get("tls-cipher") || "unknown",
				httpProtocol: headers.get("server-protocol") || "unknown",
				asn: cf?.asn || "unknown",
				asOrganization: cf?.asOrganization || "unknown",
				browser: cf?.browser || "unknown",
				os: cf?.os || "unknown",
				platform: cf?.platform || "unknown",
				mobile: cf?.mobile || false,
				edge: "cloudflare",
				worker: "remote-mcp-server",
				status: "operational",
			};

			return new Response(JSON.stringify(telemetry, null, 2), {
				status: 200,
				headers: {
					"Content-Type": "application/json",
					"Access-Control-Allow-Origin": "*",
					"Access-Control-Allow-Methods": "GET, OPTIONS",
					"Access-Control-Allow-Headers": "Content-Type, Accept",
					"Cache-Control": "no-store",
				},
			});
		}

		return new Response("Not found", { status: 404 });
	},
};
