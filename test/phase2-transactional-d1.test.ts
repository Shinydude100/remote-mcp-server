import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	checkBookingStatus,
	checkIrvingSupportSlots,
	createBookingRequest,
	estimateIrvingRepairQuote,
} from "../src/tools/phase2.js";

/**
 * Lightweight Node 22 `node:sqlite` adapter implementing Cloudflare D1Database's
 * `.prepare().bind().all()/.first()/.run()` and `.batch()` contract for fast unit tests.
 */
function createLocalSqliteD1(): { db: D1Database; raw: DatabaseSync } {
	const raw = new DatabaseSync(":memory:");
	const migrationSql = fs.readFileSync(
		path.join(process.cwd(), "migrations/0001_phase2_mcp_support.sql"),
		"utf8",
	);
	raw.exec(migrationSql);

	function makeStatement(sql: string, boundValues: unknown[] = []) {
		return {
			bind(...values: unknown[]) {
				return makeStatement(sql, values);
			},
			async all<T = Record<string, unknown>>() {
				const stmt = raw.prepare(sql);
				const results = stmt.all(...(boundValues as never[])) as T[];
				return { results, success: true, meta: {} };
			},
			async first<T = Record<string, unknown>>(colName?: string) {
				const stmt = raw.prepare(sql);
				const row = stmt.get(...(boundValues as never[])) as
					| Record<string, unknown>
					| undefined;
				if (!row) return null;
				if (colName) return (row[colName] as T) ?? null;
				return row as T;
			},
			async run() {
				const stmt = raw.prepare(sql);
				const info = stmt.run(...(boundValues as never[]));
				return {
					results: [],
					success: true,
					meta: { changes: info.changes, last_row_id: info.lastInsertRowid },
				};
			},
			async raw() {
				return [];
			},
		};
	}

	const db = {
		prepare(sql: string) {
			return makeStatement(sql);
		},
		async batch(statements: Array<{ run: () => Promise<unknown> }>) {
			const out = [];
			for (const s of statements) {
				out.push(await s.run());
			}
			return out;
		},
		async exec(sql: string) {
			raw.exec(sql);
			return { count: 1, duration: 0 };
		},
		async dump() {
			return new ArrayBuffer(0);
		},
		withSession() {
			return this;
		},
	} as unknown as D1Database;

	return { db, raw };
}

describe("Phase 2 Transactional D1 & Calendar MCP Tools", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("computes flat-rate quotes across Irving/Valley Ranch ($0), extended DFW (+$20), priority (+$30), and out-of-area ($49 remote fallback)", () => {
		// 1. Valley Ranch (75063) -> $0 travel fee
		const valleyRanchQuote = estimateIrvingRepairQuote({
			service_type: "laptop_repair",
			zip_code: "75063",
			priority_dispatch: false,
			issue_description: "Cracked 15.6-inch laptop display panel replacement",
		});
		expect(valleyRanchQuote.eligible).toBe(true);
		if (valleyRanchQuote.eligible) {
			expect(valleyRanchQuote.breakdown.travel_fee_usd).toBe(0);
			expect(valleyRanchQuote.breakdown.estimated_total_min_usd).toBe(79);
			expect(valleyRanchQuote.breakdown.estimated_total_max_usd).toBe(99);
		}

		// 2. Extended DFW (75205 Highland Park / Dallas) + priority dispatch (+$20 travel, +$30 priority)
		const extendedPriorityQuote = estimateIrvingRepairQuote({
			service_type: "network_wifi_mesh",
			zip_code: "75205",
			priority_dispatch: true,
			issue_description: "Dead zones in back office, setting up Wi-Fi 6E mesh",
		});
		expect(extendedPriorityQuote.eligible).toBe(true);
		if (extendedPriorityQuote.eligible) {
			expect(extendedPriorityQuote.breakdown.travel_fee_usd).toBe(20);
			expect(extendedPriorityQuote.breakdown.priority_fee_usd).toBe(30);
			expect(extendedPriorityQuote.breakdown.estimated_total_min_usd).toBe(179);
		}

		// 3. Out-of-area ZIP (90210) for on-site repair -> rejected with $49 remote fallback offer
		const outOfAreaOnsite = estimateIrvingRepairQuote({
			service_type: "desktop_repair",
			zip_code: "90210",
			priority_dispatch: false,
		});
		expect(outOfAreaOnsite.eligible).toBe(false);
		if (
			!outOfAreaOnsite.eligible &&
			outOfAreaOnsite.error_code === "OUT_OF_ONSITE_SERVICE_AREA"
		) {
			expect(outOfAreaOnsite.remote_fallback_offer.flat_labor_usd).toBe(49);
			expect(outOfAreaOnsite.remote_fallback_offer.service_type).toBe("remote_tech_support");
		}

		// 4. Out-of-area ZIP (90210) for remote_tech_support -> eligible at $49 flat!
		const outOfAreaRemote = estimateIrvingRepairQuote({
			service_type: "remote_tech_support",
			zip_code: "90210",
			priority_dispatch: false,
		});
		expect(outOfAreaRemote.eligible).toBe(true);
		if (outOfAreaRemote.eligible) {
			expect(outOfAreaRemote.breakdown.estimated_total_min_usd).toBe(49);
			expect(outOfAreaRemote.breakdown.travel_fee_usd).toBe(0);
		}

		// 5. Healthy-drive OS cloning is explicitly allowed
		const healthyClone = estimateIrvingRepairQuote({
			service_type: "healthy_drive_cloning_backup",
			zip_code: "75060",
			priority_dispatch: false,
			issue_description: "Clone my healthy working 512GB SSD onto a 2TB Samsung NVMe drive",
		});
		expect(healthyClone.eligible).toBe(true);
	});

	it("programmatically rejects physical/forensic data recovery (EN/ES) and Irving ISD institutional inquiries", () => {
		const clickingDrive = estimateIrvingRepairQuote({
			service_type: "computer_repair",
			zip_code: "75038",
			priority_dispatch: true,
			issue_description:
				"Dropped external WD hard drive is clicking loudly, need data recovery",
		});
		expect(clickingDrive.eligible).toBe(false);
		expect(clickingDrive.error_code).toBe("PHYSICAL_DATA_RECOVERY_EXCLUDED");

		const spanishForensic = estimateIrvingRepairQuote({
			service_type: "healthy_drive_cloning_backup",
			zip_code: "75061",
			priority_dispatch: false,
			issue_description: "Necesito recuperación forense de un disco duro haciendo clic",
		});
		expect(spanishForensic.eligible).toBe(false);
		expect(spanishForensic.error_code).toBe("PHYSICAL_DATA_RECOVERY_EXCLUDED");

		const irvingIsd = estimateIrvingRepairQuote({
			service_type: "laptop_repair",
			zip_code: "75060",
			priority_dispatch: false,
			issue_description: "My son's Irving ISD student Chromebook screen cracked",
		});
		expect(irvingIsd.eligible).toBe(false);
		expect(irvingIsd.error_code).toBe("IRVING_ISD_NOT_AFFILIATED");
	});

	it("enforces GBP holiday blackouts (2026-12-24/25/31, 2027-01-01), MLK open override (2027-01-18), Thursday/weekend rules, and 14-day cap", async () => {
		const { db } = createLocalSqliteD1();
		const fixedNow = new Date("2026-12-20T15:00:00Z"); // 9:00 AM CST on Sunday Dec 20, 2026

		// Exceeding 14 days is rejected
		const tooWide = await checkIrvingSupportSlots(
			db,
			{
				date_from: "2026-12-20",
				date_to: "2027-01-10",
				service_type: "computer_repair",
			},
			{ now: fixedNow },
		);
		expect(tooWide.ok).toBe(false);
		if (!tooWide.ok) {
			expect(tooWide.error_code).toBe("DATE_RANGE_TOO_LARGE");
		}

		// Check Dec 24–27 window:
		// Dec 24 (Thu) = Christmas Eve (Closed)
		// Dec 25 (Fri) = Christmas Day (Closed)
		// Dec 26 (Sat, day 26 -> ceil(26/7)=4th weekend!) = Open 10:00..16:30!
		const holidayWindow = await checkIrvingSupportSlots(
			db,
			{
				date_from: "2026-12-24",
				date_to: "2026-12-26",
				service_type: "laptop_repair",
			},
			{ now: fixedNow },
		);
		expect(holidayWindow.ok).toBe(true);
		if (holidayWindow.ok) {
			const dec24 = holidayWindow.days.find((d) => d.date === "2026-12-24");
			const dec25 = holidayWindow.days.find((d) => d.date === "2026-12-25");
			const dec26 = holidayWindow.days.find((d) => d.date === "2026-12-26");

			expect(dec24?.available).toBe(false);
			expect(dec24?.reason).toContain("Christmas Eve");
			expect(dec25?.available).toBe(false);
			expect(dec25?.reason).toContain("Christmas Day");
			expect(dec26?.available).toBe(true);
			expect(dec26?.slots.map((s) => s.time_24h)).toEqual([
				"10:00",
				"11:30",
				"13:30",
				"15:00",
				"16:30",
			]);
		}

		// Check MLK Jr. Day 2027-01-18 open override
		const mlkCheck = await checkIrvingSupportSlots(
			db,
			{
				date_from: "2027-01-18",
				date_to: "2027-01-18",
				service_type: "ssd_ram_upgrade",
			},
			{ now: new Date("2027-01-15T15:00:00Z") },
		);
		expect(mlkCheck.ok).toBe(true);
		if (mlkCheck.ok) {
			expect(mlkCheck.days[0].available).toBe(true);
			expect(mlkCheck.days[0].slots.length).toBeGreaterThan(0);
		}
	});

	it("creates D1 PENDING holds, fires Calendar webhook, prevents double-booking, enforces per-IP rate limits, and returns zero-PII status", async () => {
		const { db, raw } = createLocalSqliteD1();
		const fixedNow = new Date("2026-12-21T16:00:00Z"); // Monday Dec 21, 2026 10:00 AM CST

		const webhookMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
		vi.stubGlobal("fetch", webhookMock);

		// 1. Holiday blackout booking attempt must be rejected server-side
		const xmasAttempt = await createBookingRequest(
			{
				db,
				clientIp: "198.51.100.10",
				now: fixedNow,
			},
			{
				slot_id: "IRV-2026-12-25T10:00",
				service_type: "computer_repair",
				customer_name: "Grace Hopper",
				customer_phone_or_email: "(972) 555-0142",
				zip_code: "75039",
				issue_summary: "Windows 11 workstation BSOD loop after driver update",
				preferred_language: "en",
				priority_dispatch: false,
			},
		);
		expect(xmasAttempt.created).toBe(false);
		if (!xmasAttempt.created) {
			expect(xmasAttempt.error_code).toBe("SLOT_UNAVAILABLE");
		}

		// 2. Irving ISD email domain attempt must be rejected server-side
		const isdAttempt = await createBookingRequest(
			{
				db,
				clientIp: "198.51.100.10",
				now: fixedNow,
			},
			{
				slot_id: "IRV-2026-12-22T18:30",
				service_type: "laptop_repair",
				customer_name: "Campus Help",
				customer_phone_or_email: "staff@irvingisd.net",
				zip_code: "75060",
				issue_summary: "Need screen replacement on classroom laptop",
				preferred_language: "en",
				priority_dispatch: false,
			},
		);
		expect(isdAttempt.created).toBe(false);
		expect(isdAttempt.error_code).toBe("IRVING_ISD_NOT_AFFILIATED");

		// 3. Valid booking creates PENDING hold, triggers webhook, and returns opaque bh_<32-hex>
		const booking = await createBookingRequest(
			{
				db,
				calendarWebhookUrl: "https://script.google.com/macros/s/mock-webhook/exec",
				clientIp: "198.51.100.25",
				now: fixedNow,
			},
			{
				slot_id: "IRV-2026-12-22T18:30",
				service_type: "ssd_ram_upgrade",
				customer_name: "Elena Martinez",
				customer_phone_or_email: "972-555-0188",
				zip_code: "75063",
				issue_summary: "Upgrade HP Envy laptop to 2TB NVMe SSD and 32GB DDR5 RAM",
				preferred_language: "es",
				priority_dispatch: true,
			},
		);

		expect(booking.created).toBe(true);
		if (!booking.created) throw new Error("Expected booking to succeed");
		expect(booking.booking_handle).toMatch(/^bh_[a-f0-9]{32}$/);
		expect(booking.status).toBe("pending");
		expect(webhookMock).toHaveBeenCalledTimes(1);

		const [, webhookInit] = webhookMock.mock.calls[0];
		const webhookBody = JSON.parse(webhookInit.body as string);
		expect(webhookBody).toMatchObject({
			name: "Elena Martinez",
			phone: "972-555-0188",
			date: "2026-12-22",
			time: "18:30",
		});
		expect(webhookBody.ticket).toMatch(/^APT-\d{6}$/);

		// 4. Double-booking the exact same slot_id must fail with SLOT_UNAVAILABLE
		const doubleBook = await createBookingRequest(
			{
				db,
				clientIp: "198.51.100.26",
				now: fixedNow,
			},
			{
				slot_id: "IRV-2026-12-22T18:30",
				service_type: "computer_repair",
				customer_name: "Second Caller",
				customer_phone_or_email: "214-555-0199",
				zip_code: "75038",
				issue_summary: "Desktop PC will not boot past BIOS splash screen",
				preferred_language: "en",
				priority_dispatch: false,
			},
		);
		expect(doubleBook.created).toBe(false);
		if (!doubleBook.created) {
			expect(doubleBook.error_code).toBe("SLOT_UNAVAILABLE");
		}

		// 5. check_booking_status returns sanitized status with ZERO PII and ZERO sequential/ticket IDs
		const statusRes = await checkBookingStatus(db, {
			booking_handle: booking.booking_handle,
		});
		expect(statusRes.found).toBe(true);
		const statusJson = JSON.stringify(statusRes);
		expect(statusJson).not.toContain("Elena Martinez");
		expect(statusJson).not.toContain("972-555-0188");
		expect(statusJson).not.toContain("75063");
		expect(statusJson).not.toContain("HP Envy");
		expect(statusJson).not.toContain("APT-");
		if (statusRes.found) {
			expect(statusRes.status).toBe("pending");
			expect(statusRes.time_window.date).toBe("2026-12-22");
			expect(statusRes.time_window.time_24h).toBe("18:30");
			expect(statusRes.service_summary.priority_dispatch).toBe(true);
		}

		// 6. Verify raw IP is NEVER stored in mcp_rate_limits (only SHA-256 hash)
		const rlRows = raw.prepare("SELECT rate_key FROM mcp_rate_limits").all() as Array<{
			rate_key: string;
		}>;
		expect(rlRows.length).toBeGreaterThan(0);
		for (const row of rlRows) {
			expect(row.rate_key).not.toContain("198.51.100");
			expect(row.rate_key).toMatch(/^[a-f0-9]{32}$/);
		}

		// 7. Per-IP rate limit blocks after 5 attempts within 15m window
		for (let i = 0; i < 5; i++) {
			await createBookingRequest(
				{
					db,
					clientIp: "203.0.113.77",
					now: fixedNow,
				},
				{
					slot_id: "IRV-2026-12-25T10:00", // hits rate limit counter before holiday slot check
					service_type: "computer_repair",
					customer_name: "Rate Test",
					customer_phone_or_email: "972-555-0100",
					zip_code: "75060",
					issue_summary: "Testing per-IP rate limiting threshold",
					preferred_language: "en",
					priority_dispatch: false,
				},
			);
		}
		const sixthAttempt = await createBookingRequest(
			{
				db,
				clientIp: "203.0.113.77",
				now: fixedNow,
			},
			{
				slot_id: "IRV-2026-12-22T19:15",
				service_type: "computer_repair",
				customer_name: "Rate Test",
				customer_phone_or_email: "972-555-0100",
				zip_code: "75060",
				issue_summary: "Sixth booking attempt within 15 minutes",
				preferred_language: "en",
				priority_dispatch: false,
			},
		);
		expect(sixthAttempt.created).toBe(false);
		if (!sixthAttempt.created) {
			expect(sixthAttempt.error_code).toBe("RATE_LIMITED");
		}
	});
});
