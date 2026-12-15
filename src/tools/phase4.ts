import { z } from "zod";
import {
	CANONICAL_CASE_STUDIES,
	CANONICAL_CONSULTING_SERVICES,
	CANONICAL_GBP,
	CANONICAL_IDENTITY,
	CANONICAL_LOCAL_SERVICES,
	CANONICAL_TRAVEL_ZONES,
	CANONICAL_WIN_MAINTENANCE_PS1,
	findCanonicalCaseStudy,
} from "../data/canonical.js";
import { fetchCanonicalTextSurface } from "./phase1.js";
import { ensurePhase2Schema } from "./phase2.js";
import type { FetchFn } from "./phase3.js";

// ============================================================================
// 1. W3C Trace Context (`traceparent`) & Zero-PII Structured Observability
// ============================================================================

const W3C_TRACEPARENT_REGEX = /^00-(?!0{32})([0-9a-f]{32})-(?!0{16})([0-9a-f]{16})-([0-9a-f]{2})$/i;

export interface W3cTraceContext {
	traceId: string;
	spanId: string;
	parentSpanId: string | null;
	traceFlags: string;
	traceparent: string;
}

function randomHexBytes(byteLength: number): string {
	const webCrypto = typeof crypto !== "undefined" ? crypto : undefined;
	if (!webCrypto || typeof webCrypto.getRandomValues !== "function") {
		throw new Error("Web Crypto CSPRNG unavailable for W3C traceparent generation");
	}
	const bytes = new Uint8Array(byteLength);
	// Guarantee non-all-zero trace/span IDs per W3C Trace Context spec
	do {
		webCrypto.getRandomValues(bytes);
	} while (bytes.every((b) => b === 0));
	let out = "";
	for (const b of bytes) {
		out += b.toString(16).padStart(2, "0");
	}
	return out;
}

export function resolveW3cTraceContext(incomingHeader: string | null | undefined): W3cTraceContext {
	const spanId = randomHexBytes(8);
	const trimmed = incomingHeader?.trim() ?? "";
	const match = W3C_TRACEPARENT_REGEX.exec(trimmed);

	if (match) {
		const traceId = match[1].toLowerCase();
		const parentSpanId = match[2].toLowerCase();
		const traceFlags = match[3].toLowerCase();
		return {
			traceId,
			spanId,
			parentSpanId,
			traceFlags,
			traceparent: `00-${traceId}-${spanId}-${traceFlags}`,
		};
	}

	const traceId = randomHexBytes(16);
	return {
		traceId,
		spanId,
		parentSpanId: null,
		traceFlags: "01",
		traceparent: `00-${traceId}-${spanId}-01`,
	};
}

export interface SafeRpcSummary {
	rpcMethod: string;
	primitiveTarget: string | null;
}

/**
 * Extracts ONLY non-PII JSON-RPC method & schema-level primitive identifiers
 * (tool name, prompt name, or `daca://` resource URI). Never extracts arguments,
 * customer names, phones, emails, ZIP codes, IPs, or booking handles.
 */
export function extractSafeRpcSummary(rawBody: string | null): SafeRpcSummary {
	if (!rawBody) {
		return { rpcMethod: "http_stream", primitiveTarget: null };
	}
	try {
		const parsed = JSON.parse(rawBody) as unknown;
		const first = Array.isArray(parsed) ? parsed[0] : parsed;
		if (!first || typeof first !== "object") {
			return { rpcMethod: "invalid_jsonrpc", primitiveTarget: null };
		}
		const msg = first as Record<string, unknown>;
		const rpcMethod = typeof msg.method === "string" ? msg.method : "jsonrpc_response";
		const params =
			msg.params && typeof msg.params === "object"
				? (msg.params as Record<string, unknown>)
				: null;

		let primitiveTarget: string | null = null;
		if (
			(rpcMethod === "tools/call" || rpcMethod === "prompts/get") &&
			params &&
			typeof params.name === "string"
		) {
			primitiveTarget = params.name.slice(0, 80);
		} else if (
			rpcMethod === "resources/read" &&
			params &&
			typeof params.uri === "string" &&
			params.uri.startsWith("daca://")
		) {
			primitiveTarget = params.uri.slice(0, 120);
		}

		return { rpcMethod, primitiveTarget };
	} catch {
		return { rpcMethod: "malformed_json", primitiveTarget: null };
	}
}

export interface ZeroPiiMcpLogEvent {
	event: "mcp_http_request";
	timestamp: string;
	trace_id: string;
	span_id: string;
	parent_span_id: string | null;
	http_method: string;
	rpc_method: string;
	primitive_target: string | null;
	status_code: number;
	duration_ms: number;
	colo: string;
}

export function buildZeroPiiLogEvent(params: {
	trace: W3cTraceContext;
	httpMethod: string;
	rpcSummary: SafeRpcSummary;
	statusCode: number;
	durationMs: number;
	colo?: string;
	now?: Date;
}): ZeroPiiMcpLogEvent {
	return {
		event: "mcp_http_request",
		timestamp: (params.now ?? new Date()).toISOString(),
		trace_id: params.trace.traceId,
		span_id: params.trace.spanId,
		parent_span_id: params.trace.parentSpanId,
		http_method: params.httpMethod,
		rpc_method: params.rpcSummary.rpcMethod,
		primitive_target: params.rpcSummary.primitiveTarget,
		status_code: params.statusCode,
		duration_ms: Math.max(0, Math.round(params.durationMs)),
		colo: params.colo || "unknown",
	};
}

// ============================================================================
// 2. MCP Resources (`daca://...`) With Cache Metadata
// ============================================================================

export const DACA_STATIC_RESOURCES = [
	{
		name: "llms_txt",
		uri: "daca://llms.txt",
		title: "daca.me Canonical LLM Briefing (/llms.txt)",
		description:
			"Canonical llmstxt.org summary of Hugo Luna's systems engineering portfolio and Irving Computer & Tech Support (GBP hours, pricing, and boundaries).",
		mimeType: "text/plain",
		upstreamUrl: "https://daca.me/llms.txt",
		cacheControl: "public, max-age=300",
	},
	{
		name: "portfolio_md",
		uri: "daca://portfolio.md",
		title: "Hugo Luna Systems & Security Portfolio (/portfolio.md)",
		description:
			"Pure Markdown engineering portfolio covering 170-endpoint 24/7 commercial display/kiosk lifecycle, DaedalusX64 PSP GU combiners, custom workstations, and Cloudflare Pages/Workers.",
		mimeType: "text/markdown",
		upstreamUrl: "https://daca.me/portfolio.md",
		cacheControl: "public, max-age=300",
	},
	{
		name: "win_maintenance_routine_ps1",
		uri: "daca://scripts/win_maintenance_routine.ps1",
		title: "Automated Windows BSOD & DISM/SFC Recovery Script (win_maintenance_routine.ps1)",
		description:
			"Production PowerShell 5.1/7+ six-stage remediation routine automating BugCheck log parsing, DISM image repair, SFC verification, PageFile flush, and Minidump isolation.",
		mimeType: "text/x-powershell",
		upstreamUrl: "https://daca.me/win_maintenance_routine.ps1",
		cacheControl: "public, max-age=3600",
	},
] as const;

export async function readStaticDacaResource(
	uri: string,
	fetchTextFn: (url: string) => Promise<string> = fetchCanonicalTextSurface,
) {
	const spec = DACA_STATIC_RESOURCES.find((r) => r.uri === uri);
	if (!spec) {
		throw new Error(`Unknown static MCP resource URI: ${uri}`);
	}

	let text: string;
	try {
		const candidate = await fetchTextFn(spec.upstreamUrl);
		const head = candidate.trimStart().slice(0, 120).toLowerCase();
		const isSoft404Html = head.startsWith("<!doctype html") || head.startsWith("<html");
		if (isSoft404Html) {
			if (spec.uri === "daca://scripts/win_maintenance_routine.ps1") {
				text = CANONICAL_WIN_MAINTENANCE_PS1;
			} else {
				throw new Error(
					`Upstream ${spec.upstreamUrl} returned unexpected HTML instead of ${spec.mimeType}`,
				);
			}
		} else {
			text = candidate;
		}
	} catch (err) {
		if (spec.uri === "daca://scripts/win_maintenance_routine.ps1") {
			text = CANONICAL_WIN_MAINTENANCE_PS1;
		} else {
			throw err;
		}
	}

	return {
		contents: [
			{
				uri: spec.uri,
				mimeType: spec.mimeType,
				text,
				_meta: {
					cacheControl: spec.cacheControl,
					canonicalUrl: spec.upstreamUrl,
					hostingStack: CANONICAL_IDENTITY.hosting_stack,
				},
			},
		],
	};
}

export function listCaseStudyResources() {
	return {
		resources: CANONICAL_CASE_STUDIES.map((study) => ({
			uri: `daca://case-studies/${study.id}`,
			name: `case_study_${study.id.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
			title: `${study.name} (${study.role})`,
			description: study.description,
			mimeType: "application/json",
			_meta: {
				cacheControl: "public, max-age=3600",
				source: "canonical.ts",
			},
		})),
	};
}

export function readCaseStudyResource(projectId: string) {
	const study = findCanonicalCaseStudy(projectId);
	if (!study) {
		const valid = CANONICAL_CASE_STUDIES.map((s) => s.id).join(", ");
		throw new Error(`Case study '${projectId}' not found. Valid IDs: ${valid}`);
	}
	const canonicalUri = `daca://case-studies/${study.id}`;
	return {
		contents: [
			{
				uri: canonicalUri,
				mimeType: "application/json",
				text: JSON.stringify(study, null, 2),
				_meta: {
					cacheControl: "public, max-age=3600",
					source: "canonical.ts",
					...(study.url ? { canonicalUrl: study.url } : {}),
				},
			},
		],
	};
}

// ============================================================================
// 3. MCP Prompts (`triage_pc_issue` & `scope_agentic_audit`)
// ============================================================================

export const TriagePcIssuePromptArgs = {
	symptoms: z
		.string()
		.min(3)
		.describe("Customer's reported computer, laptop, network, or workstation issue"),
	device_type: z
		.string()
		.optional()
		.describe("Optional device model or category (e.g., 'Dell XPS 15', 'Custom desktop')"),
	zip_code: z
		.string()
		.optional()
		.describe(
			"Optional 5-digit US ZIP code to determine $0 Irving/Valley Ranch vs +$20 DFW travel",
		),
	preferred_language: z
		.enum(["en", "es"])
		.optional()
		.describe("Preferred response language: 'en' (English) or 'es' (Español)"),
};

export function buildTriagePcIssuePrompt(args: {
	symptoms: string;
	device_type?: string;
	zip_code?: string;
	preferred_language?: "en" | "es";
}) {
	const lang = args.preferred_language ?? "en";
	const catalogSummary = CANONICAL_LOCAL_SERVICES.map(
		(s) => `- ${s.id}: ${s.name} (${s.price_display})`,
	).join("\n");

	const instructions =
		lang === "es"
			? `Eres el asistente técnico bilingüe de **${CANONICAL_GBP.business_name}** en Irving / DFW, TX (${CANONICAL_GBP.phone_display}, ${CANONICAL_GBP.sms_uri}).

Evalúa el siguiente caso del cliente en **Español** siguiendo estrictamente estas reglas operativas:
1. **Límites de servicio obligatorios:**
   - **Sin recuperación forense/física:** Si el disco duro hace clic, no gira o tiene daño físico/agua, informa con empatía que NO realizamos recuperación física en cuarto limpio (solo clonación/respaldo de discos sanos y reparación de sistema operativo).
   - **Desambiguación institucional:** Somos un proveedor local independiente y **NO estamos afiliados a Irving ISD** ni a mesas de ayuda escolares para Chromebooks estudiantiles.
2. **Cotización transparente:** Llama a \`estimate_irving_repair_quote\` usando uno de estos \`service_type\` canónicos:
${catalogSummary}
   - Zonas de viaje: \`$0\` en Irving, Las Colinas y Valley Ranch (\`${CANONICAL_TRAVEL_ZONES.primary_free_zips.join(", ")}\`), \`+$20\` en DFW extendido, o consulta remota por \`$49\`. Despacho prioritario el mismo día opcional: \`+$30\`.
3. **Disponibilidad en vivo:** Llama a \`check_irving_support_slots\` (zona horaria \`America/Chicago\`, horario GBP: ${CANONICAL_GBP.regular_hours_summary}) y presenta ventanas concretas o contacto directo al ${CANONICAL_GBP.phone_display}.

Datos reportados por el cliente:
- Síntomas: ${args.symptoms}
- Equipo: ${args.device_type ?? "No especificado"}
- Código Postal (ZIP): ${args.zip_code ?? "Pendiente de confirmar (solicitar ZIP de 5 dígitos)"}`
			: `You are the technical intake assistant for **${CANONICAL_GBP.business_name}** in Irving / Dallas-Fort Worth, TX (${CANONICAL_GBP.phone_display}, ${CANONICAL_GBP.sms_uri}).

Triage the customer's issue in **English** following these exact operational rules:
1. **Enforce hard business & entity boundaries first:**
   - **No physical/forensic data recovery:** If the drive is clicking, mechanically dead, or water-damaged, advise powering it off immediately and explain we only perform healthy-drive OS cloning/backups and OS/hardware repair.
   - **Irving ISD disambiguation:** Explicitly clarify we are an independent private IT provider and **not affiliated with Irving ISD** or school-district Chromebook helpdesks if the request involves school-issued devices.
2. **Generate an accurate flat-rate quote:** Call \`estimate_irving_repair_quote\` using the best-matching canonical \`service_type\`:
${catalogSummary}
   - Travel zones: \`$0\` in Irving, Las Colinas & Valley Ranch (\`${CANONICAL_TRAVEL_ZONES.primary_free_zips.join(", ")}\`), \`+$20\` across extended DFW, or \`$49\` remote support outside DFW. Optional same-day priority dispatch: \`+$30\`.
3. **Check live D1 windows:** Call \`check_irving_support_slots\` (\`America/Chicago\`, GBP hours: ${CANONICAL_GBP.regular_hours_summary}) and offer concrete slots before calling \`create_booking_request\`.

Customer intake details:
- Reported symptoms: ${args.symptoms}
- Device: ${args.device_type ?? "Not yet specified"}
- ZIP code: ${args.zip_code ?? "Not yet provided (ask for 5-digit ZIP to lock travel tier)"}`;

	return {
		description:
			lang === "es"
				? "Guía de diagnóstico, cotización y agenda en Español para Irving Computer & Tech Support"
				: "Local PC/laptop/network diagnostic, flat-rate quoting, and D1 slot booking intake for Irving Computer & Tech Support",
		messages: [
			{
				role: "user" as const,
				content: {
					type: "text" as const,
					text: instructions,
				},
			},
		],
	};
}

export const ScopeAgenticAuditPromptArgs = {
	prospect_domain: z
		.string()
		.min(3)
		.describe("Target prospect domain or HTTPS URL (e.g., 'acme.com')"),
	business_goal: z
		.string()
		.optional()
		.describe("Optional client objective (e.g., 'AI search visibility & MCP booking server')"),
};

export function buildScopeAgenticAuditPrompt(args: {
	prospect_domain: string;
	business_goal?: string;
}) {
	const tiersText = CANONICAL_CONSULTING_SERVICES.map(
		(s) => `- **${s.name}** (${s.price_range}): ${s.description}`,
	).join("\n");

	return {
		description: `Executive & technical Agentic Web + Strict CSP consulting scope for ${args.prospect_domain}`,
		messages: [
			{
				role: "user" as const,
				content: {
					type: "text" as const,
					text: `Run a live Agentic Web & Edge Security diagnostic for **${args.prospect_domain}** and prepare an executive engineering proposal from **${CANONICAL_IDENTITY.architect}** (${CANONICAL_IDENTITY.website}):

1. Call \`audit_agentic_readiness\` with \`target: "${args.prospect_domain}"\`.
2. Summarize the live \`score\` / 100 and separate findings into:
   - **AI Agent & GEO Discovery Surfaces:** \`/robots.txt\`, \`/sitemap.xml\`, \`/llms.txt\`, \`/.well-known/mcp.json\`, \`/.well-known/mcp/server-card.json\`, \`/.well-known/agent-card.json\`, Schema.org JSON-LD, and \`Accept: text/markdown\` edge negotiation.
   - **Browser & Edge Security Headers:** \`Content-Security-Policy\` (flagging any \`'unsafe-inline'\` or \`'unsafe-eval'\` XSS exposure), \`Strict-Transport-Security\`, \`Cross-Origin-Opener-Policy\`, and \`X-Content-Type-Options\`.
3. Map the prioritized roadmap onto Hugo Luna's \`$0/month\` Cloudflare Pages + Workers + D1 architecture offerings:
${tiersText}
${args.business_goal ? `\nClient business objective to prioritize: ${args.business_goal}` : ""}`,
				},
			},
		],
	};
}

// ============================================================================
// 4. Optional Private Admin Tier — Cloudflare Zero Trust / OAuth 2.1 RS256 JWT
// ============================================================================

interface CachedJwks {
	fetchedAtMs: number;
	keysByKid: Map<string, JsonWebKey>;
}

const jwksCacheByIssuer = new Map<string, CachedJwks>();
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const JWKS_FETCH_TIMEOUT_MS = 3500;

function decodeBase64UrlBytes(b64url: string): Uint8Array {
	const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
	const padLen = (4 - (padded.length % 4)) % 4;
	const binary = atob(padded + "=".repeat(padLen));
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

function decodeBase64UrlJson<T>(b64url: string): T {
	const bytes = decodeBase64UrlBytes(b64url);
	return JSON.parse(new TextDecoder("utf-8").decode(bytes)) as T;
}

function normalizeTeamIssuer(rawTeamDomain: string): string {
	const trimmed = rawTeamDomain.trim().replace(/\/+$/, "");
	const withScheme = trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`;
	const parsed = new URL(withScheme);
	return parsed.origin;
}

async function getCloudflareAccessJwk(
	issuerOrigin: string,
	kid: string,
	fetchImpl: FetchFn,
	nowMs: number,
): Promise<JsonWebKey | null> {
	const cached = jwksCacheByIssuer.get(issuerOrigin);
	if (cached && nowMs - cached.fetchedAtMs < JWKS_CACHE_TTL_MS && cached.keysByKid.has(kid)) {
		return cached.keysByKid.get(kid) ?? null;
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS);
	try {
		const res = await fetchImpl(`${issuerOrigin}/cdn-cgi/access/certs`, {
			method: "GET",
			headers: { Accept: "application/json" },
			signal: controller.signal,
		});
		if (!res.ok) return null;
		const body = (await res.json()) as {
			keys?: Array<JsonWebKey & { kid?: string }>;
		};
		if (!Array.isArray(body.keys)) return null;

		const keysByKid = new Map<string, JsonWebKey>();
		for (const k of body.keys) {
			if (k && typeof k.kid === "string" && k.kty === "RSA") {
				keysByKid.set(k.kid, k);
			}
		}
		jwksCacheByIssuer.set(issuerOrigin, { fetchedAtMs: nowMs, keysByKid });
		return keysByKid.get(kid) ?? null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

export interface ZeroTrustAuthResult {
	authorized: boolean;
	error_code?:
		| "ZERO_TRUST_NOT_CONFIGURED"
		| "MISSING_ZERO_TRUST_TOKEN"
		| "INVALID_ZERO_TRUST_JWT";
	message?: string;
	subject?: string;
}

export function extractZeroTrustToken(
	headers?: Record<string, string | string[] | undefined>,
): string | null {
	if (!headers) return null;
	const cfJwt = headers["cf-access-jwt-assertion"];
	if (typeof cfJwt === "string" && cfJwt.trim()) {
		return cfJwt.trim();
	}
	const auth = headers.authorization;
	if (typeof auth === "string" && /^Bearer\s+\S+/i.test(auth.trim())) {
		return auth
			.trim()
			.replace(/^Bearer\s+/i, "")
			.trim();
	}
	return null;
}

export async function verifyZeroTrustJwt(params: {
	headers?: Record<string, string | string[] | undefined>;
	teamDomain?: string;
	expectedAud?: string;
	fetchImpl?: FetchFn;
	now?: Date;
}): Promise<ZeroTrustAuthResult> {
	const token = extractZeroTrustToken(params.headers);
	if (!params.teamDomain || !params.expectedAud) {
		return {
			authorized: false,
			error_code: "ZERO_TRUST_NOT_CONFIGURED",
			message:
				"Private admin CRM tool is locked: configure CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD secrets on Cloudflare Worker to enable Zero Trust JWT validation.",
		};
	}

	if (!token) {
		return {
			authorized: false,
			error_code: "MISSING_ZERO_TRUST_TOKEN",
			message:
				"Unauthorized: provide a valid Cloudflare Zero Trust / OAuth 2.1 RS256 JWT in `Cf-Access-Jwt-Assertion` or `Authorization: Bearer <jwt>`.",
		};
	}

	const segments = token.split(".");
	if (segments.length !== 3) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "Malformed JWT structure.",
		};
	}

	let header: { alg?: string; kid?: string };
	let payload: {
		iss?: string;
		aud?: string | string[];
		exp?: number;
		nbf?: number;
		sub?: string;
		email?: string;
	};
	try {
		header = decodeBase64UrlJson(segments[0]);
		payload = decodeBase64UrlJson(segments[1]);
	} catch {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "Failed to decode JWT header or claims.",
		};
	}

	// Strictly enforce RS256 and non-empty kid (blocks alg:none & symmetric key confusion)
	if (header.alg !== "RS256" || !header.kid || typeof header.kid !== "string") {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "Unsupported JWT algorithm or missing key ID (RS256 required).",
		};
	}

	let issuerOrigin: string;
	try {
		issuerOrigin = normalizeTeamIssuer(params.teamDomain);
	} catch {
		return {
			authorized: false,
			error_code: "ZERO_TRUST_NOT_CONFIGURED",
			message: "Invalid CF_ACCESS_TEAM_DOMAIN configuration.",
		};
	}

	const claimIss = (payload.iss ?? "").replace(/\/+$/, "");
	if (claimIss !== issuerOrigin) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message:
				"JWT issuer (`iss`) does not match configured Cloudflare Zero Trust team domain.",
		};
	}

	const audList = Array.isArray(payload.aud)
		? payload.aud
		: typeof payload.aud === "string"
			? [payload.aud]
			: [];
	if (!audList.includes(params.expectedAud.trim())) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message:
				"JWT audience (`aud`) does not match configured Cloudflare Access application.",
		};
	}

	const nowMs = (params.now ?? new Date()).getTime();
	const nowSec = Math.floor(nowMs / 1000);
	if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "JWT has expired (`exp`).",
		};
	}
	if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "JWT is not yet valid (`nbf`).",
		};
	}

	const fetchImpl: FetchFn = params.fetchImpl ?? ((url, init) => fetch(url, init));
	const jwk = await getCloudflareAccessJwk(issuerOrigin, header.kid, fetchImpl, nowMs);
	if (!jwk) {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "Signing key (`kid`) not found in Cloudflare Access JWKS endpoint.",
		};
	}

	try {
		const cryptoKey = await crypto.subtle.importKey(
			"jwk",
			jwk,
			{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
			false,
			["verify"],
		);
		const signedInput = new TextEncoder().encode(`${segments[0]}.${segments[1]}`);
		const signatureBytes = decodeBase64UrlBytes(segments[2]);
		const validSig = await crypto.subtle.verify(
			"RSASSA-PKCS1-v1_5",
			cryptoKey,
			signatureBytes,
			signedInput,
		);
		if (!validSig) {
			return {
				authorized: false,
				error_code: "INVALID_ZERO_TRUST_JWT",
				message: "Cryptographic RS256 JWT signature verification failed.",
			};
		}
	} catch {
		return {
			authorized: false,
			error_code: "INVALID_ZERO_TRUST_JWT",
			message: "Failed cryptographic RS256 verification.",
		};
	}

	return {
		authorized: true,
		subject: payload.email ?? payload.sub ?? "authenticated-operator",
	};
}

export const ListPendingBookingsInputSchema = {
	status_filter: z
		.enum(["PENDING", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "ALL"])
		.optional()
		.describe("Optional CRM status filter (defaults to PENDING)"),
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.optional()
		.describe("Maximum number of rows to return (1–50, default 20)"),
};

export async function listPendingBookingsAdmin(
	deps: {
		db?: D1Database;
		headers?: Record<string, string | string[] | undefined>;
		teamDomain?: string;
		expectedAud?: string;
		fetchImpl?: FetchFn;
		now?: Date;
	},
	input: {
		status_filter?: "PENDING" | "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "ALL";
		limit?: number;
	},
) {
	const auth = await verifyZeroTrustJwt({
		headers: deps.headers,
		teamDomain: deps.teamDomain,
		expectedAud: deps.expectedAud,
		fetchImpl: deps.fetchImpl,
		now: deps.now,
	});
	if (!auth.authorized) {
		return {
			ok: false as const,
			error_code: auth.error_code ?? "INVALID_ZERO_TRUST_JWT",
			message: auth.message ?? "Unauthorized",
		};
	}

	if (!deps.db) {
		return {
			ok: false as const,
			error_code: "DATABASE_UNAVAILABLE" as const,
			message: "D1 database binding unavailable.",
		};
	}

	await ensurePhase2Schema(deps.db);
	const filter = input.status_filter ?? "PENDING";
	const limit = Math.min(50, Math.max(1, input.limit ?? 20));

	const sql =
		filter === "ALL"
			? `SELECT
					a.ticket_number,
					a.service_type,
					a.device_model,
					a.issue_description,
					a.appointment_date,
					a.appointment_time,
					a.status,
					a.quote_amount,
					a.paid_amount,
					c.name AS client_name,
					c.phone AS client_phone
				FROM appointments a
				LEFT JOIN clients c ON c.id = a.client_id
				ORDER BY a.appointment_date ASC, a.appointment_time ASC
				LIMIT ?`
			: `SELECT
					a.ticket_number,
					a.service_type,
					a.device_model,
					a.issue_description,
					a.appointment_date,
					a.appointment_time,
					a.status,
					a.quote_amount,
					a.paid_amount,
					c.name AS client_name,
					c.phone AS client_phone
				FROM appointments a
				LEFT JOIN clients c ON c.id = a.client_id
				WHERE a.status = ?
				ORDER BY a.appointment_date ASC, a.appointment_time ASC
				LIMIT ?`;

	const res =
		filter === "ALL"
			? await deps.db.prepare(sql).bind(limit).all<Record<string, unknown>>()
			: await deps.db.prepare(sql).bind(filter, limit).all<Record<string, unknown>>();

	const bookings = (res.results ?? []).map((row) => ({
		ticket_number: String(row.ticket_number ?? ""),
		status: String(row.status ?? ""),
		appointment_date: String(row.appointment_date ?? ""),
		appointment_time: String(row.appointment_time ?? ""),
		service_type: String(row.service_type ?? ""),
		device_model: row.device_model ? String(row.device_model) : null,
		issue_description: String(row.issue_description ?? ""),
		client_name: row.client_name ? String(row.client_name) : null,
		client_phone: row.client_phone ? String(row.client_phone) : null,
		quote_amount:
			row.quote_amount !== null && row.quote_amount !== undefined
				? Number(row.quote_amount)
				: null,
		paid_amount: Number(row.paid_amount ?? 0),
	}));

	return {
		ok: true as const,
		status_filter: filter,
		count: bookings.length,
		bookings,
	};
}

export const UpdateBookingStatusInputSchema = {
	ticket_number: z
		.string()
		.trim()
		.regex(/^APT-\d{4,8}$/, "ticket_number must match APT-XXXX / APT-XXXXXX"),
	status: z.enum(["PENDING", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
	paid_amount: z.number().min(0).max(50_000).optional(),
	notes: z.string().max(1000).optional(),
};

export async function updateBookingStatusAdmin(
	deps: {
		db?: D1Database;
		headers?: Record<string, string | string[] | undefined>;
		teamDomain?: string;
		expectedAud?: string;
		fetchImpl?: FetchFn;
		now?: Date;
	},
	input: {
		ticket_number: string;
		status: "PENDING" | "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
		paid_amount?: number;
		notes?: string;
	},
) {
	const auth = await verifyZeroTrustJwt({
		headers: deps.headers,
		teamDomain: deps.teamDomain,
		expectedAud: deps.expectedAud,
		fetchImpl: deps.fetchImpl,
		now: deps.now,
	});
	if (!auth.authorized) {
		return {
			ok: false as const,
			error_code: auth.error_code ?? "INVALID_ZERO_TRUST_JWT",
			message: auth.message ?? "Unauthorized",
		};
	}

	if (!deps.db) {
		return {
			ok: false as const,
			error_code: "DATABASE_UNAVAILABLE" as const,
			message: "D1 database binding unavailable.",
		};
	}

	await ensurePhase2Schema(deps.db);

	const existing = await deps.db
		.prepare("SELECT ticket_number FROM appointments WHERE ticket_number = ? LIMIT 1")
		.bind(input.ticket_number)
		.first<{ ticket_number: string }>();

	if (!existing) {
		return {
			ok: false as const,
			error_code: "TICKET_NOT_FOUND" as const,
			message: `Ticket ${input.ticket_number} does not exist in daca-crm.`,
		};
	}

	await deps.db
		.prepare(
			"UPDATE appointments SET status = ?, paid_amount = COALESCE(?, paid_amount), notes = COALESCE(?, notes) WHERE ticket_number = ?",
		)
		.bind(
			input.status,
			input.paid_amount !== undefined ? input.paid_amount : null,
			input.notes !== undefined ? input.notes : null,
			input.ticket_number,
		)
		.run();

	return {
		ok: true as const,
		ticket_number: input.ticket_number,
		updated_status: input.status,
		...(input.status === "COMPLETED"
			? { google_review_url: CANONICAL_GBP.google_review_url }
			: {}),
	};
}
