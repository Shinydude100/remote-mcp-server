/**
 * Single Source of Truth for daca.me & Irving Computer & Tech Support (Live GBP Parity)
 * Zero live GBP API OAuth polling — $0/month Cloudflare Pages + Workers + D1 stack.
 */

export interface OperatingHoursWindow {
	days: readonly string[];
	opens: string;
	closes: string;
	display: string;
}

export interface HolidayScheduleOverride {
	date: string;
	closed: boolean;
	opens: string | null;
	closes: string | null;
	label: string;
}

export interface LocalServiceOffering {
	id: string;
	name: string;
	category: "repair" | "upgrade" | "network_it" | "remote" | "workstation";
	price_display: string;
	base_labor_usd: number;
	max_labor_usd: number | null;
	parts_policy: string;
	on_site_eligible: boolean;
	remote_eligible: boolean;
	description: string;
	matched_symptoms: readonly string[];
	search_keywords: readonly string[];
}

export interface ConsultingServiceOffering {
	id: string;
	name: string;
	price_range: string;
	description: string;
}

export interface CaseStudyRecord {
	id: "DaedalusX64" | "Zero-Trust" | "daca.me" | "Workstations";
	aliases: readonly string[];
	name: string;
	role: string;
	period: string;
	description: string;
	key_technical_work: readonly string[];
	impact: string;
	technologies: readonly string[];
	url?: string;
}

export const CANONICAL_IDENTITY = {
	architect: "Hugo Luna",
	handle: "Shinydude100",
	role: "Systems & Security Architect",
	location: "Irving / Dallas-Fort Worth, TX",
	domain: "daca.me",
	website: "https://daca.me",
	email: "hugo.luna.sec@gmail.com",
	github: "https://github.com/Shinydude100",
	linkedin: "https://www.linkedin.com/in/hugoaluna",
	resume_url: "https://daca.me/Hugo%20Luna%20Resume%202027.pdf",
	hosting_stack: "Cloudflare Pages (GitHub integration) + Cloudflare Workers + Cloudflare D1",
} as const;

export const CANONICAL_GBP = {
	business_name: "Irving Computer & Tech Support",
	legal_disambiguation:
		"Independent local IT support and computer repair provider in Irving, TX — not affiliated with Irving ISD (Irving Independent School District) or school-district student device helpdesks.",
	not_affiliated_with: [
		"Irving ISD",
		"Irving Independent School District",
		"School-district Chromebook or student device helpdesks",
	] as const,
	canonical_url: "https://daca.me/support/",
	booking_url: "https://daca.me/support/#book",
	quote_estimator_url: "https://daca.me/support/#quote-estimator",
	phone_display: "(972) 445-7413",
	phone_e164: "+1-972-445-7413",
	tel_uri: "tel:+19724457413",
	sms_uri: "sms:+19724457413",
	google_maps_url: "https://maps.app.goo.gl/od8rUAnA3K1s3oxe7",
	google_place_id: "ChIJ1ceeQYJlWyARoo9PS0Bn71w",
	google_review_url:
		"https://search.google.com/local/writereview?placeid=ChIJ1ceeQYJlWyARoo9PS0Bn71w",
	languages_iso: ["en", "es"] as const,
	languages_display: ["English", "Spanish"] as const,
	timezone: "America/Chicago",
	address: {
		locality: "Irving",
		region: "TX",
		postal_code: "75060",
		country: "US",
		geo: {
			latitude: 32.814,
			longitude: -96.9489,
		},
	},
	regular_hours_summary:
		"Mon–Fri 9:00 AM – 8:00 PM | Sat 10:00 AM – 6:00 PM | Sun 10:00 AM – 6:00 PM (America/Chicago)",
	regular_hours: [
		{
			days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
			opens: "09:00",
			closes: "20:00",
			display: "Mon–Fri 9:00 AM – 8:00 PM",
		},
		{
			days: ["Saturday"],
			opens: "10:00",
			closes: "18:00",
			display: "Sat 10:00 AM – 6:00 PM",
		},
		{
			days: ["Sunday"],
			opens: "10:00",
			closes: "18:00",
			display: "Sun 10:00 AM – 6:00 PM",
		},
	] as const satisfies readonly OperatingHoursWindow[],
	holiday_schedule: [
		{
			date: "2026-12-24",
			closed: true,
			opens: null,
			closes: null,
			label: "Christmas Eve (Closed)",
		},
		{
			date: "2026-12-25",
			closed: true,
			opens: null,
			closes: null,
			label: "Christmas Day (Closed)",
		},
		{
			date: "2026-12-31",
			closed: true,
			opens: null,
			closes: null,
			label: "New Year's Eve (Closed)",
		},
		{
			date: "2027-01-01",
			closed: true,
			opens: null,
			closes: null,
			label: "New Year's Day (Closed)",
		},
		{
			date: "2027-01-18",
			closed: false,
			opens: "09:00",
			closes: "20:00",
			label: "Martin Luther King Jr. Day (Open 9:00 AM – 8:00 PM)",
		},
	] as const satisfies readonly HolidayScheduleOverride[],
	service_boundary:
		"Hardware diagnostics, component upgrades, healthy-drive OS cloning/backups & OS repair only; no physical or forensic data recovery on mechanically failed drives.",
	exclusions: [
		"No physical, cleanroom, or forensic data recovery on mechanically failed, clicking, water-damaged, or dead storage drives (healthy-drive OS cloning and backups only).",
		"Not affiliated with Irving ISD or school-district student Chromebook/iPad helpdesks.",
	] as const,
} as const;

export const CANONICAL_SOCIAL_PROOF = {
	source: "Google Business Profile (verified cached snapshot — no live OAuth API polling)",
	average_rating: 5.0,
	review_count: 3,
	experience_years: "10+ years systems & infrastructure engineering experience",
	curated_themes: [
		"Fast same-day turnaround",
		"Transparent root-cause explanations in plain English and Spanish",
		"Fair upfront flat-rate pricing before work starts",
		"10+ years hands-on systems and hardware engineering experience",
	] as const,
	google_maps_url: CANONICAL_GBP.google_maps_url,
	write_review_url: CANONICAL_GBP.google_review_url,
} as const;

export const CANONICAL_TRAVEL_ZONES = {
	primary_free_zips: ["75038", "75039", "75060", "75061", "75062", "75063"] as const,
	primary_zone_label: "Irving, Las Colinas & Valley Ranch ($0 travel fee)",
	primary_travel_fee_usd: 0,
	extended_dfw_zips: [
		// Coppell, Grapevine, Euless, Bedford, Colleyville, Southlake
		"75019",
		"76051",
		"76039",
		"76040",
		"76021",
		"76022",
		"76034",
		"76092",
		// Grand Prairie
		"75050",
		"75051",
		"75052",
		"75054",
		// Addison, Carrollton, Farmers Branch, Lewisville, Flower Mound
		"75001",
		"75006",
		"75007",
		"75010",
		"75022",
		"75028",
		"75056",
		"75057",
		"75067",
		// Dallas, Highland Park & University Park
		"75201",
		"75202",
		"75204",
		"75205",
		"75206",
		"75207",
		"75208",
		"75209",
		"75211",
		"75212",
		"75214",
		"75218",
		"75219",
		"75220",
		"75225",
		"75226",
		"75228",
		"75229",
		"75230",
		"75231",
		"75234",
		"75235",
		"75238",
		"75240",
		"75243",
		"75244",
		"75247",
		"75248",
		"75251",
		"75252",
		"75254",
		"75287",
		// Richardson, Plano & Frisco
		"75023",
		"75024",
		"75025",
		"75033",
		"75034",
		"75035",
		"75074",
		"75075",
		"75080",
		"75081",
		"75082",
		"75093",
		// Arlington
		"76001",
		"76002",
		"76006",
		"76010",
		"76011",
		"76012",
		"76013",
		"76014",
		"76015",
		"76016",
		"76017",
		"76018",
		// Fort Worth & Mid-Cities
		"76102",
		"76104",
		"76107",
		"76109",
		"76110",
		"76112",
		"76116",
		"76117",
		"76118",
		"76120",
		"76132",
		"76133",
		"76137",
		"76155",
		"76177",
		"76180",
		"76182",
	] as const,
	extended_dfw_prefixes: ["750", "751", "752", "753", "760", "761", "762"] as const,
	extended_zone_label:
		"Coppell, Dallas, Highland Park, Arlington, Fort Worth & Extended DFW (+$20 travel fee)",
	extended_travel_fee_usd: 20,
	same_day_priority_fee_usd: 30,
	remote_fallback_fee_usd: 49,
} as const;

export const CANONICAL_CONSULTING_SERVICES: readonly ConsultingServiceOffering[] = [
	{
		id: "agentic_web_transformation",
		name: "Agentic Web & Security Engineering Transformations",
		price_range: "$5,000–$10,000",
		description:
			"End-to-end transformation of business sites into agent-ready Cloudflare Pages & Worker MCP architectures with D1 persistence, strict CSP hardening (zero inline scripts/styles), and 95–100 Core Web Vitals.",
	},
	{
		id: "cloudflare_worker_mcp",
		name: "Cloudflare Worker MCP Deployments",
		price_range: "Custom",
		description:
			"Design and deploy stateless Streamable HTTP Model Context Protocol servers on Cloudflare's edge with D1 transactional tools and SSRF/rate-limit defenses.",
	},
	{
		id: "geo_entity_disambiguation",
		name: "GEO Entity Disambiguation & Technical SEO",
		price_range: "Custom",
		description:
			"Canonical llms.txt, /.well-known/mcp.json, and Schema.org JSON-LD entity graphs aligning web properties 1:1 with verified Google Business Profile and AI search surfaces.",
	},
	{
		id: "pagespeed_csp_hardening",
		name: "PageSpeed CRP & Strict CSP Hardening",
		price_range: "Custom",
		description:
			"Critical Rendering Path optimization, self-hosted variable WOFF2 typography, and zero-innerHTML DOM XSS remediation.",
	},
] as const;

export const CANONICAL_LOCAL_SERVICES: readonly LocalServiceOffering[] = [
	{
		id: "computer_repair",
		name: "Computer Repair & Diagnostics",
		category: "repair",
		price_display: "$69–$99",
		base_labor_usd: 69,
		max_labor_usd: 99,
		parts_policy: "Hardware parts quoted at exact cost before purchase",
		on_site_eligible: true,
		remote_eligible: true,
		description:
			"Root-cause hardware and OS diagnostics, Blue Screen (BSOD) crash recovery, DISM/SFC system image repair, boot-loop fixes, and startup optimization.",
		matched_symptoms: [
			"Blue Screen of Death (BSOD) or sudden reboot loops",
			"PC turns on to a black screen or fails Windows boot",
			"Freezing, high CPU/disk usage, or corrupted Windows update",
		],
		search_keywords: [
			"computer repair near me",
			"irving computer",
			"computer repair irving tx",
			"pc diagnostics las colinas",
		],
	},
	{
		id: "laptop_repair",
		name: "Laptop Repair (Screens, Batteries, Thermal & BSOD)",
		category: "repair",
		price_display: "$69–$99",
		base_labor_usd: 79,
		max_labor_usd: 99,
		parts_policy: "Replacement screens/batteries quoted at exact cost before purchase",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"Cracked laptop LCD/OLED screen replacements, swollen or degraded battery swaps, overheating fan & thermal paste service, charging port checks, and BSOD diagnostics.",
		matched_symptoms: [
			"Cracked, flickering, or dim laptop display",
			"Laptop battery not holding charge or trackpad bulging from swollen battery",
			"Loud fan noise, thermal throttling, or hot palmrest shutdowns",
		],
		search_keywords: [
			"laptop repair near me",
			"laptop screen replacement irving tx",
			"laptop battery replacement las colinas",
			"laptop overheating repair",
		],
	},
	{
		id: "desktop_repair",
		name: "Desktop PC Repair & Power/Thermal Triage",
		category: "repair",
		price_display: "$69–$99",
		base_labor_usd: 79,
		max_labor_usd: 99,
		parts_policy: "Replacement PSUs, coolers, or boards quoted at exact cost",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"Desktop tower no-POST troubleshooting, ATX power supply testing, GPU/RAM reseating, CMOS/BIOS recovery, and thermal airflow remediation.",
		matched_symptoms: [
			"Desktop tower will not power on or clicks off immediately",
			"No HDMI/DisplayPort signal on monitor or motherboard debug LEDs lit",
			"Workstation crashing under rendering or gaming load",
		],
		search_keywords: [
			"desktop computer repair near me",
			"pc repair irving tx",
			"custom pc troubleshooting dfw",
		],
	},
	{
		id: "virus_malware_removal",
		name: "Virus, Malware & Browser Hijack Removal",
		category: "repair",
		price_display: "$69–$99",
		base_labor_usd: 79,
		max_labor_usd: 99,
		parts_policy: "Flat-rate software remediation",
		on_site_eligible: true,
		remote_eligible: true,
		description:
			"Deep malware/adware/tech-support-scam cleanup, rogue browser extension & scheduled-task removal, Windows Defender/firewall hardening, and credential safety review.",
		matched_symptoms: [
			"Fake browser pop-up warnings or remote-access scam tools installed",
			"Unwanted browser redirects, slow startup, or disabled antivirus",
			"Suspicious background processes or account security alerts",
		],
		search_keywords: [
			"virus removal near me",
			"malware removal irving tx",
			"tech support scam cleanup",
		],
	},
	{
		id: "network_wifi_mesh",
		name: "Computer Network & Wi-Fi 6/6E Mesh Setup & Repair",
		category: "network_it",
		price_display: "$129",
		base_labor_usd: 129,
		max_labor_usd: 129,
		parts_policy: "Routers, mesh nodes, and switches quoted at exact cost if needed",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"Home and small-business router/modem troubleshooting, dead-zone elimination with Wi-Fi 6/6E mesh systems, WPA3 & guest/IoT VLAN isolation, and Ethernet switch setup.",
		matched_symptoms: [
			"Wi-Fi dead zones in home office or conference rooms",
			"Frequent Zoom/Teams dropouts or router disconnecting under load",
			"Need separate secure Wi-Fi for office PCs vs. guest/IoT devices",
		],
		search_keywords: [
			"computer network repair near me",
			"wifi mesh setup irving tx",
			"small business network support las colinas",
			"tech support",
		],
	},
	{
		id: "printer_troubleshooting",
		name: "Printer & NAS Troubleshooting & Setup",
		category: "network_it",
		price_display: "$69–$99",
		base_labor_usd: 69,
		max_labor_usd: 99,
		parts_policy: "Flat-rate configuration & driver repair",
		on_site_eligible: true,
		remote_eligible: true,
		description:
			"Wireless and Ethernet office printer offline fixes, print-spooler & driver cleanup, static IP binding so printers stop disappearing, and SMB/NAS shared folder setup.",
		matched_symptoms: [
			"Printer stuck showing 'Offline' on Windows or macOS",
			"Print queue jammed or scanner not reaching network folder",
			"New Wi-Fi router broke office printer connectivity",
		],
		search_keywords: [
			"printer repair setup irving tx",
			"wireless printer offline fix",
			"tech support near me",
		],
	},
	{
		id: "ssd_ram_upgrade",
		name: "NVMe / SATA SSD & RAM Speed Upgrades",
		category: "upgrade",
		price_display: "$99+ (parts at cost)",
		base_labor_usd: 99,
		max_labor_usd: null,
		parts_policy: "NVMe/SATA SSDs and DDR4/DDR5 RAM modules quoted at exact cost",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"Replace sluggish mechanical hard drives or full SSDs with high-speed NVMe/SATA SSDs (including healthy-drive OS cloning), dual-channel DDR4/DDR5 RAM upgrades, and BIOS XMP/EXPO tuning.",
		matched_symptoms: [
			"Computer takes 2+ minutes to boot or lags opening everyday apps",
			"C: drive running out of storage space",
			"Out-of-memory slowdowns with multiple browser tabs or creative apps",
		],
		search_keywords: [
			"ssd upgrade irving tx",
			"ram upgrade laptop near me",
			"speed up slow computer irving",
		],
	},
	{
		id: "windows_11_migration",
		name: "Windows 11 Migrations & Clean OS Installs",
		category: "upgrade",
		price_display: "$99–$129",
		base_labor_usd: 99,
		max_labor_usd: 129,
		parts_policy: "OS license transfer or Linux migration included",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"End-of-life Windows 10 to Windows 11 upgrades (TPM 2.0 / Secure Boot enablement), bloatware-free Windows 11 or Ubuntu Linux LTS installs for older hardware, and user file transfer from healthy drives.",
		matched_symptoms: [
			"Windows 10 end-of-support warning on home or office PCs",
			"TPM 2.0 or Secure Boot BIOS settings blocking Windows 11 upgrade",
			"Older laptop needing lightweight Ubuntu Linux LTS to stay secure",
		],
		search_keywords: [
			"windows 11 upgrade service irving tx",
			"clean windows install near me",
			"linux install support dfw",
		],
	},
	{
		id: "healthy_drive_cloning_backup",
		name: "Healthy-Drive OS Cloning & Verified Backups",
		category: "upgrade",
		price_display: "$99",
		base_labor_usd: 99,
		max_labor_usd: 99,
		parts_policy: "Target SSD or external backup drive quoted at exact cost",
		on_site_eligible: true,
		remote_eligible: false,
		description:
			"Bit-verified OS/partition cloning from healthy working drives onto larger SSDs and automated 3-2-1 local/external backup configuration. Strictly excludes physical or forensic recovery on mechanically failed drives.",
		matched_symptoms: [
			"Migrating an intact working PC onto a larger NVMe SSD without reinstalling apps",
			"Setting up automated external drive backups before hardware fails",
		],
		search_keywords: ["hard drive cloning irving tx", "computer backup setup near me"],
	},
	{
		id: "remote_tech_support",
		name: "Remote IT & Tech Support Consultation",
		category: "remote",
		price_display: "$49",
		base_labor_usd: 49,
		max_labor_usd: 49,
		parts_policy: "No travel fee — encrypted screen-share session",
		on_site_eligible: false,
		remote_eligible: true,
		description:
			"Fast remote software troubleshooting, email/DNS/Cloudflare fixes, Windows/Linux OS configuration, malware cleanup, and printer driver repair anywhere in Texas or the US.",
		matched_symptoms: [
			"Urgent software, email, driver, or OS issue on an internet-connected PC",
			"Outside DFW on-site travel radius and need immediate engineer help",
		],
		search_keywords: [
			"remote tech support",
			"online computer help irving tx",
			"it support irving tx",
		],
	},
	{
		id: "custom_pc_workstation",
		name: "Custom PC & Studio/AI Workstation Builds",
		category: "workstation",
		price_display: "$149",
		base_labor_usd: 149,
		max_labor_usd: 149,
		parts_policy: "Component BOM sourced at exact retail cost with 0% part markup",
		on_site_eligible: true,
		remote_eligible: true,
		description:
			"Bespoke desktop workstations for 8K DaVinci Resolve video editing, CAD/3D, local LLM/AI workloads, and gaming—assembled with clean cable routing, quiet fan curves (<= 21 dBA idle/sustained tuning), and a 24-hour Prime95 + MemTest86 stability burn-in.",
		matched_symptoms: [
			"Prebuilt desktop overheating, throttling, or crashing during long renders",
			"Need a custom-spec DaVinci Resolve, CAD, local AI, or gaming PC built in DFW",
		],
		search_keywords: [
			"custom pc build irving tx",
			"workstation builder dfw",
			"custom gaming and editing pc dallas",
		],
	},
] as const;

export const CANONICAL_CASE_STUDIES: readonly CaseStudyRecord[] = [
	{
		id: "DaedalusX64",
		aliases: ["daedalusx64", "daedalus", "n64", "psp"],
		name: "DaedalusX64 Nintendo 64 Emulator",
		role: "Core Contributor (Shinydude100)",
		period: "2006–Present",
		description:
			"Open-source Nintendo 64 emulator for the Sony PlayStation Portable (333 MHz MIPS Allegrex CPU, 2.0 MB eDRAM), started at age 16 alongside core team contributors Kreationz, Salvy, and Wally.",
		key_technical_work: [
			"Translated N64 Reality Display Processor (RDP) two-cycle color combiner equations directly into native Sony PSP Graphical Unit (GU) hardware instructions (sceGuTexFunc, GU_TFX_MODULATE, GU_TFX_BLEND, SetAOpaque(), ColourAdjuster)",
			"Leveraged Allegrex MIPS R4000 / VFPU SIMD vector matrix transforms to sustain 60 FPS (16.6 ms frame pacing) inside a strict 2.0 MB video memory ceiling",
			"Authored HLE microcode patches for signature titles (Zelda OOT, Super Smash Bros.) and MinPSPw C++ build toolchain documentation",
		],
		impact: "Millions of community downloads worldwide and upstream foundation for portable console forks; featured in an interactive 2-cycle combiner simulator at https://daca.me/DaedalusX64/",
		technologies: [
			"C++",
			"Sony PSP GU",
			"MIPS R4000 / Allegrex VFPU SIMD",
			"N64 RDP HLE Microcode",
			"MinPSPw GCC Toolchain",
		],
		url: "https://daca.me/DaedalusX64/",
	},
	{
		id: "Zero-Trust",
		aliases: ["zero-trust", "fleet", "fleet-lifecycle", "kiosk", "commercial-display-fleet"],
		name: "170-Endpoint 24/7 Commercial Display & Kiosk Fleet Lifecycle",
		role: "Systems & Infrastructure Specialist",
		period: "Ongoing (DFW Public Venue)",
		description:
			"Manage hardware lifecycle, OS hardening, and continuous 24/7 playback reliability across 170 commercial display and kiosk endpoints at a high-traffic DFW public venue under strict replacement-on-failure budget constraints.",
		key_technical_work: [
			"Standardized 24/7 display replacements onto industrial Beetronics commercial screens running high-endurance continuous USB media loops",
			"Extended hardware lifespan of software-EOL Windows 10 Microsoft Surface tablets and 2019 Intel Atom PC sticks by migrating them to hardened Ubuntu Linux 24.04 LTS kiosk environments",
			"Operated remaining Windows 11 Intel Atom PC sticks strictly offline and air-gapped with zero internet exposure while proactively retiring swollen-battery tablet hazards",
			"Maintained locked-down Samsung Galaxy Tab A9 Android touchscreen kiosks running continuous VLC playback loops until scheduled hardware end-of-life",
		],
		impact: "Sustained 99%+ year-round 24/7 operational uptime (169–170 endpoints active daily across a 365-day public schedule) while eliminating unsupported-OS exposure without unbudgeted capital spend",
		technologies: [
			"Ubuntu Linux 24.04 LTS",
			"Air-Gapped Windows 11",
			"Beetronics 24/7 Commercial Displays",
			"Android Kiosk Lockdown & VLC",
			"Hardware Lifecycle & Safety Triage",
		],
	},
	{
		id: "daca.me",
		aliases: ["daca.me", "daca", "mcp", "agentic"],
		name: "daca.me Agent-Native Web & Cloudflare Edge MCP Platform",
		role: "AI Systems Architect",
		period: "2026",
		description:
			"Zero-framework portfolio, bilingual local IT booking storefront, and live Streamable HTTP Model Context Protocol (MCP) server running entirely on Cloudflare's $0/month free tier.",
		key_technical_work: [
			"Hosted static HTML/CSS/JS frontend on Cloudflare Pages (GitHub integration) enforcing strict Content-Security-Policy (script-src 'self'; style-src 'self') and zero innerHTML DOM XSS sinks",
			"Deployed live Cloudflare Worker MCP server (/mcp) backed by Cloudflare D1 and canonical machine-readable discovery surfaces (robots.txt, sitemap.xml, /llms.txt, /portfolio.md, /schema.jsonld, /.well-known/*)",
			"Aligned local business metadata, operating hours, holiday blackouts, and service boundaries 1:1 with live Google Business Profile (Irving Computer & Tech Support)",
		],
		impact: "100/100/100/100 PageSpeed Core Web Vitals, 10/10 Gemini Spark & 9.5/10 ChatGPT agentic readiness audits, $0/month infrastructure cost",
		technologies: [
			"Cloudflare Pages (GitHub integration)",
			"Cloudflare Workers",
			"Cloudflare D1",
			"Model Context Protocol (MCP)",
			"TypeScript",
			"Schema.org JSON-LD",
		],
		url: "https://daca.me",
	},
	{
		id: "Workstations",
		aliases: ["workstations", "pc-builds", "custom-pc"],
		name: "24-Hour Stress-Tested Custom Workstations & Local AI Nodes",
		role: "Systems Engineer",
		period: "Ongoing (Irving / DFW)",
		description:
			"Spec, assemble, and thermally validate custom desktop workstations and quiet on-premise servers for 8K video editing, CAD/3D, and private local AI workloads.",
		key_technical_work: [
			"Validated every build under a 24-hour Prime95 + MemTest86 + FurMark thermal and memory stability burn-in prior to client handoff",
			"Tuned positive-pressure airflow and custom PWM fan curves for whisper-quiet <= 21 dBA sustained acoustic profiles and 54°C load delta",
			"Configured PCIe 5.0 NVMe scratch arrays, DDR5 ECC memory, Proxmox VE / KVM IOMMU GPU passthrough, and TPM 2.0 LUKS full-disk encryption",
		],
		impact: "Eliminated mid-deadline thermal throttling and WHEA stability crashes for DFW creative studios and engineering teams",
		technologies: [
			"Hardware & Thermal Engineering",
			"PCIe 5.0 NVMe & DDR5 ECC",
			"24h Prime95 + MemTest86 Burn-In",
			"Proxmox KVM / IOMMU",
			"DaVinci Resolve & CUDA",
		],
		url: "https://daca.me/#pc-builds",
	},
] as const;

export function findCanonicalCaseStudy(query: string): CaseStudyRecord | undefined {
	const normalized = query.trim().toLowerCase();
	return CANONICAL_CASE_STUDIES.find(
		(study) =>
			study.id.toLowerCase() === normalized ||
			study.aliases.some((alias) => alias.toLowerCase() === normalized),
	);
}

export const CANONICAL_WIN_MAINTENANCE_PS1 = `#Requires -RunAsAdministrator
# ==============================================================================
# Hugo Luna (daca.me) — Automated Windows SFC, CHKDSK & DISM Maintenance Utility
# Release Asset: https://github.com/Shinydude100/Shinydude100.github.io/releases/tag/v1.0.0
# ==============================================================================
param(
  [string]$LogFile = "$PSScriptRoot\\Logs\\Maintenance_$(Get-Date -Format 'yyyyMMdd_HHmmss').log"
)

$logDir = Split-Path -Parent $LogFile
if ($logDir -and -not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}

function Run-Stage {
  param(
    [int]   $Number,
    [int]   $Total,
    [string]$Label,
    [scriptblock]$Action
  )

  $pct = [math]::Floor((($Number - 1) / $Total) * 100)
  Write-Progress -Activity "System Maintenance" \`
                 -Status "Stage \${Number} of \${Total}: \${Label}" \`
                 -PercentComplete $pct

  & $Action

  $pct = [math]::Floor(($Number / $Total) * 100)
  Write-Progress -Activity "System Maintenance" \`
                 -Status "Stage \${Number} of \${Total}: \${Label} (Done)" \`
                 -PercentComplete $pct
}

$totalStages = 3

# Stage 1: System File Checker
Run-Stage -Number 1 -Total $totalStages -Label "Scanning system files" -Action {
  sfc /scannow >> $LogFile 2>&1
}

# Stage 2: Disk Check
Run-Stage -Number 2 -Total $totalStages -Label "Checking disk for errors" -Action {
  "Y" | chkdsk C: /f /r >> $LogFile 2>&1
}

# Stage 3: DISM Repair
Run-Stage -Number 3 -Total $totalStages -Label "Repairing Windows image" -Action {
  DISM /Online /Cleanup-Image /RestoreHealth >> $LogFile 2>&1
}

Write-Progress -Activity "System Maintenance" -Completed
Write-Host "\`nMaintenance complete!" -ForegroundColor Green
Read-Host "Press Enter to exit"
`;
