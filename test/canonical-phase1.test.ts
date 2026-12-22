import { describe, expect, it, vi } from "vitest";
import {
	CANONICAL_CASE_STUDIES,
	CANONICAL_GBP,
	CANONICAL_IDENTITY,
	CANONICAL_LOCAL_SERVICES,
	CANONICAL_SOCIAL_PROOF,
	CANONICAL_TRAVEL_ZONES,
} from "../src/data/canonical.js";
import {
	buildAgenticStatusPayload,
	buildAvailabilityPayload,
	buildCaseStudyPayload,
	buildContactPayload,
	buildServicesPayload,
	buildTrackRecordPayload,
	fetchCanonicalTextSurface,
} from "../src/tools/phase1.js";

describe("Phase 1 Single Source of Truth & Live GBP Parity (remote-mcp-server)", () => {
	it("exposes Irving Computer & Tech Support brand, hours, holidays, and Irving ISD disambiguation in get_contact", () => {
		const contact = buildContactPayload();
		expect(contact.business_name).toBe("Irving Computer & Tech Support");
		expect(JSON.stringify(contact)).not.toContain("Hugo's DFW Tech Support");
		expect(contact.google_maps).toBe("https://maps.app.goo.gl/od8rUAnA3K1s3oxe7");
		expect(contact.google_review_url).toBe(
			"https://search.google.com/local/writereview?placeid=ChIJ1ceeQYJlWyARoo9PS0Bn71w",
		);
		expect(contact.support_url).toBe("https://daca.me/support/");
		expect(contact.booking_url).toBe("https://daca.me/support/#book");
		expect(contact.quote_estimator_url).toBe("https://daca.me/support/#quote-estimator");
		expect("resume_url" in contact).toBe(false);
		expect(JSON.stringify(contact)).not.toMatch(/Resume.*\.pdf/i);
		expect(contact.phone_display).toBe("(972) 445-7413");
		expect(contact.sms).toBe("sms:+19724457413");
		expect(contact.languages_iso).toEqual(["en", "es"]);
		expect(contact.timezone).toBe("America/Chicago");
		expect(contact.hours).toContain("6:30 PM – 8:00 PM");
		expect(contact.hours).toContain("Sat 10:00 AM – 6:00 PM");
		expect(contact.not_affiliated_with).toContain("Irving ISD");
		expect(contact.holiday_schedule).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ date: "2026-12-24", closed: true }),
				expect.objectContaining({ date: "2026-12-25", closed: true }),
				expect.objectContaining({ date: "2026-12-31", closed: true }),
				expect.objectContaining({ date: "2027-01-01", closed: true }),
				expect.objectContaining({
					date: "2027-01-18",
					closed: false,
					opens: "18:30",
					closes: "20:00",
				}),
			]),
		);
		expect(contact.social_proof).toEqual(CANONICAL_SOCIAL_PROOF);
		expect(contact.social_proof.average_rating).toBe(5.0);
		expect(contact.social_proof.review_count).toBe(3);
	});

	it("merges all 11 GBP + website local services, high-intent search keywords, Valley Ranch $0 travel ZIPs, and forensic recovery exclusions in get_services", () => {
		const services = buildServicesPayload();
		expect(services.not_affiliated_with).toContain("Irving ISD");
		expect(services.local_it_and_repair.services).toHaveLength(11);
		expect(CANONICAL_LOCAL_SERVICES.map((s) => s.id)).toEqual([
			"computer_repair",
			"laptop_repair",
			"desktop_repair",
			"virus_malware_removal",
			"network_wifi_mesh",
			"printer_troubleshooting",
			"ssd_ram_upgrade",
			"windows_11_migration",
			"healthy_drive_cloning_backup",
			"remote_tech_support",
			"custom_pc_workstation",
		]);

		const allKeywords = services.local_it_and_repair.services.flatMap((s) => s.search_keywords);
		expect(allKeywords).toEqual(
			expect.arrayContaining([
				"computer repair near me",
				"laptop repair near me",
				"computer network repair near me",
				"irving computer",
				"tech support",
			]),
		);

		// Valley Ranch 75063 included in $0 primary Irving/Las Colinas travel zone
		expect(CANONICAL_TRAVEL_ZONES.primary_free_zips).toEqual([
			"75038",
			"75039",
			"75060",
			"75061",
			"75062",
			"75063",
		]);
		expect(services.local_it_and_repair.service_boundary).toMatch(
			/no physical or forensic data recovery/i,
		);
	});

	it("cleans DaedalusX64, Cloudflare Pages, and de-identified 24/7 fleet facts across get_track_record, get_case_study, and get_agentic_status", () => {
		const status = buildAgenticStatusPayload();
		expect(status.hosting_stack).toContain("Cloudflare Pages (GitHub integration)");

		const track = buildTrackRecordPayload();
		const serialized = JSON.stringify({
			status,
			track,
			cases: CANONICAL_CASE_STUDIES,
			identity: CANONICAL_IDENTITY,
			gbp: CANONICAL_GBP,
			availability: buildAvailabilityPayload(),
		});

		// Zero stale or fabricated strings, zero employer doxxing
		expect(serialized).not.toMatch(/GitHub Pages/i);
		expect(serialized).not.toMatch(/Founder & Lead Developer/i);
		expect(serialized).not.toMatch(/MIPS-to-x86/i);
		expect(serialized).not.toMatch(/Win32 API/i);
		expect(serialized).not.toMatch(/\b[68]\s+tools\b/i);
		expect(serialized).not.toMatch(/\bBGP\b/);
		expect(serialized).not.toMatch(/99\.992/);
		expect(serialized).not.toMatch(/1\.42\s*s/i);
		expect(serialized).not.toMatch(/\b170\b/);
		expect(serialized).not.toMatch(/Ubuntu\s+(?:Linux\s+)?24\.04/i);
		expect(serialized).not.toMatch(/Beetronics/i);
		expect(serialized).not.toMatch(/Microsoft Surface/i);
		expect(serialized).not.toMatch(/Intel Atom/i);
		expect(serialized).not.toMatch(/Samsung Galaxy Tab A9/i);
		expect(serialized).not.toMatch(/Air-Gapped Windows 11/i);
		expect(serialized).not.toMatch(/9:00 AM\s*[–-]\s*8:00 PM/);

		const daedalus = buildCaseStudyPayload("daedalusx64");
		expect(daedalus.found).toBe(true);
		if (daedalus.found) {
			expect(daedalus.study.role).toBe("Core Contributor (Shinydude100)");
			expect(JSON.stringify(daedalus.study)).toContain("PSP Graphical Unit (GU)");
			expect(JSON.stringify(daedalus.study)).toContain("VFPU SIMD");
		}

		const fleet = buildCaseStudyPayload("Zero-Trust");
		expect(fleet.found).toBe(true);
		if (fleet.found) {
			expect(fleet.study.description).toContain("multi-site commercial display and endpoint fleets");
			expect(JSON.stringify(fleet.study)).toContain("Hardened Linux LTS");
			expect(JSON.stringify(fleet.study)).toContain("air-gapped");
			expect(fleet.study.impact).toContain("24/7 operational uptime");
		}

		const missing = buildCaseStudyPayload("UnknownProject");
		expect(missing.found).toBe(false);
	});

	it("enforces AbortController timeout and HTTP status checks in fetchCanonicalTextSurface", async () => {
		const mockFetch = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			text: async () => "# daca.me",
		});
		vi.stubGlobal("fetch", mockFetch);

		const result = await fetchCanonicalTextSurface("https://daca.me/llms.txt");
		expect(result).toBe("# daca.me");
		expect(mockFetch).toHaveBeenCalledWith(
			"https://daca.me/llms.txt",
			expect.objectContaining({
				method: "GET",
				signal: expect.any(AbortSignal),
			}),
		);

		mockFetch.mockResolvedValueOnce({
			ok: false,
			status: 503,
			text: async () => "Service Unavailable",
		});
		await expect(fetchCanonicalTextSurface("https://daca.me/portfolio.md")).rejects.toThrow(
			/HTTP 503/,
		);

		vi.unstubAllGlobals();
	});
});
