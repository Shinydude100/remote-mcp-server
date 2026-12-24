import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { CANONICAL_CASE_STUDIES } from "./data/canonical.js";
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
import {
	AuditAgenticReadinessInputSchema,
	type DnsResolverFn,
	type FetchFn,
	auditAgenticReadiness,
} from "./tools/phase3.js";
import {
	DACA_STATIC_RESOURCES,
	ListPendingBookingsInputSchema,
	ScopeAgenticAuditPromptArgs,
	TriagePcIssuePromptArgs,
	UpdateBookingStatusInputSchema,
	type ZeroPiiMcpLogEvent,
	buildScopeAgenticAuditPrompt,
	buildTriagePcIssuePrompt,
	buildZeroPiiLogEvent,
	extractSafeRpcSummary,
	listCaseStudyResources,
	listPendingBookingsAdmin,
	readCaseStudyResource,
	readStaticDacaResource,
	resolveW3cTraceContext,
	updateBookingStatusAdmin,
} from "./tools/phase4.js";

export const DACA_MCP_SERVER_INFO = {
	name: "daca-mcp-server",
	version: "2.0.0",
} as const;

export interface DacaMcpDependencies {
	db?: D1Database;
	calendarWebhookUrl?: string;
	cfAccessTeamDomain?: string;
	cfAccessAud?: string;
	waitUntil?: (promise: Promise<unknown>) => void;
	fetchTextSurface?: (url: string) => Promise<string>;
	fetchImpl?: FetchFn;
	dnsResolver?: DnsResolverFn;
	now?: Date;
}

export function extractClientIpFromExtra(extra?: {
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

function extractHeadersFromExtra(extra?: {
	requestInfo?: { headers?: Record<string, string | string[] | undefined> };
}): Record<string, string | string[] | undefined> | undefined {
	return extra?.requestInfo?.headers;
}

export function createDacaMcpServer(deps: DacaMcpDependencies = {}): McpServer {
	const server = new McpServer(DACA_MCP_SERVER_INFO);
	const fetchText = deps.fetchTextSurface ?? fetchCanonicalTextSurface;

	// =========================================================================
	// 1. MCP Resources (`daca://...`) With Cache Metadata
	// =========================================================================

	for (const resSpec of DACA_STATIC_RESOURCES) {
		server.registerResource(
			resSpec.name,
			resSpec.uri,
			{
				title: resSpec.title,
				description: resSpec.description,
				mimeType: resSpec.mimeType,
				_meta: {
					cacheControl: resSpec.cacheControl,
					canonicalUrl: resSpec.upstreamUrl,
				},
			},
			async () => readStaticDacaResource(resSpec.uri, fetchText),
		);
	}

	const caseStudyTemplate = new ResourceTemplate("daca://case-studies/{project_id}", {
		list: async () => listCaseStudyResources(),
		complete: {
			project_id: (value) => {
				const prefix = value.trim().toLowerCase();
				return CANONICAL_CASE_STUDIES.map((s) => s.id).filter((id) =>
					id.toLowerCase().startsWith(prefix),
				);
			},
		},
	});

	server.registerResource(
		"case_studies",
		caseStudyTemplate,
		{
			title: "Hugo Luna Engineering Case Studies (daca://case-studies/{project_id})",
			description:
				"Canonical JSON engineering deep dives for DaedalusX64, Zero-Trust (24/7 commercial display & endpoint fleet), daca.me, and Workstations.",
			mimeType: "application/json",
			_meta: {
				cacheControl: "public, max-age=3600",
			},
		},
		async (_uri, variables) => {
			const projectId =
				typeof variables.project_id === "string"
					? variables.project_id
					: String(variables.project_id ?? "");
			return readCaseStudyResource(projectId);
		},
	);

	// =========================================================================
	// 2. MCP Prompts (`triage_pc_issue` & `scope_agentic_audit`)
	// =========================================================================

	server.registerPrompt(
		"triage_pc_issue",
		{
			title: "Bilingual Irving/DFW PC & Network Triage Intake (EN/ES)",
			description:
				"Guides an AI assistant through screening business boundaries (no forensic data recovery, not affiliated with Irving ISD), quoting flat-rate labor + ZIP travel fees, and checking live D1 appointment slots.",
			argsSchema: TriagePcIssuePromptArgs,
		},
		async (args) => buildTriagePcIssuePrompt(args),
	);

	server.registerPrompt(
		"scope_agentic_audit",
		{
			title: "Agentic Web & Strict CSP Consulting Diagnostic Scope",
			description:
				"Runs audit_agentic_readiness on a prospect domain and prepares an executive $5,000–$10,000 Cloudflare Pages/Workers/D1 remediation roadmap.",
			argsSchema: ScopeAgenticAuditPromptArgs,
		},
		async (args) => buildScopeAgenticAuditPrompt(args),
	);

	// =========================================================================
	// 3. Public Discovery & Portfolio Tools (Formal outputSchema + Annotations)
	// =========================================================================

	const READ_ONLY_LOCAL_ANNOTATIONS = {
		readOnlyHint: true,
		idempotentHint: true,
		destructiveHint: false,
		openWorldHint: false,
	} as const;

	const READ_ONLY_REMOTE_ANNOTATIONS = {
		readOnlyHint: true,
		idempotentHint: true,
		destructiveHint: false,
		openWorldHint: true,
	} as const;

	server.registerTool(
		"get_agentic_status",
		{
			title: "Get daca.me Agentic Readiness Status",
			description:
				"Returns the agentic readiness status, Cloudflare Pages + Workers + D1 stack, and discovery surfaces of daca.me",
			inputSchema: {},
			outputSchema: {
				status: z.string(),
				domain: z.string(),
				hosting_stack: z.string(),
				agentic_level: z.number(),
				mcp_endpoint: z.string(),
				discovery_surfaces: z.record(z.string(), z.string()),
				local_business: z.object({
					business_name: z.string(),
					support_url: z.string(),
					not_affiliated_with: z.array(z.string()),
				}),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async () => {
			const payload = buildAgenticStatusPayload();
			return {
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"get_services",
		{
			title: "Get Consulting & Irving Computer & Tech Support Catalog",
			description:
				"Lists consulting offerings and Irving Computer & Tech Support local DFW services, flat-rate pricing, ZIP travel zones, symptoms, exclusions, and Irving ISD disambiguation",
			inputSchema: {},
			outputSchema: {
				business_name: z.string(),
				legal_disambiguation: z.string(),
				not_affiliated_with: z.array(z.string()),
				consulting_services: z.array(z.record(z.string(), z.unknown())),
				local_it_and_repair: z.record(z.string(), z.unknown()),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async () => {
			const payload = buildServicesPayload();
			return {
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"get_contact",
		{
			title: "Get Canonical Contact, GBP Hours & Social Proof",
			description:
				"Returns canonical contact information, Irving Computer & Tech Support GBP hours & holiday schedule, social proof, and professional links for Hugo Luna",
			inputSchema: {},
			outputSchema: {
				name: z.string(),
				handle: z.string(),
				role: z.string(),
				location: z.string(),
				business_name: z.string(),
				legal_disambiguation: z.string(),
				not_affiliated_with: z.array(z.string()),
				website: z.string(),
				support_url: z.string(),
				booking_url: z.string(),
				quote_estimator_url: z.string(),
				github: z.string(),
				linkedin: z.string(),
				google_maps: z.string(),
				google_review_url: z.string(),
				email: z.string(),
				phone: z.string(),
				phone_display: z.string(),
				sms: z.string(),
				languages: z.array(z.string()),
				languages_iso: z.array(z.string()),
				timezone: z.string(),
				hours: z.string(),
				regular_hours: z.array(z.record(z.string(), z.unknown())),
				holiday_schedule: z.array(z.record(z.string(), z.unknown())),
				service_boundary: z.string(),
				exclusions: z.array(z.string()),
				social_proof: z.record(z.string(), z.unknown()),
				sections: z.record(z.string(), z.string()),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async () => {
			const payload = buildContactPayload();
			return {
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"get_llms_txt",
		{
			title: "Fetch Canonical /llms.txt Briefing",
			description:
				"Fetches and returns the canonical /llms.txt discovery document from daca.me",
			inputSchema: {},
			outputSchema: {
				resource_uri: z.string(),
				source_url: z.string(),
				content_type: z.string(),
				text: z.string(),
			},
			annotations: READ_ONLY_REMOTE_ANNOTATIONS,
		},
		async () => {
			const text = await fetchText("https://daca.me/llms.txt");
			const payload = {
				resource_uri: "daca://llms.txt",
				source_url: "https://daca.me/llms.txt",
				content_type: "text/plain",
				text,
			};
			return {
				structuredContent: payload,
				content: [{ type: "text", text }],
			};
		},
	);

	server.registerTool(
		"get_portfolio",
		{
			title: "Fetch Canonical /portfolio.md Overview",
			description:
				"Fetches and returns the canonical /portfolio.md engineering overview from daca.me",
			inputSchema: {},
			outputSchema: {
				resource_uri: z.string(),
				source_url: z.string(),
				content_type: z.string(),
				text: z.string(),
			},
			annotations: READ_ONLY_REMOTE_ANNOTATIONS,
		},
		async () => {
			const text = await fetchText("https://daca.me/portfolio.md");
			const payload = {
				resource_uri: "daca://portfolio.md",
				source_url: "https://daca.me/portfolio.md",
				content_type: "text/markdown",
				text,
			};
			return {
				structuredContent: payload,
				content: [{ type: "text", text }],
			};
		},
	);

	server.registerTool(
		"get_track_record",
		{
			title: "Get Engineering Track Record",
			description:
				"Returns Hugo Luna's engineering track record across DaedalusX64 (Core Contributor), 24/7 commercial display & endpoint fleet lifecycle, daca.me on Cloudflare Pages + Workers, and custom workstations",
			inputSchema: {},
			outputSchema: {
				architect: z.string(),
				handle: z.string(),
				hosting_stack: z.string(),
				projects: z.array(z.record(z.string(), z.unknown())),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async () => {
			const payload = buildTrackRecordPayload();
			return {
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"get_availability",
		{
			title: "Get Consulting & Local Support Operating Schedule",
			description:
				"Returns consulting availability plus Irving Computer & Tech Support regular operating hours, verified GBP holiday schedule, and primary $0-travel Irving/Las Colinas/Valley Ranch ZIPs",
			inputSchema: {},
			outputSchema: {
				accepting_new_clients: z.boolean(),
				consulting: z.record(z.string(), z.unknown()),
				local_support: z.record(z.string(), z.unknown()),
				location: z.string(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async () => {
			const payload = buildAvailabilityPayload();
			return {
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"get_case_study",
		{
			title: "Get Detailed Engineering Case Study",
			description:
				"Returns a detailed engineering case study by project name (DaedalusX64, Zero-Trust, daca.me, or Workstations)",
			inputSchema: {
				project_name: z
					.string()
					.describe("Project name: DaedalusX64, Zero-Trust, daca.me, or Workstations"),
			},
			outputSchema: {
				found: z.boolean(),
				study: z.record(z.string(), z.unknown()).optional(),
				message: z.string().optional(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async ({ project_name }) => {
			const result = buildCaseStudyPayload(project_name);
			if (!result.found) {
				return {
					isError: true,
					structuredContent: result,
					content: [{ type: "text", text: result.message }],
				};
			}
			return {
				structuredContent: result,
				content: [{ type: "text", text: JSON.stringify(result.study, null, 2) }],
			};
		},
	);

	// =========================================================================
	// 4. Live D1 & Calendar Transactional Tools
	// =========================================================================

	server.registerTool(
		"check_irving_support_slots",
		{
			title: "Check Live Irving Support Appointment Slots",
			description:
				"Queries live Cloudflare D1 bookings and GBP holiday blackout_dates in America/Chicago (up to 14 days) and returns concrete slot_ids plus (972) 445-7413 call/SMS fallback",
			inputSchema: CheckSlotsInputSchema,
			outputSchema: {
				ok: z.boolean(),
				business_name: z.string().optional(),
				timezone: z.string().optional(),
				gbp_regular_hours: z.string().optional(),
				service: z.object({ id: z.string(), name: z.string() }).optional(),
				date_from: z.string().optional(),
				date_to: z.string().optional(),
				available_slot_count: z.number().optional(),
				slots: z
					.array(
						z.object({
							slot_id: z.string(),
							date: z.string(),
							time_24h: z.string(),
							display_time: z.string(),
							timezone: z.string(),
						}),
					)
					.optional(),
				days: z.array(z.record(z.string(), z.unknown())).optional(),
				direct_contact_fallback: z.record(z.string(), z.string()).optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async (args) => {
			const payload = await checkIrvingSupportSlots(deps.db, args, { now: deps.now });
			return {
				isError: !payload.ok,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"estimate_irving_repair_quote",
		{
			title: "Estimate Irving / DFW Flat-Rate Repair Quote",
			description:
				"Computes flat-rate labor, Irving/Las Colinas/Valley Ranch ($0) vs. extended DFW (+$20) travel fees, and optional same-day priority (+$30), while rejecting physical/forensic data recovery and Irving ISD requests",
			inputSchema: EstimateQuoteInputSchema,
			outputSchema: {
				eligible: z.boolean(),
				business_name: z.string().optional(),
				not_affiliated_with: z.array(z.string()).optional(),
				service: z.record(z.string(), z.unknown()).optional(),
				breakdown: z.record(z.string(), z.unknown()).optional(),
				service_boundary: z.string().optional(),
				next_steps: z.record(z.string(), z.string()).optional(),
				rejected: z.boolean().optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
				recommended_action: z.string().optional(),
				requested_service: z.record(z.string(), z.string()).optional(),
				zip_zone: z.record(z.string(), z.unknown()).optional(),
				remote_fallback_offer: z.record(z.string(), z.unknown()).optional(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async (args) => {
			const payload = estimateIrvingRepairQuote(args);
			return {
				isError: !payload.eligible,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"create_booking_request",
		{
			title: "Create Pending Appointment Hold in D1",
			description:
				"Validates slot availability, ZIP zone, and business boundaries, records a PENDING appointment hold in Cloudflare D1, dispatches the Google Calendar notification webhook, and returns an opaque booking_handle",
			inputSchema: CreateBookingInputSchema,
			outputSchema: {
				created: z.boolean(),
				booking_handle: z.string().optional(),
				status: z.string().optional(),
				business_name: z.string().optional(),
				time_window: z.record(z.string(), z.string()).optional(),
				service_summary: z.record(z.string(), z.unknown()).optional(),
				confirmation_message: z.string().optional(),
				status_lookup_tool: z.string().optional(),
				direct_contact: z.record(z.string(), z.string()).optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
				retry_after_seconds: z.number().optional(),
			},
			annotations: {
				readOnlyHint: false,
				idempotentHint: false,
				destructiveHint: false,
				openWorldHint: true,
			},
		},
		async (args, extra) => {
			const payload = await createBookingRequest(
				{
					db: deps.db,
					calendarWebhookUrl: deps.calendarWebhookUrl,
					clientIp: extractClientIpFromExtra(
						extra as {
							requestInfo?: {
								headers?: Record<string, string | string[] | undefined>;
							};
						},
					),
					waitUntil: deps.waitUntil,
					now: deps.now,
				},
				args,
			);
			return {
				isError: !payload.created,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"check_booking_status",
		{
			title: "Check Sanitized Appointment Hold Status",
			description:
				"Looks up sanitized appointment hold status, time window, and service summary by opaque booking_handle with zero customer PII exposure",
			inputSchema: CheckBookingStatusInputSchema,
			outputSchema: {
				found: z.boolean(),
				booking_handle: z.string().optional(),
				status: z.string().optional(),
				status_label: z.string().optional(),
				time_window: z.record(z.string(), z.string()).optional(),
				service_summary: z.record(z.string(), z.unknown()).optional(),
				support_contact: z.record(z.string(), z.string()).optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async (args) => {
			const payload = await checkBookingStatus(deps.db, args);
			return {
				isError: !payload.found,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	// =========================================================================
	// 5. Phase 3: SSRF-Hardened Proof-of-Work Diagnostic Tool
	// =========================================================================

	server.registerTool(
		"audit_agentic_readiness",
		{
			title: "Audit Prospect Domain Agentic & Security Readiness",
			description:
				"SSRF-hardened live diagnostic auditing any prospect domain across robots.txt, sitemap.xml, /llms.txt, /.well-known/mcp.json, /.well-known/mcp/server-card.json, /.well-known/agent-card.json, JSON-LD, Accept: text/markdown negotiation, and security headers (CSP, HSTS, COOP, X-Content-Type-Options)",
			inputSchema: AuditAgenticReadinessInputSchema,
			outputSchema: {
				ok: z.boolean(),
				audited_origin: z.string().optional(),
				audited_at: z.string().optional(),
				score: z.number().optional(),
				max_score: z.number().optional(),
				passed_checks: z
					.array(
						z.object({
							check: z.string(),
							detail: z.string(),
							points_awarded: z.number(),
						}),
					)
					.optional(),
				missing_surfaces: z
					.array(
						z.object({
							surface: z.string(),
							impact: z.string(),
							remediation: z.string(),
						}),
					)
					.optional(),
				security_findings: z
					.array(
						z.object({
							header: z.string(),
							status: z.string(),
							severity: z.string(),
							finding: z.string(),
							recommendation: z.string(),
						}),
					)
					.optional(),
				recommended_consulting_tier: z
					.object({
						tier_name: z.string(),
						estimated_investment: z.string(),
						rationale: z.string(),
						engagement_url: z.string(),
						contact_email: z.string(),
					})
					.optional(),
				auditor: z.record(z.string(), z.string()).optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
				retry_after_seconds: z.number().optional(),
			},
			annotations: READ_ONLY_REMOTE_ANNOTATIONS,
		},
		async (args, extra) => {
			const payload = await auditAgenticReadiness(args, {
				db: deps.db,
				clientIp: extractClientIpFromExtra(
					extra as {
						requestInfo?: {
							headers?: Record<string, string | string[] | undefined>;
						};
					},
				),
				fetchImpl: deps.fetchImpl,
				dnsResolver: deps.dnsResolver,
				now: deps.now,
			});
			return {
				isError: !payload.ok,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	// =========================================================================
	// 6. Optional Private Admin Tier (Cloudflare Zero Trust RS256 JWT Gated)
	// =========================================================================

	server.registerTool(
		"list_pending_bookings",
		{
			title: "List Pending / Scheduled D1 Bookings (Zero Trust Admin)",
			description:
				"Private CRM tool gated behind Cloudflare Zero Trust RS256 JWT validation (`Cf-Access-Jwt-Assertion` or `Authorization: Bearer`). Public anonymous calls are rejected.",
			inputSchema: ListPendingBookingsInputSchema,
			outputSchema: {
				ok: z.boolean(),
				status_filter: z.string().optional(),
				count: z.number().optional(),
				bookings: z.array(z.record(z.string(), z.unknown())).optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
			},
			annotations: READ_ONLY_LOCAL_ANNOTATIONS,
		},
		async (args, extra) => {
			const payload = await listPendingBookingsAdmin(
				{
					db: deps.db,
					headers: extractHeadersFromExtra(
						extra as {
							requestInfo?: {
								headers?: Record<string, string | string[] | undefined>;
							};
						},
					),
					teamDomain: deps.cfAccessTeamDomain,
					expectedAud: deps.cfAccessAud,
					fetchImpl: deps.fetchImpl,
					now: deps.now,
				},
				args,
			);
			return {
				isError: !payload.ok,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	server.registerTool(
		"update_booking_status",
		{
			title: "Update D1 Booking Status (Zero Trust Admin)",
			description:
				"Private CRM tool gated behind Cloudflare Zero Trust RS256 JWT validation (`Cf-Access-Jwt-Assertion` or `Authorization: Bearer`). Updates ticket status/payment in daca-crm.",
			inputSchema: UpdateBookingStatusInputSchema,
			outputSchema: {
				ok: z.boolean(),
				ticket_number: z.string().optional(),
				updated_status: z.string().optional(),
				google_review_url: z.string().optional(),
				error_code: z.string().optional(),
				message: z.string().optional(),
			},
			annotations: {
				readOnlyHint: false,
				idempotentHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async (args, extra) => {
			const payload = await updateBookingStatusAdmin(
				{
					db: deps.db,
					headers: extractHeadersFromExtra(
						extra as {
							requestInfo?: {
								headers?: Record<string, string | string[] | undefined>;
							};
						},
					),
					teamDomain: deps.cfAccessTeamDomain,
					expectedAud: deps.cfAccessAud,
					fetchImpl: deps.fetchImpl,
					now: deps.now,
				},
				args,
			);
			return {
				isError: !payload.ok,
				structuredContent: payload,
				content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
			};
		},
	);

	return server;
}

const STATELESS_MCP_CORS_HEADERS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "POST, OPTIONS",
	"Access-Control-Allow-Headers":
		"Content-Type, Accept, Authorization, Cf-Access-Jwt-Assertion, traceparent, mcp-session-id, MCP-Protocol-Version",
	"Access-Control-Expose-Headers": "traceparent, mcp-session-id",
	"Access-Control-Max-Age": "86400",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
};

/**
 * Pure Web-Standard Stateless Streamable HTTP MCP handler with W3C `traceparent`
 * propagation and zero-PII structured telemetry logging. Runs identically in
 * Cloudflare Workers (`workerd`) and Node.js 22+ (`Vitest`).
 */
export async function handleStatelessMcpHttp(
	request: Request,
	deps: DacaMcpDependencies = {},
	options?: {
		colo?: string;
		onLog?: (event: ZeroPiiMcpLogEvent) => void;
	},
): Promise<Response> {
	const startMs = performance.now();
	const trace = resolveW3cTraceContext(request.headers.get("traceparent"));

	if (request.method === "OPTIONS") {
		return new Response(null, {
			status: 204,
			headers: {
				...STATELESS_MCP_CORS_HEADERS,
				traceparent: trace.traceparent,
			},
		});
	}

	if (request.method !== "POST") {
		const finalResponse = new Response(
			JSON.stringify({
				jsonrpc: "2.0",
				error: {
					code: -32000,
					message:
						"Method Not Allowed: Stateless MCP endpoint accepts POST and OPTIONS only.",
				},
				id: null,
			}),
			{
				status: 405,
				headers: {
					...STATELESS_MCP_CORS_HEADERS,
					"Content-Type": "application/json; charset=utf-8",
					Allow: "POST, OPTIONS",
					traceparent: trace.traceparent,
				},
			},
		);

		const logEvent = buildZeroPiiLogEvent({
			trace,
			httpMethod: request.method,
			rpcSummary: { rpcMethod: "method_not_allowed", primitiveTarget: null },
			statusCode: 405,
			durationMs: performance.now() - startMs,
			colo: options?.colo,
			now: deps.now,
		});

		if (options?.onLog) {
			options.onLog(logEvent);
		} else {
			console.log(JSON.stringify(logEvent));
		}

		return finalResponse;
	}

	let rawBodyForSummary: string | null = null;
	let normalizedRequest = request;

	if (request.method === "POST") {
		try {
			rawBodyForSummary = await request.clone().text();
		} catch {
			rawBodyForSummary = null;
		}

		// Gracefully normalize missing/partial Accept headers (e.g. curl one-liners from daca.me/#command-deck)
		const accept = request.headers.get("accept") ?? "";
		if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
			const patchedHeaders = new Headers(request.headers);
			patchedHeaders.set("Accept", "application/json, text/event-stream");
			normalizedRequest = new Request(request, { headers: patchedHeaders });
		}
	}

	const rpcSummary = extractSafeRpcSummary(rawBodyForSummary);
	const server = createDacaMcpServer(deps);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true,
	});

	await server.connect(transport);

	let response: Response;
	try {
		response = await transport.handleRequest(normalizedRequest);
	} catch {
		response = new Response(
			JSON.stringify({
				jsonrpc: "2.0",
				error: { code: -32603, message: "Internal MCP transport error" },
				id: null,
			}),
			{
				status: 500,
				headers: { "Content-Type": "application/json" },
			},
		);
	}

	const outHeaders = new Headers(response.headers);
	for (const [k, v] of Object.entries(STATELESS_MCP_CORS_HEADERS)) {
		outHeaders.set(k, v);
	}
	outHeaders.set("traceparent", trace.traceparent);

	const finalResponse = new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers: outHeaders,
	});

	const logEvent = buildZeroPiiLogEvent({
		trace,
		httpMethod: request.method,
		rpcSummary,
		statusCode: finalResponse.status,
		durationMs: performance.now() - startMs,
		colo: options?.colo,
		now: deps.now,
	});

	if (options?.onLog) {
		options.onLog(logEvent);
	} else {
		console.log(JSON.stringify(logEvent));
	}

	return finalResponse;
}
