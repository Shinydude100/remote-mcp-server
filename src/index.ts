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
							{
								name: "Irving IT Support, Laptop & Computer Repair & Custom Workstations",
								price_range: "$49–$149",
								description:
									"Flat-rate labor on-site & remote IT support in Irving & Las Colinas, laptop repair (cracked screens, batteries, overheating/thermal service, BSOD crash recovery), computer diagnostics, NVMe/SATA SSD & RAM upgrades, Windows 11 migrations, printer/NAS fixes, Wi-Fi 6/6E mesh setup, and custom workstations",
								url: "https://daca.me/support/",
								booking_url: "https://daca.me/support/#book",
								quote_estimator_url: "https://daca.me/support/#quote-estimator",
								pricing_tiers: {
									remote_it_consultation: "$49",
									laptop_and_computer_repair: "$69–$99",
									ssd_and_ram_upgrades: "$99+ (parts at cost)",
									home_and_small_business_it_and_wifi_mesh: "$129",
									custom_workstations: "$149",
								},
								service_zones: {
									irving_and_las_colinas: "$0 travel fee",
									extended_dfw:
										"+$20 travel (Coppell, Valley Ranch, Dallas & extended DFW)",
									same_day_priority: "+$30 optional priority dispatch",
								},
								languages: ["English", "Spanish"],
								service_boundary:
									"Hardware diagnostics, component upgrades, healthy-drive OS cloning/backups & OS repair only; no physical or forensic data recovery on mechanically failed drives.",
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
							support_url: "https://daca.me/support/",
							booking_url: "https://daca.me/support/#book",
							quote_estimator_url: "https://daca.me/support/#quote-estimator",
							github: "https://github.com/Shinydude100",
							linkedin: "https://www.linkedin.com/in/hugoaluna",
							google_maps: "https://maps.app.goo.gl/3ust8xsHGGhjncHv5",
							email: "hugo.luna.sec@gmail.com",
							phone: "+1-972-445-7413",
							languages: ["English", "Spanish"],
							hours: "Mon–Fri 9:00 AM – 8:00 PM | Sat 9:00 AM – 7:00 PM | Sun 10:00 AM – 6:00 PM",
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

		// Availability status
		this.server.registerTool(
			"get_availability",
			{
				description: "Returns Hugo Luna's current availability for new projects and response times",
				inputSchema: {},
			},
			async () => ({
				content: [
					{
						type: "text",
						text: JSON.stringify({
							accepting_new_clients: true,
							average_response_time: "24-48 hours",
							current_capacity: "Part-time / Evenings",
							preferred_contact: "hugo.luna.sec@gmail.com",
							location: "Dallas-Fort Worth, TX",
							note: "Available for remote Cloudflare Worker / MCP consulting and local DFW IT support",
						}),
					},
				],
			}),
		);

		// Parameterized case study lookup
		this.server.registerTool(
			"get_case_study",
			{
				description: "Returns detailed case study for a specific project by name. Valid options: DaedalusX64, Zero-Trust, daca.me, Workstations",
				inputSchema: {
					project_name: z.string().describe("Project name: DaedalusX64, Zero-Trust, daca.me, or Workstations"),
				},
			},
			async ({ project_name }) => {
				const studies: Record<string, object> = {
					"DaedalusX64": {
						name: "DaedalusX64",
						role: "Co-lead & Reverse Engineer",
						period: "2007-2012",
						description: "Open-source Nintendo 64 emulator for the Sony PSP. Took over development after original author (StrmnNrmn) departed, formed a team of 4 contributors, and reverse-engineered N64 color combiner equations into PSP Graphical Unit (GU) hardware instructions.",
						key_technical_work: [
							"Reverse-engineered N64 RSP color combiner equations and translated to PSP GU blend modes",
							"Wrote HLE microcode patches for game-specific rendering (Zelda OOT, Super Smash Bros)",
							"Authored build documentation and MinPSPw toolchain guides for community contributors",
						],
						impact: "Millions of downloads, forked to Nintendo 3DS and PS Vita",
						technologies: ["C++", "PSP GU", "HLE Microcode", "MinPSPw", "Visual C++ 2008"],
						url: "https://github.com/Shinydude100/DaedalusX64",
					},
					"Zero-Trust": {
						name: "Zero-Trust Network Deployment",
						role: "Systems & Infrastructure Specialist",
						description: "Designed and managed endpoint hardening and device lifecycle for 170+ physical display nodes across a large-scale facility.",
						key_technical_work: [
							"Migrated legacy Windows Surface tablets and PC sticks to Ubuntu Linux 24.04 kiosk environments",
							"Configured Android Samsung tablets in locked-down kiosk mode with automated media loops",
							"Implemented endpoint security updates and assisted with network troubleshooting",
						],
						impact: "Improved security posture and operational stability across 170+ devices",
						technologies: ["Ubuntu Linux 24.04", "Android Kiosk Mode", "VLC", "Endpoint Hardening"],
					},
					"daca.me": {
						name: "daca.me Agent-Native Platform",
						role: "AI Systems Architect",
						period: "2026",
						description: "Built a live Model Context Protocol (MCP) server on Cloudflare Workers with 8 custom tools for AI agent consumption. Implemented 7 machine-readable discovery surfaces scoring 10/10 on independent AI readiness audits.",
						key_technical_work: [
							"Deployed live MCP server using Streamable HTTP transport on Cloudflare Workers",
							"Implemented 7 discovery surfaces: robots.txt, sitemap.xml, llms.txt, MCP server card, agent card, MCP manifest, JSON-LD schema",
							"Built real-time edge telemetry endpoint returning visitor connection data from Cloudflare request headers",
							"Configured Transform Rules for Content-Type overrides and Markdown negotiation",
						],
						impact: "10/10 Gemini Spark audit, 9.5/10 ChatGPT audit, fully functional agent-native infrastructure on $0/month",
						technologies: ["Cloudflare Workers", "MCP", "TypeScript", "GitHub Pages", "JSON-LD", "Schema.org"],
						url: "https://daca.me",
					},
					"Workstations": {
						name: "High-Throughput Workstation Builds",
						role: "Systems Engineer",
						description: "Spec'd and configured bare-metal workstations for compute-intensive workloads including media processing, compilation, and virtualization.",
						key_technical_work: [
							"Optimized thermal, power, and performance profiles for sustained workloads",
							"Configured BIOS tuning and hardware selection for media encoding pipelines",
							"Deployed virtualization environments for development and testing",
						],
						impact: "Optimized thermal, power, and performance profiles for sustained workloads",
						technologies: ["Hardware Engineering", "Thermal Design", "BIOS Tuning", "Virtualization", "DaVinci Resolve"],
					},
				};

				const key = Object.keys(studies).find(
					(k) => k.toLowerCase() === project_name.toLowerCase()
				);

				if (!key) {
					return {
						content: [
							{
								type: "text",
								text: `Project not found. Valid options: ${Object.keys(studies).join(", ")}`,
							},
						],
					};
				}

				return {
					content: [
						{
							type: "text",
							text: JSON.stringify(studies[key], null, 2),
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
