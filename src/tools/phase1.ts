import {
	CANONICAL_CASE_STUDIES,
	CANONICAL_CONSULTING_SERVICES,
	CANONICAL_GBP,
	CANONICAL_IDENTITY,
	CANONICAL_LOCAL_SERVICES,
	CANONICAL_SOCIAL_PROOF,
	CANONICAL_TRAVEL_ZONES,
	findCanonicalCaseStudy,
} from "../data/canonical.js";

const UPSTREAM_FETCH_TIMEOUT_MS = 4000;

export function buildAgenticStatusPayload() {
	return {
		status: "active",
		domain: CANONICAL_IDENTITY.domain,
		hosting_stack: CANONICAL_IDENTITY.hosting_stack,
		agentic_level: 5,
		mcp_endpoint: "/mcp",
		discovery_surfaces: {
			llms_txt: "/llms.txt",
			portfolio_md: "/portfolio.md",
			schema_jsonld: "/schema.jsonld",
			mcp_manifest: "/.well-known/mcp.json",
			mcp_server_card: "/.well-known/mcp/server-card.json",
			agent_card: "/.well-known/agent-card.json",
			sitemap_xml: "/sitemap.xml",
		},
		local_business: {
			business_name: CANONICAL_GBP.business_name,
			support_url: CANONICAL_GBP.canonical_url,
			not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
		},
	};
}

export function buildServicesPayload() {
	return {
		business_name: CANONICAL_GBP.business_name,
		legal_disambiguation: CANONICAL_GBP.legal_disambiguation,
		not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
		consulting_services: CANONICAL_CONSULTING_SERVICES,
		local_it_and_repair: {
			brand_name: CANONICAL_GBP.business_name,
			canonical_url: CANONICAL_GBP.canonical_url,
			booking_url: CANONICAL_GBP.booking_url,
			quote_estimator_url: CANONICAL_GBP.quote_estimator_url,
			phone: CANONICAL_GBP.phone_display,
			sms_uri: CANONICAL_GBP.sms_uri,
			languages_iso: CANONICAL_GBP.languages_iso,
			languages: CANONICAL_GBP.languages_display,
			timezone: CANONICAL_GBP.timezone,
			regular_hours_summary: CANONICAL_GBP.regular_hours_summary,
			regular_hours: CANONICAL_GBP.regular_hours,
			holiday_schedule: CANONICAL_GBP.holiday_schedule,
			travel_zones: {
				primary_free_zips: CANONICAL_TRAVEL_ZONES.primary_free_zips,
				primary_zone_label: CANONICAL_TRAVEL_ZONES.primary_zone_label,
				primary_travel_fee_usd: CANONICAL_TRAVEL_ZONES.primary_travel_fee_usd,
				extended_zone_label: CANONICAL_TRAVEL_ZONES.extended_zone_label,
				extended_travel_fee_usd: CANONICAL_TRAVEL_ZONES.extended_travel_fee_usd,
				same_day_priority_fee_usd: CANONICAL_TRAVEL_ZONES.same_day_priority_fee_usd,
				remote_fallback_fee_usd: CANONICAL_TRAVEL_ZONES.remote_fallback_fee_usd,
			},
			services: CANONICAL_LOCAL_SERVICES,
			service_boundary: CANONICAL_GBP.service_boundary,
			exclusions: CANONICAL_GBP.exclusions,
			social_proof: CANONICAL_SOCIAL_PROOF,
		},
	};
}

export function buildContactPayload() {
	return {
		name: CANONICAL_IDENTITY.architect,
		handle: CANONICAL_IDENTITY.handle,
		role: CANONICAL_IDENTITY.role,
		location: CANONICAL_IDENTITY.location,
		business_name: CANONICAL_GBP.business_name,
		legal_disambiguation: CANONICAL_GBP.legal_disambiguation,
		not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
		website: CANONICAL_IDENTITY.website,
		support_url: CANONICAL_GBP.canonical_url,
		booking_url: CANONICAL_GBP.booking_url,
		quote_estimator_url: CANONICAL_GBP.quote_estimator_url,
		resume_url: CANONICAL_IDENTITY.resume_url,
		github: CANONICAL_IDENTITY.github,
		linkedin: CANONICAL_IDENTITY.linkedin,
		google_maps: CANONICAL_GBP.google_maps_url,
		google_review_url: CANONICAL_GBP.google_review_url,
		email: CANONICAL_IDENTITY.email,
		phone: CANONICAL_GBP.phone_e164,
		phone_display: CANONICAL_GBP.phone_display,
		sms: CANONICAL_GBP.sms_uri,
		languages: CANONICAL_GBP.languages_display,
		languages_iso: CANONICAL_GBP.languages_iso,
		timezone: CANONICAL_GBP.timezone,
		hours: CANONICAL_GBP.regular_hours_summary,
		regular_hours: CANONICAL_GBP.regular_hours,
		holiday_schedule: CANONICAL_GBP.holiday_schedule,
		service_boundary: CANONICAL_GBP.service_boundary,
		exclusions: CANONICAL_GBP.exclusions,
		social_proof: CANONICAL_SOCIAL_PROOF,
		sections: {
			core_expertise: "#services",
			bespoke_compute: "#pc-builds",
			case_studies: "#case-studies",
			sys_automation: "#tools",
			command_deck: "#command-deck",
			track_record: "#about",
			contact_init: "#contact",
		},
	};
}

export function buildTrackRecordPayload() {
	return {
		architect: CANONICAL_IDENTITY.architect,
		handle: CANONICAL_IDENTITY.handle,
		hosting_stack: CANONICAL_IDENTITY.hosting_stack,
		projects: CANONICAL_CASE_STUDIES.map((study) => ({
			id: study.id,
			name: study.name,
			role: study.role,
			period: study.period,
			description: study.description,
			impact: study.impact,
			technologies: study.technologies,
			...(study.url ? { url: study.url } : {}),
		})),
	};
}

export function buildAvailabilityPayload() {
	return {
		accepting_new_clients: true,
		consulting: {
			average_response_time: "24–48 hours",
			current_capacity: "Part-time / Evenings & Weekends",
			preferred_contact: CANONICAL_IDENTITY.email,
			scope: "Remote Cloudflare Pages + Worker MCP architecture, strict CSP security hardening, and GEO entity disambiguation",
		},
		local_support: {
			business_name: CANONICAL_GBP.business_name,
			not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
			booking_url: CANONICAL_GBP.booking_url,
			quote_estimator_url: CANONICAL_GBP.quote_estimator_url,
			phone: CANONICAL_GBP.phone_display,
			sms: CANONICAL_GBP.sms_uri,
			languages: CANONICAL_GBP.languages_iso,
			timezone: CANONICAL_GBP.timezone,
			regular_hours_summary: CANONICAL_GBP.regular_hours_summary,
			regular_hours: CANONICAL_GBP.regular_hours,
			holiday_schedule: CANONICAL_GBP.holiday_schedule,
			primary_free_zips: CANONICAL_TRAVEL_ZONES.primary_free_zips,
		},
		location: CANONICAL_IDENTITY.location,
	};
}

export function buildCaseStudyPayload(projectName: string) {
	const match = findCanonicalCaseStudy(projectName);
	if (!match) {
		const validIds = CANONICAL_CASE_STUDIES.map((s) => s.id).join(", ");
		return {
			found: false as const,
			message: `Project not found. Valid options: ${validIds}`,
		};
	}
	return {
		found: true as const,
		study: {
			id: match.id,
			name: match.name,
			role: match.role,
			period: match.period,
			description: match.description,
			key_technical_work: match.key_technical_work,
			impact: match.impact,
			technologies: match.technologies,
			...(match.url ? { url: match.url } : {}),
		},
	};
}

export async function fetchCanonicalTextSurface(url: string): Promise<string> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), UPSTREAM_FETCH_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			method: "GET",
			headers: { Accept: "text/plain, text/markdown;q=0.9" },
			signal: controller.signal,
		});
		if (!response.ok) {
			throw new Error(`Upstream fetch failed with HTTP ${response.status}`);
		}
		return await response.text();
	} finally {
		clearTimeout(timer);
	}
}
