import { z } from "zod";
import {
	CANONICAL_GBP,
	CANONICAL_LOCAL_SERVICES,
	CANONICAL_TRAVEL_ZONES,
	type LocalServiceOffering,
} from "../data/canonical.js";

export const SERVICE_TYPE_IDS = [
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
] as const;

export type CanonicalServiceId = (typeof SERVICE_TYPE_IDS)[number];

export const ServiceTypeEnum = z.enum(SERVICE_TYPE_IDS);

export const CheckSlotsInputSchema = {
	date_from: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "date_from must be YYYY-MM-DD in America/Chicago"),
	date_to: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "date_to must be YYYY-MM-DD in America/Chicago"),
	service_type: ServiceTypeEnum.describe(
		"Service identifier from Irving Computer & Tech Support's merged catalog",
	),
};

export const EstimateQuoteInputSchema = {
	service_type: ServiceTypeEnum.describe(
		"Service identifier from Irving Computer & Tech Support's merged catalog",
	),
	zip_code: z.string().regex(/^\d{5}$/, "zip_code must be a 5-digit US ZIP code"),
	priority_dispatch: z
		.boolean()
		.describe("Set true for optional +$30 same-day priority dispatch"),
	issue_description: z
		.string()
		.max(1000, "issue_description must be 1000 characters or fewer")
		.optional()
		.describe("Optional symptom or device summary for boundary & diagnostic validation"),
};

export const CreateBookingInputSchema = {
	slot_id: z
		.string()
		.regex(
			/^IRV-\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
			"slot_id must match format IRV-YYYY-MM-DDTHH:MM returned by check_irving_support_slots",
		),
	service_type: ServiceTypeEnum,
	customer_name: z
		.string()
		.trim()
		.min(2, "customer_name must be at least 2 characters")
		.max(100, "customer_name must be 100 characters or fewer"),
	customer_phone_or_email: z
		.string()
		.trim()
		.min(5, "customer_phone_or_email is required")
		.max(160, "customer_phone_or_email must be 160 characters or fewer"),
	zip_code: z.string().regex(/^\d{5}$/, "zip_code must be a 5-digit US ZIP code"),
	issue_summary: z
		.string()
		.trim()
		.min(8, "issue_summary must be at least 8 characters")
		.max(1000, "issue_summary must be 1000 characters or fewer"),
	preferred_language: z.enum(["en", "es"]),
	priority_dispatch: z.boolean(),
};

export const CheckBookingStatusInputSchema = {
	booking_handle: z
		.string()
		.trim()
		.regex(/^bh_[a-f0-9]{32}$/, "Invalid opaque booking_handle format"),
};

const MAX_SLOT_QUERY_SPAN_DAYS = 14;
const BOOKING_RATE_LIMIT_MAX = 5;
const BOOKING_RATE_LIMIT_WINDOW_SEC = 900; // 15 minutes
const WEBHOOK_TIMEOUT_MS = 4000;

const WEEKDAY_DEFAULT_SLOTS = ["18:30", "19:15", "20:00"] as const;
const WEEKEND_DEFAULT_SLOTS = ["10:00", "11:30", "13:30", "15:00", "16:30"] as const;

const bootstrappedDatabases = new WeakSet<object>();

export interface BoundaryRejection {
	rejected: true;
	error_code: "PHYSICAL_DATA_RECOVERY_EXCLUDED" | "IRVING_ISD_NOT_AFFILIATED";
	message: string;
	service_boundary?: string;
	not_affiliated_with?: readonly string[];
	recommended_action: string;
}

const FORENSIC_RECOVERY_PATTERNS: readonly RegExp[] = [
	/\bforensic\s+(?:data\s+|drive\s+)?recovery\b/i,
	/\brecuperaci[oó]n\s+forense\b/i,
	/\bclean\s*room\b/i,
	/\bcuarto\s+limpio\b/i,
	/\bhead\s+crash\b/i,
	/\bplatter(?:s)?\s+(?:damage|scratch|swap|recovery)\b/i,
	/\bclicking\s+(?:hard\s*)?(?:drive|hdd|disk)\b/i,
	/\b(?:drive|hdd|disk)\s+(?:is\s+)?(?:clicking|beeping|grinding|not\s+spinning)\b/i,
	/\bdisco\s+duro\s+(?:haciendo\s+clic|da[ñn]ado\s+f[ií]sicamente|muerto)\b/i,
	/\bmechanically\s+(?:failed|dead|damaged|broken)\b/i,
	/\bphysical(?:ly)?\s+(?:damaged|failed|dead|broken)\s+(?:hard\s*)?(?:drive|hdd|ssd|nvme|disk)\b/i,
	/\b(?:water[-\s]*damaged|submerged|burned|burnt|fried|dropped)\s+(?:hard\s*)?(?:drive|hdd|ssd|nvme|disk)\b/i,
	/\b(?:recover|extract|retrieve|pull)\s+(?:my\s+|lost\s+)?(?:data|files|photos)\s+from\s+(?:a\s+)?(?:dead|clicking|failed|broken|water[-\s]*damaged)\b/i,
];

const IRVING_ISD_PATTERNS: readonly RegExp[] = [
	/\birving\s*isd\b/i,
	/@irvingisd\.(?:net|org)\b/i,
	/\birving\s+independent\s+school\s+district\b/i,
	/\b(?:school[-\s]+district|isd|district[-\s]+issued|school[-\s]+issued)\s+(?:chromebook|ipad|laptop|device|help\s*desk)\b/i,
];

export function detectBoundaryViolation(
	...inputs: Array<string | undefined>
): BoundaryRejection | null {
	const combined = inputs
		.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
		.join("\n");

	if (!combined) return null;

	for (const pattern of IRVING_ISD_PATTERNS) {
		if (pattern.test(combined)) {
			return {
				rejected: true,
				error_code: "IRVING_ISD_NOT_AFFILIATED",
				message:
					"Irving Computer & Tech Support is an independent private IT support and computer repair provider in Irving, TX and is NOT affiliated with Irving ISD (Irving Independent School District) or school-district student device helpdesks.",
				not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
				recommended_action:
					"For Irving ISD student Chromebooks, iPads, district accounts, or school-owned hardware, please contact your campus technology specialist or the official Irving ISD Technology Helpdesk.",
			};
		}
	}

	for (const pattern of FORENSIC_RECOVERY_PATTERNS) {
		if (pattern.test(combined)) {
			return {
				rejected: true,
				error_code: "PHYSICAL_DATA_RECOVERY_EXCLUDED",
				message:
					"Irving Computer & Tech Support provides hardware diagnostics, component upgrades, healthy-drive OS cloning/backups, and OS repair only. Physical, cleanroom, or forensic data recovery on mechanically failed, clicking, or dead storage drives is not offered.",
				service_boundary: CANONICAL_GBP.service_boundary,
				recommended_action:
					"Power the affected drive off immediately to prevent further platter or controller damage and consult a specialized ISO Class 5 cleanroom data recovery laboratory.",
			};
		}
	}

	return null;
}

export function getServiceById(serviceId: CanonicalServiceId): LocalServiceOffering {
	const found = CANONICAL_LOCAL_SERVICES.find((s) => s.id === serviceId);
	if (!found) {
		throw new Error(`Unknown service_type: ${serviceId}`);
	}
	return found;
}

export interface ZipZoneClassification {
	zip_code: string;
	zone: "primary_irving_las_colinas_valley_ranch" | "extended_dfw" | "out_of_area";
	zone_label: string;
	on_site_allowed: boolean;
	travel_fee_usd: number | null;
}

export function classifyZipTravelZone(zipCode: string): ZipZoneClassification {
	const cleanZip = zipCode.trim();
	if ((CANONICAL_TRAVEL_ZONES.primary_free_zips as readonly string[]).includes(cleanZip)) {
		return {
			zip_code: cleanZip,
			zone: "primary_irving_las_colinas_valley_ranch",
			zone_label: CANONICAL_TRAVEL_ZONES.primary_zone_label,
			on_site_allowed: true,
			travel_fee_usd: CANONICAL_TRAVEL_ZONES.primary_travel_fee_usd,
		};
	}

	const prefix3 = cleanZip.slice(0, 3);
	const inExtendedList = (CANONICAL_TRAVEL_ZONES.extended_dfw_zips as readonly string[]).includes(
		cleanZip,
	);
	const inDfwPrefix = (
		CANONICAL_TRAVEL_ZONES.extended_dfw_prefixes as readonly string[]
	).includes(prefix3);

	if (inExtendedList || inDfwPrefix) {
		return {
			zip_code: cleanZip,
			zone: "extended_dfw",
			zone_label: CANONICAL_TRAVEL_ZONES.extended_zone_label,
			on_site_allowed: true,
			travel_fee_usd: CANONICAL_TRAVEL_ZONES.extended_travel_fee_usd,
		};
	}

	return {
		zip_code: cleanZip,
		zone: "out_of_area",
		zone_label: "Outside DFW on-site dispatch radius (remote support available)",
		on_site_allowed: false,
		travel_fee_usd: null,
	};
}

export function estimateIrvingRepairQuote(input: {
	service_type: CanonicalServiceId;
	zip_code: string;
	priority_dispatch: boolean;
	issue_description?: string;
}) {
	const parsed = z.object(EstimateQuoteInputSchema).safeParse(input);
	if (!parsed.success) {
		return {
			eligible: false as const,
			error_code: "VALIDATION_ERROR" as const,
			message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
		};
	}

	const { service_type, zip_code, priority_dispatch, issue_description } = parsed.data;
	const boundary = detectBoundaryViolation(issue_description);
	if (boundary) {
		return {
			eligible: false as const,
			...boundary,
		};
	}

	const service = getServiceById(service_type);
	const zipZone = classifyZipTravelZone(zip_code);
	const isRemoteService = service.id === "remote_tech_support";

	if (!isRemoteService && !zipZone.on_site_allowed) {
		return {
			eligible: false as const,
			error_code: "OUT_OF_ONSITE_SERVICE_AREA" as const,
			message: `ZIP code ${zip_code} is outside Irving Computer & Tech Support's DFW on-site service radius for ${service.name}. We offer a flat $${CANONICAL_TRAVEL_ZONES.remote_fallback_fee_usd} Remote IT & Tech Support Consultation anywhere in the US.`,
			requested_service: {
				id: service.id,
				name: service.name,
			},
			zip_zone: zipZone,
			remote_fallback_offer: {
				service_type: "remote_tech_support" as const,
				name: "Remote IT & Tech Support Consultation",
				flat_labor_usd: CANONICAL_TRAVEL_ZONES.remote_fallback_fee_usd,
				travel_fee_usd: 0,
				booking_url: CANONICAL_GBP.booking_url,
				phone: CANONICAL_GBP.phone_display,
				sms: CANONICAL_GBP.sms_uri,
			},
		};
	}

	const travelFeeUsd = isRemoteService ? 0 : (zipZone.travel_fee_usd ?? 0);
	const priorityFeeUsd = priority_dispatch ? CANONICAL_TRAVEL_ZONES.same_day_priority_fee_usd : 0;
	const laborMinUsd = service.base_labor_usd;
	const laborMaxUsd = service.max_labor_usd;

	const totalMinUsd = laborMinUsd + travelFeeUsd + priorityFeeUsd;
	const totalMaxUsd = laborMaxUsd !== null ? laborMaxUsd + travelFeeUsd + priorityFeeUsd : null;

	const totalDisplay =
		totalMaxUsd === null
			? `$${totalMinUsd}+ (plus hardware parts at cost)`
			: totalMaxUsd === totalMinUsd
				? `$${totalMinUsd}`
				: `$${totalMinUsd}–$${totalMaxUsd}`;

	return {
		eligible: true as const,
		business_name: CANONICAL_GBP.business_name,
		not_affiliated_with: CANONICAL_GBP.not_affiliated_with,
		service: {
			id: service.id,
			name: service.name,
			category: service.category,
			parts_policy: service.parts_policy,
		},
		breakdown: {
			currency: "USD",
			flat_rate_labor_min_usd: laborMinUsd,
			flat_rate_labor_max_usd: laborMaxUsd,
			travel_zone: isRemoteService
				? "Remote Encrypted Session ($0 travel fee)"
				: zipZone.zone_label,
			travel_fee_usd: travelFeeUsd,
			priority_dispatch,
			priority_fee_usd: priorityFeeUsd,
			estimated_total_min_usd: totalMinUsd,
			estimated_total_max_usd: totalMaxUsd,
			estimated_total_display: totalDisplay,
		},
		service_boundary: CANONICAL_GBP.service_boundary,
		next_steps: {
			mcp_tool: "check_irving_support_slots",
			booking_url: CANONICAL_GBP.booking_url,
			phone: CANONICAL_GBP.phone_display,
			sms: CANONICAL_GBP.sms_uri,
		},
	};
}

function getChicagoClock(now: Date = new Date()): { todayIso: string; currentHHMM: string } {
	const dateFmt = new Intl.DateTimeFormat("en-CA", {
		timeZone: CANONICAL_GBP.timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
	const timeFmt = new Intl.DateTimeFormat("en-GB", {
		timeZone: CANONICAL_GBP.timezone,
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
	return {
		todayIso: dateFmt.format(now),
		currentHHMM: timeFmt.format(now),
	};
}

function parseStrictIsoDate(
	iso: string,
): { year: number; month: number; day: number; utcMs: number } | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!m) return null;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	const dt = new Date(Date.UTC(year, month - 1, day));
	if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
		return null;
	}
	return { year, month, day, utcMs: dt.getTime() };
}

function formatIsoDateFromUtcMs(utcMs: number): string {
	const dt = new Date(utcMs);
	const y = dt.getUTCFullYear();
	const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
	const d = String(dt.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function formatSlot12Hour(militaryTime: string): string {
	const [hStr, mStr] = militaryTime.split(":");
	const h = Number(hStr);
	const ampm = h >= 12 ? "PM" : "AM";
	const h12 = h % 12 || 12;
	return `${h12}:${mStr} ${ampm} CT`;
}

interface BlackoutRow {
	blackout_date: string;
	is_closed: number;
	opens: string | null;
	closes: string | null;
	custom_slots_json: string | null;
	label: string;
}

export async function ensurePhase2Schema(db: D1Database): Promise<void> {
	if (bootstrappedDatabases.has(db)) return;

	await db.batch([
		db.prepare(
			`CREATE TABLE IF NOT EXISTS blackout_dates (
				blackout_date TEXT PRIMARY KEY,
				is_closed INTEGER NOT NULL DEFAULT 1 CHECK (is_closed IN (0, 1)),
				opens TEXT,
				closes TEXT,
				custom_slots_json TEXT,
				label TEXT NOT NULL,
				source TEXT NOT NULL DEFAULT 'GBP_VERIFIED',
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`,
		),
		db.prepare(
			`INSERT OR IGNORE INTO blackout_dates (blackout_date, is_closed, opens, closes, custom_slots_json, label, source)
			 VALUES
				('2026-12-24', 1, NULL, NULL, NULL, 'Christmas Eve (Closed)', 'GBP_VERIFIED'),
				('2026-12-25', 1, NULL, NULL, NULL, 'Christmas Day (Closed)', 'GBP_VERIFIED'),
				('2026-12-31', 1, NULL, NULL, NULL, 'New Year''s Eve (Closed)', 'GBP_VERIFIED'),
				('2027-01-01', 1, NULL, NULL, NULL, 'New Year''s Day (Closed)', 'GBP_VERIFIED'),
				('2027-01-18', 0, '18:30', '20:00', '["18:30","19:15","20:00"]', 'Martin Luther King Jr. Day (Evening appointments: 6:30 / 7:15 / 8:00 PM)', 'GBP_VERIFIED')`,
		),
		db.prepare(
			`CREATE TABLE IF NOT EXISTS mcp_booking_handles (
				booking_handle TEXT PRIMARY KEY,
				ticket_number TEXT NOT NULL UNIQUE,
				service_id TEXT NOT NULL,
				zip_code TEXT NOT NULL,
				preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'es')),
				priority_dispatch INTEGER NOT NULL DEFAULT 0 CHECK (priority_dispatch IN (0, 1)),
				estimated_min_usd INTEGER NOT NULL,
				estimated_max_usd INTEGER,
				travel_fee_usd INTEGER NOT NULL DEFAULT 0,
				priority_fee_usd INTEGER NOT NULL DEFAULT 0,
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP
			)`,
		),
		db.prepare(
			`CREATE TABLE IF NOT EXISTS mcp_rate_limits (
				rate_key TEXT PRIMARY KEY,
				window_start INTEGER NOT NULL,
				request_count INTEGER NOT NULL DEFAULT 1
			)`,
		),
	]);

	bootstrappedDatabases.add(db);
}

export async function checkIrvingSupportSlots(
	db: D1Database | undefined,
	input: {
		date_from: string;
		date_to: string;
		service_type: CanonicalServiceId;
	},
	options?: { now?: Date },
) {
	const parsed = z.object(CheckSlotsInputSchema).safeParse(input);
	if (!parsed.success) {
		return {
			ok: false as const,
			error_code: "VALIDATION_ERROR" as const,
			message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
		};
	}

	const { date_from, date_to, service_type } = parsed.data;
	const startParsed = parseStrictIsoDate(date_from);
	const endParsed = parseStrictIsoDate(date_to);
	if (!startParsed || !endParsed) {
		return {
			ok: false as const,
			error_code: "INVALID_CALENDAR_DATE" as const,
			message: "date_from and date_to must be valid calendar dates in YYYY-MM-DD format.",
		};
	}

	if (endParsed.utcMs < startParsed.utcMs) {
		return {
			ok: false as const,
			error_code: "INVALID_DATE_RANGE" as const,
			message: "date_to must be on or after date_from.",
		};
	}

	const diffDays = Math.round((endParsed.utcMs - startParsed.utcMs) / 86_400_000);
	if (diffDays > MAX_SLOT_QUERY_SPAN_DAYS) {
		return {
			ok: false as const,
			error_code: "DATE_RANGE_TOO_LARGE" as const,
			message: `Date range cannot exceed ${MAX_SLOT_QUERY_SPAN_DAYS} days. Please query a 14-day window or text ${CANONICAL_GBP.phone_display}.`,
		};
	}

	const { todayIso, currentHHMM } = getChicagoClock(options?.now);
	const service = getServiceById(service_type);

	// Seed default canonical holiday overrides first; overlay live D1 blackout_dates rows
	const blackoutMap = new Map<string, BlackoutRow>();
	for (const h of CANONICAL_GBP.holiday_schedule) {
		blackoutMap.set(h.date, {
			blackout_date: h.date,
			is_closed: h.closed ? 1 : 0,
			opens: h.opens,
			closes: h.closes,
			custom_slots_json: h.closed ? null : JSON.stringify(WEEKDAY_DEFAULT_SLOTS),
			label: h.label,
		});
	}

	const bookedByDate = new Map<string, Set<string>>();

	if (db) {
		await ensurePhase2Schema(db);

		const [blackoutRes, bookedRes] = await Promise.all([
			db
				.prepare(
					"SELECT blackout_date, is_closed, opens, closes, custom_slots_json, label FROM blackout_dates WHERE blackout_date >= ? AND blackout_date <= ?",
				)
				.bind(date_from, date_to)
				.all<BlackoutRow>(),
			db
				.prepare(
					"SELECT appointment_date, appointment_time FROM appointments WHERE appointment_date >= ? AND appointment_date <= ? AND status != 'CANCELLED'",
				)
				.bind(date_from, date_to)
				.all<{ appointment_date: string; appointment_time: string }>(),
		]);

		for (const row of blackoutRes.results ?? []) {
			blackoutMap.set(row.blackout_date, row);
		}
		for (const row of bookedRes.results ?? []) {
			if (!bookedByDate.has(row.appointment_date)) {
				bookedByDate.set(row.appointment_date, new Set());
			}
			bookedByDate.get(row.appointment_date)?.add(row.appointment_time);
		}
	}

	const days: Array<{
		date: string;
		day_of_week: string;
		available: boolean;
		reason?: string;
		slots: Array<{
			slot_id: string;
			date: string;
			time_24h: string;
			display_time: string;
			timezone: string;
		}>;
	}> = [];

	const allSlots: Array<{
		slot_id: string;
		date: string;
		time_24h: string;
		display_time: string;
		timezone: string;
	}> = [];

	const weekdayNames = [
		"Sunday",
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday",
	] as const;

	for (let d = 0; d <= diffDays; d++) {
		const dayUtcMs = startParsed.utcMs + d * 86_400_000;
		const dateIso = formatIsoDateFromUtcMs(dayUtcMs);
		const dt = new Date(dayUtcMs);
		const dow = dt.getUTCDay();
		const dayOfMonth = dt.getUTCDate();
		const dayName = weekdayNames[dow];

		if (dateIso < todayIso) {
			days.push({
				date: dateIso,
				day_of_week: dayName,
				available: false,
				reason: "Date has already passed in America/Chicago.",
				slots: [],
			});
			continue;
		}

		const blackout = blackoutMap.get(dateIso);
		if (blackout && Number(blackout.is_closed) === 1) {
			days.push({
				date: dateIso,
				day_of_week: dayName,
				available: false,
				reason: blackout.label,
				slots: [],
			});
			continue;
		}

		let candidateTimes: string[] = [];
		let closedReason: string | undefined;

		if (blackout && Number(blackout.is_closed) === 0 && blackout.custom_slots_json) {
			try {
				const parsedCustom = JSON.parse(blackout.custom_slots_json);
				if (Array.isArray(parsedCustom)) {
					candidateTimes = parsedCustom.filter((s): s is string => typeof s === "string");
				}
			} catch {
				candidateTimes = [...WEEKDAY_DEFAULT_SLOTS];
			}
		} else if (dow === 4) {
			closedReason = "Thursday evenings reserved for family.";
		} else {
			const weekendNumber = Math.ceil(dayOfMonth / 7);
			const isReservedFamilyWeekend =
				(dow === 0 || dow === 6) &&
				(weekendNumber === 1 || weekendNumber === 3 || weekendNumber === 5);

			if (isReservedFamilyWeekend) {
				closedReason = "Weekend unavailable.";
			} else if (dow >= 1 && dow <= 5) {
				candidateTimes = [...WEEKDAY_DEFAULT_SLOTS];
			} else {
				candidateTimes = [...WEEKEND_DEFAULT_SLOTS];
			}
		}

		if (closedReason) {
			days.push({
				date: dateIso,
				day_of_week: dayName,
				available: false,
				reason: closedReason,
				slots: [],
			});
			continue;
		}

		const bookedSet = bookedByDate.get(dateIso) ?? new Set<string>();
		const freeTimes = candidateTimes.filter((slotTime) => {
			if (bookedSet.has(slotTime)) return false;
			if (dateIso === todayIso && slotTime <= currentHHMM) return false;
			return true;
		});

		const concreteSlots = freeTimes.map((time24h) => ({
			slot_id: `IRV-${dateIso}T${time24h}`,
			date: dateIso,
			time_24h: time24h,
			display_time: formatSlot12Hour(time24h),
			timezone: CANONICAL_GBP.timezone,
		}));

		for (const slot of concreteSlots) {
			allSlots.push(slot);
		}

		days.push({
			date: dateIso,
			day_of_week: dayName,
			available: concreteSlots.length > 0,
			...(concreteSlots.length === 0
				? { reason: "All dispatch slots booked for this date." }
				: {}),
			slots: concreteSlots,
		});
	}

	return {
		ok: true as const,
		business_name: CANONICAL_GBP.business_name,
		timezone: CANONICAL_GBP.timezone,
		gbp_regular_hours: CANONICAL_GBP.regular_hours_summary,
		service: {
			id: service.id,
			name: service.name,
		},
		date_from,
		date_to,
		available_slot_count: allSlots.length,
		slots: allSlots,
		days,
		direct_contact_fallback: {
			phone: CANONICAL_GBP.phone_display,
			tel_uri: CANONICAL_GBP.tel_uri,
			sms_uri: CANONICAL_GBP.sms_uri,
			booking_url: CANONICAL_GBP.booking_url,
			note: `Need an urgent or custom window? Call or text ${CANONICAL_GBP.phone_display} (EN/ES).`,
		},
	};
}

function assertWebCrypto(): Crypto {
	const webCrypto = typeof crypto !== "undefined" ? crypto : undefined;
	if (!webCrypto || typeof webCrypto.getRandomValues !== "function") {
		throw new Error("Web Crypto CSPRNG unavailable in runtime");
	}
	return webCrypto;
}

export function generateCryptoTicketNumber(): string {
	const cryptoApi = assertWebCrypto();
	const buf = new Uint32Array(1);
	// Rejection-sample [0, 900000 * floor(2^32 / 900000)) for uniform 6-digit APT-XXXXXX code
	const range = 900_000;
	const maxUnbiased = Math.floor(0x1_0000_0000 / range) * range;
	let rand = 0;
	do {
		cryptoApi.getRandomValues(buf);
		rand = buf[0];
	} while (rand >= maxUnbiased);
	return `APT-${100_000 + (rand % range)}`;
}

export function generateOpaqueBookingHandle(): string {
	const cryptoApi = assertWebCrypto();
	const bytes = new Uint8Array(16);
	cryptoApi.getRandomValues(bytes);
	let hex = "";
	for (const b of bytes) {
		hex += b.toString(16).padStart(2, "0");
	}
	return `bh_${hex}`;
}

export async function hashRateLimitSubject(rawIp: string, bucket: string): Promise<string> {
	const cryptoApi = assertWebCrypto();
	const data = new TextEncoder().encode(`daca-mcp-rl:${bucket}:${rawIp}`);
	const digest = await cryptoApi.subtle.digest("SHA-256", data);
	const bytes = new Uint8Array(digest).slice(0, 16);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function enforceD1RateLimit(
	db: D1Database,
	clientIp: string,
	bucket: string,
	maxRequests: number = BOOKING_RATE_LIMIT_MAX,
	windowSeconds: number = BOOKING_RATE_LIMIT_WINDOW_SEC,
	nowEpochSec: number = Math.floor(Date.now() / 1000),
): Promise<{ allowed: boolean; retryAfterSec: number }> {
	await ensurePhase2Schema(db);
	const rateKey = await hashRateLimitSubject(clientIp || "anonymous", bucket);
	const existing = await db
		.prepare("SELECT window_start, request_count FROM mcp_rate_limits WHERE rate_key = ?")
		.bind(rateKey)
		.first<{ window_start: number; request_count: number }>();

	if (!existing || nowEpochSec - existing.window_start >= windowSeconds) {
		await db
			.prepare(
				"INSERT INTO mcp_rate_limits (rate_key, window_start, request_count) VALUES (?, ?, 1) ON CONFLICT(rate_key) DO UPDATE SET window_start = excluded.window_start, request_count = 1",
			)
			.bind(rateKey, nowEpochSec)
			.run();
		return { allowed: true, retryAfterSec: 0 };
	}

	if (existing.request_count >= maxRequests) {
		const retryAfterSec = Math.max(1, windowSeconds - (nowEpochSec - existing.window_start));
		return { allowed: false, retryAfterSec };
	}

	await db
		.prepare("UPDATE mcp_rate_limits SET request_count = request_count + 1 WHERE rate_key = ?")
		.bind(rateKey)
		.run();
	return { allowed: true, retryAfterSec: 0 };
}

function parseCustomerContact(raw: string): {
	valid: boolean;
	phoneForDb: string;
	emailForDb: string;
} {
	const trimmed = raw.trim();
	const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
	if (isEmail) {
		return {
			valid: true,
			phoneForDb: `EMAIL:${trimmed.toLowerCase()}`,
			emailForDb: trimmed.toLowerCase(),
		};
	}
	const digits = trimmed.replace(/\D/g, "");
	if (digits.length >= 10 && digits.length <= 15 && /^[0-9+().\-\s]+$/.test(trimmed)) {
		return {
			valid: true,
			phoneForDb: trimmed,
			emailForDb: "",
		};
	}
	return { valid: false, phoneForDb: "", emailForDb: "" };
}

export async function dispatchCalendarWebhook(
	webhookUrl: string,
	payload: {
		ticket: string;
		name: string;
		phone: string;
		service: string;
		device: string;
		issue: string;
		date: string;
		time: string;
		address: string;
	},
): Promise<void> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
	try {
		await fetch(webhookUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
			signal: controller.signal,
		});
	} finally {
		clearTimeout(timer);
	}
}

export async function createBookingRequest(
	deps: {
		db: D1Database | undefined;
		calendarWebhookUrl?: string;
		clientIp?: string;
		waitUntil?: (promise: Promise<unknown>) => void;
		now?: Date;
	},
	input: {
		slot_id: string;
		service_type: CanonicalServiceId;
		customer_name: string;
		customer_phone_or_email: string;
		zip_code: string;
		issue_summary: string;
		preferred_language: "en" | "es";
		priority_dispatch: boolean;
	},
) {
	const parsed = z.object(CreateBookingInputSchema).safeParse(input);
	if (!parsed.success) {
		return {
			created: false as const,
			error_code: "VALIDATION_ERROR" as const,
			message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
		};
	}

	const {
		slot_id,
		service_type,
		customer_name,
		customer_phone_or_email,
		zip_code,
		issue_summary,
		preferred_language,
		priority_dispatch,
	} = parsed.data;

	const contact = parseCustomerContact(customer_phone_or_email);
	if (!contact.valid) {
		return {
			created: false as const,
			error_code: "INVALID_CONTACT_FORMAT" as const,
			message:
				"customer_phone_or_email must be a valid 10–15 digit phone number or a valid email address.",
		};
	}

	// 1. Server-side entity & service boundary re-validation
	const boundary = detectBoundaryViolation(issue_summary, customer_name, customer_phone_or_email);
	if (boundary) {
		return {
			created: false as const,
			...boundary,
		};
	}

	// 2. Server-side quote & ZIP travel zone re-validation
	const quote = estimateIrvingRepairQuote({
		service_type,
		zip_code,
		priority_dispatch,
		issue_description: issue_summary,
	});
	if (!quote.eligible) {
		return {
			created: false as const,
			...quote,
		};
	}

	if (!deps.db) {
		return {
			created: false as const,
			error_code: "DATABASE_UNAVAILABLE" as const,
			message: `Live booking hold storage is temporarily unavailable. Please call or text ${CANONICAL_GBP.phone_display}.`,
		};
	}

	// 3. Per-IP rate limiting (SHA-256 hashed IP in D1 — zero raw IP persistence)
	const nowDate = deps.now ?? new Date();
	const rl = await enforceD1RateLimit(
		deps.db,
		deps.clientIp ?? "anonymous",
		"create_booking",
		BOOKING_RATE_LIMIT_MAX,
		BOOKING_RATE_LIMIT_WINDOW_SEC,
		Math.floor(nowDate.getTime() / 1000),
	);
	if (!rl.allowed) {
		return {
			created: false as const,
			error_code: "RATE_LIMITED" as const,
			retry_after_seconds: rl.retryAfterSec,
			message: `Too many booking requests from this network. Please retry in ${rl.retryAfterSec} seconds or call/text ${CANONICAL_GBP.phone_display}.`,
		};
	}

	// 4. Server-side slot_id re-validation against live D1 + blackout_dates + 14-day window
	const slotMatch = /^IRV-(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(slot_id);
	if (!slotMatch) {
		return {
			created: false as const,
			error_code: "INVALID_SLOT_ID" as const,
			message: "Invalid slot_id format.",
		};
	}
	const [, slotDate, slotTime] = slotMatch;
	const { todayIso } = getChicagoClock(nowDate);
	const todayParsed = parseStrictIsoDate(todayIso);
	const slotDateParsed = parseStrictIsoDate(slotDate);
	if (!todayParsed || !slotDateParsed) {
		return {
			created: false as const,
			error_code: "INVALID_SLOT_DATE" as const,
			message: "slot_id contains an invalid calendar date.",
		};
	}

	const daysAhead = Math.round((slotDateParsed.utcMs - todayParsed.utcMs) / 86_400_000);
	if (daysAhead < 0 || daysAhead > MAX_SLOT_QUERY_SPAN_DAYS) {
		return {
			created: false as const,
			error_code: "SLOT_OUTSIDE_BOOKING_WINDOW" as const,
			message: `Bookings via MCP must be within 0–${MAX_SLOT_QUERY_SPAN_DAYS} days of today (${todayIso} America/Chicago).`,
		};
	}

	const liveAvailability = await checkIrvingSupportSlots(
		deps.db,
		{ date_from: slotDate, date_to: slotDate, service_type },
		{ now: nowDate },
	);
	if (!liveAvailability.ok) {
		return {
			created: false as const,
			error_code: liveAvailability.error_code,
			message: liveAvailability.message,
		};
	}

	const matchedSlot = liveAvailability.slots.find((s) => s.slot_id === slot_id);
	if (!matchedSlot) {
		const dayInfo = liveAvailability.days[0];
		return {
			created: false as const,
			error_code: "SLOT_UNAVAILABLE" as const,
			message:
				dayInfo?.reason ??
				`Requested slot ${slot_id} is no longer available. Run check_irving_support_slots for open windows.`,
			direct_contact_fallback: liveAvailability.direct_contact_fallback,
		};
	}

	// 5. Upsert client in `clients` & insert `PENDING` hold in `appointments` + opaque `booking_handle`
	const service = getServiceById(service_type);
	const sanitizedName = customer_name.replace(/[\r\n\t]+/g, " ").trim();
	const sanitizedIssue = issue_summary.replace(/\r\n/g, "\n").trim();
	const addressTag = `ZIP ${zip_code} (Irving/DFW MCP Hold)`;
	const deviceTag = `MCP Hold (${preferred_language.toUpperCase()})${priority_dispatch ? " [PRIORITY]" : ""}`;

	let existingClient = await deps.db
		.prepare("SELECT id FROM clients WHERE phone = ?")
		.bind(contact.phoneForDb)
		.first<{ id: number }>();

	if (!existingClient && contact.emailForDb) {
		existingClient = await deps.db
			.prepare("SELECT id FROM clients WHERE email = ?")
			.bind(contact.emailForDb)
			.first<{ id: number }>();
	}

	let clientId: number;
	if (existingClient) {
		clientId = existingClient.id;
	} else {
		const insertedClient = await deps.db
			.prepare(
				"INSERT INTO clients (name, phone, email, address) VALUES (?, ?, ?, ?) RETURNING id",
			)
			.bind(sanitizedName, contact.phoneForDb, contact.emailForDb, addressTag)
			.first<{ id: number }>();
		if (!insertedClient) {
			throw new Error("Failed to create client record in D1");
		}
		clientId = insertedClient.id;
	}

	// Final race-condition double-check right before inserting appointment
	const raceCheck = await deps.db
		.prepare(
			"SELECT id FROM appointments WHERE appointment_date = ? AND appointment_time = ? AND status != 'CANCELLED' LIMIT 1",
		)
		.bind(slotDate, slotTime)
		.first<{ id: number }>();
	if (raceCheck) {
		return {
			created: false as const,
			error_code: "SLOT_UNAVAILABLE" as const,
			message: `Slot ${slot_id} was just claimed. Please query check_irving_support_slots for another time.`,
		};
	}

	const ticketNumber = generateCryptoTicketNumber();
	const bookingHandle = generateOpaqueBookingHandle();
	const notesSummary = `MCP_PENDING_HOLD | lang=${preferred_language} | zip=${zip_code} | priority=${priority_dispatch}`;

	await deps.db.batch([
		deps.db
			.prepare(
				`INSERT INTO appointments
				 (ticket_number, client_id, service_type, device_model, issue_description, appointment_date, appointment_time, status, quote_amount, notes)
				 VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
			)
			.bind(
				ticketNumber,
				clientId,
				service.name,
				deviceTag,
				sanitizedIssue,
				slotDate,
				slotTime,
				quote.breakdown.estimated_total_min_usd,
				notesSummary,
			),
		deps.db
			.prepare(
				`INSERT INTO mcp_booking_handles
				 (booking_handle, ticket_number, service_id, zip_code, preferred_language, priority_dispatch, estimated_min_usd, estimated_max_usd, travel_fee_usd, priority_fee_usd)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				bookingHandle,
				ticketNumber,
				service.id,
				zip_code,
				preferred_language,
				priority_dispatch ? 1 : 0,
				quote.breakdown.estimated_total_min_usd,
				quote.breakdown.estimated_total_max_usd,
				quote.breakdown.travel_fee_usd,
				quote.breakdown.priority_fee_usd,
			),
	]);

	// 6. Fire existing Google Apps Script Calendar webhook using exact production JSON payload
	if (deps.calendarWebhookUrl) {
		const webhookTask = dispatchCalendarWebhook(deps.calendarWebhookUrl, {
			ticket: ticketNumber,
			name: sanitizedName,
			phone: customer_phone_or_email.trim(),
			service: `[PENDING MCP] ${service.name}`,
			device: deviceTag,
			issue: sanitizedIssue,
			date: slotDate,
			time: slotTime,
			address: addressTag,
		}).catch(() => {
			// Zero customer PII in error logs
			console.error("Calendar webhook dispatch failed for MCP hold");
		});

		if (deps.waitUntil) {
			deps.waitUntil(webhookTask);
		} else {
			await webhookTask;
		}
	}

	const confirmationMessage =
		preferred_language === "es"
			? `Solicitud de cita registrada en estado pendiente para ${slotDate} a las ${matchedSlot.display_time}. Hugo confirmará por mensaje o correo desde ${CANONICAL_GBP.phone_display}.`
			: `Pending booking hold created for ${slotDate} at ${matchedSlot.display_time}. Hugo will confirm shortly via text/email or you can reach ${CANONICAL_GBP.phone_display} directly.`;

	return {
		created: true as const,
		booking_handle: bookingHandle,
		status: "pending" as const,
		business_name: CANONICAL_GBP.business_name,
		time_window: {
			slot_id,
			date: slotDate,
			time_24h: slotTime,
			display_time: matchedSlot.display_time,
			timezone: CANONICAL_GBP.timezone,
		},
		service_summary: {
			service_id: service.id,
			service_name: service.name,
			preferred_language,
			priority_dispatch,
			estimated_total_display: quote.breakdown.estimated_total_display,
		},
		confirmation_message: confirmationMessage,
		status_lookup_tool: "check_booking_status",
		direct_contact: {
			phone: CANONICAL_GBP.phone_display,
			sms: CANONICAL_GBP.sms_uri,
		},
	};
}

function normalizePublicStatus(dbStatus: string): {
	status: "pending" | "scheduled" | "in_progress" | "completed" | "cancelled";
	status_label: string;
} {
	switch ((dbStatus || "").toUpperCase()) {
		case "PENDING":
			return {
				status: "pending",
				status_label: "Pending technician confirmation",
			};
		case "SCHEDULED":
			return {
				status: "scheduled",
				status_label: "Confirmed & scheduled",
			};
		case "IN_PROGRESS":
			return {
				status: "in_progress",
				status_label: "Technician actively working on job",
			};
		case "COMPLETED":
			return {
				status: "completed",
				status_label: "Service completed",
			};
		case "CANCELLED":
			return {
				status: "cancelled",
				status_label: "Booking cancelled",
			};
		default:
			return {
				status: "pending",
				status_label: "Pending review",
			};
	}
}

export async function checkBookingStatus(
	db: D1Database | undefined,
	input: { booking_handle: string },
) {
	const parsed = z.object(CheckBookingStatusInputSchema).safeParse(input);
	if (!parsed.success) {
		return {
			found: false as const,
			error_code: "INVALID_BOOKING_HANDLE" as const,
			message:
				"Invalid booking_handle format. Pass the opaque bh_<32-hex> handle returned by create_booking_request.",
		};
	}

	if (!db) {
		return {
			found: false as const,
			error_code: "DATABASE_UNAVAILABLE" as const,
			message: `Status lookup temporarily unavailable. Please call or text ${CANONICAL_GBP.phone_display}.`,
		};
	}

	await ensurePhase2Schema(db);

	// Strictly select ONLY non-PII columns — never select client_id, name, phone, email, address, issue_description, notes, or sequential id
	const row = await db
		.prepare(
			`SELECT
				h.booking_handle,
				h.service_id,
				h.preferred_language,
				h.priority_dispatch,
				h.estimated_min_usd,
				h.estimated_max_usd,
				a.service_type,
				a.appointment_date,
				a.appointment_time,
				a.status
			 FROM mcp_booking_handles h
			 INNER JOIN appointments a ON a.ticket_number = h.ticket_number
			 WHERE h.booking_handle = ?
			 LIMIT 1`,
		)
		.bind(parsed.data.booking_handle)
		.first<{
			booking_handle: string;
			service_id: string;
			preferred_language: "en" | "es";
			priority_dispatch: number;
			estimated_min_usd: number;
			estimated_max_usd: number | null;
			service_type: string;
			appointment_date: string;
			appointment_time: string;
			status: string;
		}>();

	if (!row) {
		return {
			found: false as const,
			error_code: "BOOKING_NOT_FOUND" as const,
			message:
				"No booking matched that handle. Verify the handle or call/text (972) 445-7413 for assistance.",
		};
	}

	const normalized = normalizePublicStatus(row.status);
	const estimatedDisplay =
		row.estimated_max_usd === null
			? `$${row.estimated_min_usd}+ (parts at cost)`
			: row.estimated_max_usd === row.estimated_min_usd
				? `$${row.estimated_min_usd}`
				: `$${row.estimated_min_usd}–$${row.estimated_max_usd}`;

	return {
		found: true as const,
		booking_handle: row.booking_handle,
		status: normalized.status,
		status_label: normalized.status_label,
		time_window: {
			date: row.appointment_date,
			time_24h: row.appointment_time,
			display_time: formatSlot12Hour(row.appointment_time),
			timezone: CANONICAL_GBP.timezone,
		},
		service_summary: {
			service_id: row.service_id,
			service_name: row.service_type,
			preferred_language: row.preferred_language,
			priority_dispatch: Boolean(row.priority_dispatch),
			estimated_total_display: estimatedDisplay,
		},
		support_contact: {
			business_name: CANONICAL_GBP.business_name,
			phone: CANONICAL_GBP.phone_display,
			sms: CANONICAL_GBP.sms_uri,
		},
	};
}
