import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { z } from "zod";

export class MyMCP extends McpAgent {
	server = new McpServer({
		name: "daca-mcp-server",
		version: "1.0.0",
	});

	async init() {
		// Agentic readiness status
		this.server.registerTool(
			"get_agentic_status",
			{
				description: "Returns the agentic readiness status of daca.me",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							status: "active",
							domain: "daca.me",
							agentic_level: 5,
							mcp_endpoint: "/mcp",
							llms_txt: "/llms.txt",
							schema_jsonld: "/schema.jsonld",
						}),
					},
				],
			}),
		);

		// Service offerings
		this.server.registerTool(
			"get_services",
			{
				description: "Lists the service offerings available from Hugo Luna at daca.me",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							services: [
								{
									name: "Agentic Web Transformations",
									price_range: "$5,000–$10,000",
									description: "Full-stack transformation of websites into agent-native architectures with MCP integration",
								},
								{
									name: "Cloudflare Worker MCP Deployments",
									price_range: "Custom",
									description: "Deploy and configure Model Context Protocol servers on Cloudflare's edge network",
								},
								{
									name: "GEO Entity Disambiguation",
									price_range: "Custom",
									description: "Generative Engine Optimization for entity disambiguation and AI search visibility",
								},
								{
									name: "PageSpeed CRP Optimizations",
									price_range: "Custom",
									description: "Critical Rendering Path optimization for maximum web performance scores",
								},
							],
						}),
					},
				],
			}),
		);

		// Contact info & business links
		this.server.registerTool(
			"get_contact",
			{
				description: "Returns contact information, business listings, and professional links for Hugo Luna",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							name: "Hugo Luna",
							role: "Systems Engineer & AI Infrastructure Architect",
							location: "Irving / Dallas, TX",
							business_name: "Hugo's DFW Tech Support & PC Builds",
							website: "https://daca.me",
							github: "https://github.com/Shinydude100",
							linkedin: "https://www.linkedin.com/in/hugoaluna",
							google_maps: "https://maps.app.goo.gl/3ust8xsHGGhjncHv5",
							email: "hugo.luna.sec@gmail.com",
							sections: {
								core_expertise: "#services",
								bespoke_compute: "#pc-builds",
								sys_automation: "#tools",
								track_record: "#about",
								contact_init: "#contact",
							},
						}),
					},
				],
			}),
		);

		// Fetch llms.txt content
		this.server.registerTool(
			"get_llms_txt",
			{
				description: "Fetches and returns the llms.txt content from daca.me for LLM context ingestion",
				inputSchema: {},
			},
			async () => {
				const response = await fetch("https://daca.me/llms.txt");
				const text = await response.text();
				return {
					content: [{ type: "text", text }],
				};
			},
		);

		// Fetch portfolio.md content
		this.server.registerTool(
			"get_portfolio",
			{
				description: "Fetches and returns the portfolio markdown content from daca.me",
				inputSchema: {},
			},
			async () => {
				const response = await fetch("https://daca.me/portfolio.md");
				const text = await response.text();
				return {
					content: [{ type: "text", text }],
				};
			},
		);

		// Track record and project history
		this.server.registerTool(
			"get_track_record",
			{
				description: "Returns Hugo Luna's track record including DaedalusX64, zero-trust deployments, and infrastructure projects",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							projects: [
								{
									name: "DaedalusX64",
									role: "Founder & Lead Developer",
									description: "Started at age 16, grew to millions of downloads — a Nintendo 64 emulator on PlayStation Portable demonstrating deep systems programming, MIPS-to-x86 dynamic recompilation, and low-level hardware emulation",
									impact: "Millions of downloads, active community, recognized in emulation community",
									technologies: ["C++", "x86 Assembly", "MIPS", "Dynamic Recompilation", "Win32 API"],
								},
								{
									name: "Zero-Trust Network Deployment",
									role: "Systems Infrastructure Lead",
									description: "Designed and deployed zero-trust network architecture with 170+ enterprise network nodes across the DFW Metroplex",
									impact: "Reduced attack surface, eliminated lateral movement, enforced endpoint verification",
									technologies: ["Zero Trust", "Network Segmentation", "Endpoint Security", "Identity-Based Access"],
								},
								{
									name: "daca.me Agent-Native Platform",
									role: "AI Systems Architect",
									description: "Built a live MCP server on Cloudflare Workers with 7 machine-readable discovery surfaces, achieving 10/10 AI agent readiness — a real, functional agent-native infrastructure using free-tier tooling",
									impact: "10/10 Gemini Spark audit, 9.5/10 ChatGPT audit, live MCP server with 6 tools",
									technologies: ["Cloudflare Workers", "MCP", "TypeScript", "GitHub Pages", "Schema.org", "JSON-LD"],
								},
								{
									name: "High-Throughput Workstation Builds",
									role: "Systems Engineer",
									description: "Spec'd and configured bare-metal workstations for compute-intensive workloads including media processing, compilation, and virtualization",
									impact: "Optimized thermal, power, and performance profiles for sustained workloads",
									technologies: ["Hardware Engineering", "Thermal Design", "BIOS Tuning", "Virtualization"],
								},
							],
						}),
					},
				],
			}),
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
