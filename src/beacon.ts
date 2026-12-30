/**
 * daca.me — Privacy-First `/api/beacon` Edge Hit Counter
 *
 * Zero cookies, zero IP storage, zero fingerprinting, zero PII.
 * Aggregates daily counts into `daca-crm` D1 (`hits` table) via `ctx.waitUntil(...)`.
 */

const ALLOWED_ORIGIN = "https://daca.me";
const MAX_BODY_BYTES = 4096;
const MAX_PAGE_LENGTH = 120;
const MAX_EVENT_LENGTH = 40;
const MAX_HOST_LENGTH = 120;

const EVENT_PATTERN = /^[a-z0-9_-]+$/;
const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const IPV4_LITERAL_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const CANONICAL_AI_BOTS = [
	"GPTBot",
	"ChatGPT-User",
	"OAI-SearchBot",
	"ClaudeBot",
	"PerplexityBot",
	"Google-Extended",
	"Applebot-Extended",
	"Bytespider",
	"Gemini",
	"Meta-ExternalAgent",
] as const;

const AI_BOT_REGEX = new RegExp(`(${CANONICAL_AI_BOTS.join("|")})`, "i");
const AI_BOT_LOOKUP = new Map<string, string>(
	CANONICAL_AI_BOTS.map((name) => [name.toLowerCase(), name]),
);

const UPSERT_HIT_SQL = `INSERT INTO hits (day, page, event, ref_host, bot, count)
VALUES (?, ?, ?, ?, ?, 1)
ON CONFLICT (day, page, event, ref_host, bot)
DO UPDATE SET count = count + 1`;

export interface BeaconEnv {
	DB?: D1Database;
}

export interface BeaconOptions {
	now?: Date;
}

function buildBeaconHeaders(extraHeaders: Record<string, string> = {}): Headers {
	return new Headers({
		"Access-Control-Allow-Origin": ALLOWED_ORIGIN,
		"Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type",
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer",
		...extraHeaders,
	});
}

function stripControlChars(input: string): string {
	let out = "";
	for (let i = 0; i < input.length; i++) {
		const code = input.charCodeAt(i);
		if (code > 0x1f && code !== 0x7f) {
			out += input[i];
		}
	}
	return out;
}

export function sanitizeBeaconPage(rawPage: unknown): string {
	if (typeof rawPage !== "string") return "/";
	let cleaned = stripControlChars(rawPage).trim();
	if (!cleaned) return "/";

	if (/^https?:\/\//i.test(cleaned)) {
		try {
			cleaned = new URL(cleaned).pathname || "/";
		} catch {
			return "/";
		}
	}

	const queryIdx = cleaned.indexOf("?");
	if (queryIdx !== -1) cleaned = cleaned.slice(0, queryIdx);
	const hashIdx = cleaned.indexOf("#");
	if (hashIdx !== -1) cleaned = cleaned.slice(0, hashIdx);

	cleaned = cleaned.trim();
	if (!cleaned) return "/";
	if (!cleaned.startsWith("/")) {
		cleaned = `/${cleaned}`;
	}

	return cleaned.slice(0, MAX_PAGE_LENGTH);
}

export function sanitizeBeaconEvent(rawEvent: unknown): string {
	if (typeof rawEvent !== "string") return "pageview";
	const candidate = stripControlChars(rawEvent).trim().slice(0, MAX_EVENT_LENGTH);
	if (!candidate || !EVENT_PATTERN.test(candidate)) {
		return "pageview";
	}
	return candidate;
}

export function sanitizeBeaconRefHost(rawRef: unknown): string {
	if (typeof rawRef !== "string") return "direct";
	const cleaned = stripControlChars(rawRef).trim();
	if (!cleaned || cleaned.toLowerCase() === "direct") return "direct";

	let hostname = "";
	try {
		if (cleaned.includes("://")) {
			const parsed = new URL(cleaned);
			if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
				return "direct";
			}
			hostname = parsed.hostname;
		} else if (!cleaned.startsWith("/") && !cleaned.startsWith(".") && !/\s/.test(cleaned)) {
			hostname = new URL(`https://${cleaned}`).hostname;
		} else {
			return "direct";
		}
	} catch {
		return "direct";
	}

	const normalized = hostname.toLowerCase().replace(/\.+$/, "");
	if (
		!normalized ||
		normalized.length > MAX_HOST_LENGTH ||
		IPV4_LITERAL_PATTERN.test(normalized) ||
		normalized.includes(":") ||
		!HOSTNAME_PATTERN.test(normalized)
	) {
		return "direct";
	}

	return normalized;
}

export function classifyBeaconBot(userAgentHeader: string | null): string {
	if (!userAgentHeader) return "human";
	const match = AI_BOT_REGEX.exec(userAgentHeader);
	if (!match) return "human";
	return AI_BOT_LOOKUP.get(match[1].toLowerCase()) ?? "human";
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
	const contentLength = request.headers.get("Content-Length");
	if (contentLength !== null) {
		const declared = Number(contentLength);
		if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
			return null;
		}
	}

	if (!request.body) return "";

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (value) {
				total += value.byteLength;
				if (total > maxBytes) {
					await reader.cancel().catch(() => {});
					return null;
				}
				chunks.push(value);
			}
		}
	} catch {
		return null;
	}

	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(merged);
}

export async function handleBeaconRequest(
	request: Request,
	env: BeaconEnv = {},
	ctx?: Pick<ExecutionContext, "waitUntil">,
	options: BeaconOptions = {},
): Promise<Response> {
	const method = (request.method || "GET").toUpperCase();

	if (method === "OPTIONS") {
		return new Response(null, {
			status: 204,
			headers: buildBeaconHeaders({ Allow: "POST, OPTIONS" }),
		});
	}

	if (method !== "POST") {
		return new Response(
			method === "HEAD" ? null : JSON.stringify({ error: "Method not allowed" }),
			{
				status: 405,
				headers: buildBeaconHeaders({
					Allow: "POST, OPTIONS",
					"Content-Type": "application/json; charset=utf-8",
				}),
			},
		);
	}

	const rawText = await readBoundedText(request, MAX_BODY_BYTES);
	if (rawText === null || rawText.trim().length === 0) {
		return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
			status: 400,
			headers: buildBeaconHeaders({
				"Content-Type": "application/json; charset=utf-8",
			}),
		});
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(rawText);
	} catch {
		return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
			status: 400,
			headers: buildBeaconHeaders({
				"Content-Type": "application/json; charset=utf-8",
			}),
		});
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
			status: 400,
			headers: buildBeaconHeaders({
				"Content-Type": "application/json; charset=utf-8",
			}),
		});
	}

	const body = parsed as Record<string, unknown>;
	const day = (options.now ?? new Date()).toISOString().slice(0, 10);
	const page = sanitizeBeaconPage(body.page);
	const event = sanitizeBeaconEvent(body.event);
	const refHost = sanitizeBeaconRefHost(body.ref);
	const bot = classifyBeaconBot(request.headers.get("User-Agent"));

	if (bot !== "human") {
		console.log(
			JSON.stringify({
				type: "beacon_ai_hit",
				day,
				page,
				event,
				ref_host: refHost,
				bot,
			}),
		);
	}

	if (env?.DB && typeof env.DB.prepare === "function") {
		const upsertPromise = env.DB.prepare(UPSERT_HIT_SQL)
			.bind(day, page, event, refHost, bot)
			.run()
			.catch((err: unknown) => {
				console.error(
					JSON.stringify({
						type: "beacon_d1_error",
						error: err instanceof Error ? err.message : "unknown",
					}),
				);
			});

		if (ctx && typeof ctx.waitUntil === "function") {
			ctx.waitUntil(upsertPromise);
		} else {
			await upsertPromise;
		}
	}

	return new Response(null, {
		status: 204,
		headers: buildBeaconHeaders(),
	});
}
