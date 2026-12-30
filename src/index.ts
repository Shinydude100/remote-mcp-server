import { McpAgent } from "agents/mcp";
import { handleBeaconRequest } from "./beacon.js";
import { handleContactRequest } from "./contact.js";
import { createDacaMcpServer, handleStatelessMcpHttp } from "./mcp-server.js";
import { handleWellKnownSearch } from "./search.js";

/**
 * Dormant Durable Object export retained so Cloudflare Workers' existing `v1`
 * SQLite class migration deploys cleanly with zero migration breakage, while
 * `/mcp` executes 100% statelessly at the edge via `handleStatelessMcpHttp`.
 */
export class MyMCP extends McpAgent<Env> {
	server = createDacaMcpServer();
	async init() {}
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// Lightweight agent search over core daca.me routes (no external index/quota)
		if (url.pathname === "/.well-known/search") {
			return handleWellKnownSearch(request, url);
		}

		// Privacy-first zero-PII daily edge hit aggregation backed by daca-crm D1
		if (url.pathname === "/api/beacon" || url.pathname === "/api/beacon/") {
			return handleBeaconRequest(request, env, ctx);
		}

		// B2B consulting & hiring contact intake backed by shared daca-crm D1 binding
		if (url.pathname === "/api/contact" || url.pathname === "/api/contact/") {
			return handleContactRequest(request, env);
		}

		if (url.pathname === "/mcp") {
			const cf = request.cf as Record<string, unknown> | undefined;
			return handleStatelessMcpHttp(
				request,
				{
					db: env?.DB,
					calendarWebhookUrl: env?.CALENDAR_WEBHOOK_URL,
					cfAccessTeamDomain: env?.CF_ACCESS_TEAM_DOMAIN,
					cfAccessAud: env?.CF_ACCESS_AUD,
					waitUntil: (promise) => ctx.waitUntil(promise),
				},
				{
					colo: typeof cf?.colo === "string" ? cf.colo : "unknown",
				},
			);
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
				transport: "stateless-streamable-http",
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
