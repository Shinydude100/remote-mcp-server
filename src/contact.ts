/**
 * daca.me — Cloudflare Worker `/api/contact` B2B Consulting & Hiring Intake
 * Consolidated into `remote-mcp-server` reusing the `daca-crm` D1 binding (`env.DB`).
 */

const VALID_INQUIRY_TYPES = new Set([
	"enterprise_network",
	"workstation_ai_build",
	"cloudflare_mcp",
	"leadership_hiring",
	"general_consulting",
]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_CHAR_PATTERN = /[\r\n\0]/;

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const rateLimitStore = new Map<string, number[]>();

export interface ContactEnv {
	DB?: D1Database;
}

function buildSecurityHeaders(extraHeaders: Record<string, string> = {}): Headers {
	return new Headers({
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Accept",
		"Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options": "DENY",
		"Referrer-Policy": "no-referrer",
		"Cross-Origin-Opener-Policy": "same-origin",
		"Cache-Control": "no-store",
		...extraHeaders,
	});
}

function jsonResponse(
	payload: Record<string, unknown>,
	status = 200,
	extraHeaders: Record<string, string> = {},
): Response {
	const headers = buildSecurityHeaders({
		"Content-Type": "application/json; charset=utf-8",
		...extraHeaders,
	});
	return new Response(JSON.stringify(payload), { status, headers });
}

function generateSecureUuid(): string {
	const cryptoObj = typeof crypto !== "undefined" ? crypto : undefined;
	if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
		return cryptoObj.randomUUID();
	}
	if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
		const bytes = new Uint8Array(16);
		cryptoObj.getRandomValues(bytes);
		bytes[6] = (bytes[6] & 0x0f) | 0x40;
		bytes[8] = (bytes[8] & 0x3f) | 0x80;
		const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
		return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
	}
	throw new Error("Secure Web Crypto provider is unavailable");
}

function generateTicketId(): string {
	const compact = generateSecureUuid().replace(/-/g, "").slice(0, 8).toUpperCase();
	return `INQ-${compact}`;
}

function getClientIp(request: Request): string {
	const cfIp = request.headers.get("CF-Connecting-IP");
	if (cfIp && cfIp.trim()) return cfIp.trim();

	const xff = request.headers.get("X-Forwarded-For");
	if (xff && xff.trim()) {
		return xff.split(",")[0].trim() || "anonymous";
	}
	return "anonymous";
}

async function hashClientIp(ip: string): Promise<string> {
	if (!ip || ip === "anonymous") return "anonymous";
	const cryptoObj = typeof crypto !== "undefined" ? crypto : undefined;
	if (
		cryptoObj &&
		cryptoObj.subtle &&
		typeof cryptoObj.subtle.digest === "function" &&
		typeof TextEncoder === "function"
	) {
		try {
			const digest = await cryptoObj.subtle.digest("SHA-256", new TextEncoder().encode(ip));
			return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
				b.toString(16).padStart(2, "0"),
			).join("");
		} catch {
			return "redacted";
		}
	}
	return "redacted";
}

function isRateLimited(ip: string, now = Date.now()): boolean {
	if (rateLimitStore.size > 1024) {
		for (const [key, timestamps] of rateLimitStore.entries()) {
			const recent = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
			if (recent.length === 0) {
				rateLimitStore.delete(key);
			} else {
				rateLimitStore.set(key, recent);
			}
		}
	}

	const history = rateLimitStore.get(ip) ?? [];
	const activeWindow = history.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
	if (activeWindow.length >= RATE_LIMIT_MAX_REQUESTS) {
		rateLimitStore.set(ip, activeWindow);
		return true;
	}
	activeWindow.push(now);
	rateLimitStore.set(ip, activeWindow);
	return false;
}

export function resetContactRateLimitStore(): void {
	rateLimitStore.clear();
}

interface SanitizedContactPayload {
	name: string;
	email: string;
	organization: string;
	inquiry_type: string;
	message: string;
}

interface ValidationResult {
	valid: boolean;
	fields: string[];
	sanitized: SanitizedContactPayload;
}

function validateContactPayload(body: Record<string, unknown>): ValidationResult {
	const fields: string[] = [];

	const rawName = typeof body.name === "string" ? body.name.trim() : "";
	if (rawName.length < 2 || rawName.length > 120 || CONTROL_CHAR_PATTERN.test(rawName)) {
		fields.push("name");
	}

	const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
	if (
		rawEmail.length === 0 ||
		rawEmail.length > 254 ||
		CONTROL_CHAR_PATTERN.test(rawEmail) ||
		!EMAIL_PATTERN.test(rawEmail)
	) {
		fields.push("email");
	}

	let organization = "";
	if (body.organization !== undefined && body.organization !== null) {
		if (typeof body.organization !== "string") {
			fields.push("organization");
		} else {
			organization = body.organization.trim();
			if (organization.length > 160 || CONTROL_CHAR_PATTERN.test(organization)) {
				fields.push("organization");
			}
		}
	}

	const inquiryType = typeof body.inquiry_type === "string" ? body.inquiry_type.trim() : "";
	if (!VALID_INQUIRY_TYPES.has(inquiryType)) {
		fields.push("inquiry_type");
	}

	const message = typeof body.message === "string" ? body.message.trim() : "";
	if (message.length < 10 || message.length > 4000) {
		fields.push("message");
	}

	return {
		valid: fields.length === 0,
		fields,
		sanitized: {
			name: rawName,
			email: rawEmail.toLowerCase(),
			organization,
			inquiry_type: inquiryType,
			message,
		},
	};
}

export async function handleContactRequest(
	request: Request,
	env: ContactEnv = {},
): Promise<Response> {
	const method = (request.method || "GET").toUpperCase();

	if (method === "OPTIONS") {
		const headers = buildSecurityHeaders({
			Allow: "POST, OPTIONS",
		});
		return new Response(null, { status: 204, headers });
	}

	if (method !== "POST") {
		return jsonResponse({ success: false, error: "Method not allowed" }, 405, {
			Allow: "POST, OPTIONS",
		});
	}

	const clientIp = getClientIp(request);
	if (isRateLimited(clientIp)) {
		return jsonResponse(
			{ success: false, error: "Rate limit exceeded. Please try again shortly." },
			429,
			{ "Retry-After": "60" },
		);
	}

	let parsed: unknown;
	try {
		parsed = await request.json();
	} catch {
		return jsonResponse(
			{ success: false, error: "Invalid JSON request body", fields: [] },
			400,
		);
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return jsonResponse(
			{ success: false, error: "Request payload must be a JSON object", fields: [] },
			400,
		);
	}

	const body = parsed as Record<string, unknown>;

	// Silent anti-spam honeypot trap: return 200 OK without touching D1
	if (
		body.website !== undefined &&
		body.website !== null &&
		String(body.website).trim().length > 0
	) {
		const decoyTicket = generateTicketId();
		return jsonResponse({ success: true, ticket: decoyTicket, status: "received" }, 200);
	}

	const validation = validateContactPayload(body);
	if (!validation.valid) {
		return jsonResponse(
			{
				success: false,
				error: `Invalid or missing inquiry fields: ${validation.fields.join(", ")}`,
				fields: validation.fields,
			},
			400,
		);
	}

	if (!env.DB || typeof env.DB.prepare !== "function") {
		return jsonResponse({ success: false, error: "Inquiry datastore unavailable" }, 503);
	}

	const ticket = generateTicketId();
	const createdAt = new Date().toISOString();
	const ipHash = await hashClientIp(clientIp);
	const userAgent = (request.headers.get("User-Agent") ?? "").slice(0, 256);

	try {
		const stmt = env.DB.prepare(
			`INSERT INTO contact_inquiries (
				ticket_number,
				client_name,
				client_email,
				organization,
				inquiry_type,
				message,
				ip_hash,
				user_agent,
				status,
				created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		);
		await stmt
			.bind(
				ticket,
				validation.sanitized.name,
				validation.sanitized.email,
				validation.sanitized.organization,
				validation.sanitized.inquiry_type,
				validation.sanitized.message,
				ipHash,
				userAgent,
				"new",
				createdAt,
			)
			.run();
	} catch {
		return jsonResponse({ success: false, error: "Inquiry datastore unavailable" }, 503);
	}

	return jsonResponse(
		{
			success: true,
			ticket,
			status: "received",
		},
		201,
	);
}
