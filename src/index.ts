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

		// Contact info
		this.server.registerTool(
			"get_contact",
			{
				description: "Returns contact information and links for Hugo Luna",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							name: "Hugo Luna",
							role: "AI Systems Architect & Software Engineer",
							location: "Irving/Dallas, TX",
							github: "https://github.com/Shinydude100",
							website: "https://daca.me",
							sections: {
								core_expertise: "#CORE_EXPERTISE",
								bespoke_compute: "#BESPOKE_COMPUTE",
								sys_automation: "#SYS_AUTOMATION",
								track_record: "#TRACK_RECORD",
								contact_init: "#CONTACT_INIT",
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
	}
}

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		const url = new URL(request.url);

		if (url.pathname === "/mcp") {
			return MyMCP.serve("/mcp").fetch(request, env, ctx);
		}

		return new Response("Not found", { status: 404 });
	},
};
