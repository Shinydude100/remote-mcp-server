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

export class MyMCP extends McpAgent {
	server = new McpServer({
		name: "daca-mcp-server",
		version: "1.1.0",
	});

	async init() {
		this.server.registerTool(
			"get_agentic_status",
			{
				description:
					"Returns the agentic readiness status, Cloudflare Pages + Workers stack, and discovery surfaces of daca.me",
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
