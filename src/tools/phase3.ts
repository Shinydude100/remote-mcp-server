import { z } from "zod";
import { CANONICAL_GBP, CANONICAL_IDENTITY } from "../data/canonical.js";
import { enforceD1RateLimit } from "./phase2.js";

export const AuditAgenticReadinessInputSchema = {
	target: z
		.string()
		.trim()
		.min(3, "target domain or HTTPS URL is required")
		.max(253, "target must be 253 characters or fewer")
		.describe(
			"Prospect domain or HTTPS URL to audit (e.g., 'daca.me' or 'https://example.com')",
		),
};

const MAX_REDIRECT_HOPS = 3;
const FETCH_TIMEOUT_MS = 3500; // Strictly within 3-4s per fetch
const DNS_TIMEOUT_MS = 2000;
const MAX_BODY_BYTES = 256 * 1024; // 256 KB body ceiling
const AUDIT_RATE_LIMIT_MAX = 6;
const AUDIT_RATE_LIMIT_WINDOW_SEC = 600; // 10 minutes

const inMemoryRateWindow = new Map<string, { windowStart: number; count: number }>();

export type SsrfErrorCode =
	| "SSRF_INVALID_URL"
	| "SSRF_BLOCKED_SCHEME"
	| "SSRF_BLOCKED_USERINFO"
	| "SSRF_BLOCKED_PORT"
	| "SSRF_BLOCKED_HOST"
	| "SSRF_BLOCKED_IP"
	| "SSRF_DNS_PRIVATE_IP"
	| "SSRF_DNS_RESOLUTION_FAILED"
	| "SSRF_BLOCKED_REDIRECT"
	| "SSRF_MAX_REDIRECTS_EXCEEDED";

export interface UrlValidationFailure {
	valid: false;
	error_code: SsrfErrorCode;
	message: string;
}

export interface UrlValidationSuccess {
	valid: true;
	url: URL;
	origin: string;
	hostname: string;
}

export type UrlValidationResult = UrlValidationSuccess | UrlValidationFailure;

export type DnsResolverFn = (hostname: string) => Promise<string[]>;
export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const BLOCKED_HOSTNAMES = new Set([
	"localhost",
	"localhost.localdomain",
	"ip6-localhost",
	"ip6-loopback",
	"metadata",
	"metadata.google.internal",
	"metadata.goog",
	"instance-data",
	"kubernetes",
	"kubernetes.default",
	"kubernetes.default.svc",
	"kubernetes.default.svc.cluster.local",
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
	".localhost",
	".local",
	".internal",
	".home.arpa",
	".lan",
	".corp",
	".intranet",
	".localdomain",
	".svc.cluster.local",
] as const;

export function parseIpv4Octets(host: string): [number, number, number, number] | null {
	if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
		return null;
	}
	const parts = host.split(".");
	if (parts.length !== 4) return null;
	const octets: number[] = [];
	for (const part of parts) {
		if (part.length > 1 && part.startsWith("0")) {
			// Reject ambiguous octal-like dotted notation
			return null;
		}
		const n = Number(part);
		if (!Number.isInteger(n) || n < 0 || n > 255) return null;
		octets.push(n);
	}
	return [octets[0], octets[1], octets[2], octets[3]];
}

export function isBlockedIpv4Octets(
	a: number,
	b: number,
	c: number,
	d: number,
): { blocked: boolean; reason?: string } {
	// 0.0.0.0/8 ("This" network)
	if (a === 0) return { blocked: true, reason: "0.0.0.0/8 unspecified/this-network" };
	// 10.0.0.0/8 (RFC 1918 private)
	if (a === 10) return { blocked: true, reason: "10.0.0.0/8 RFC 1918 private network" };
	// 100.64.0.0/10 (RFC 6598 CGNAT + Alibaba Cloud metadata 100.100.100.200)
	if (a === 100 && b >= 64 && b <= 127) {
		return { blocked: true, reason: "100.64.0.0/10 CGNAT / cloud internal address space" };
	}
	// 127.0.0.0/8 (Loopback)
	if (a === 127) return { blocked: true, reason: "127.0.0.0/8 loopback address" };
	// 169.254.0.0/16 (Link-local & Cloud IMDSv1/v2 metadata 169.254.169.254)
	if (a === 169 && b === 254) {
		return { blocked: true, reason: "169.254.0.0/16 link-local / cloud metadata IP" };
	}
	// 172.16.0.0/12 (RFC 1918 private)
	if (a === 172 && b >= 16 && b <= 31) {
		return { blocked: true, reason: "172.16.0.0/12 RFC 1918 private network" };
	}
	// 192.0.0.0/24 (IETF protocol assignments + Oracle Cloud metadata 192.0.0.192)
	if (a === 192 && b === 0 && c === 0) {
		return { blocked: true, reason: "192.0.0.0/24 reserved IETF / cloud metadata range" };
	}
	// 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (RFC 5737 documentation/TEST-NET)
	if (
		(a === 192 && b === 0 && c === 2) ||
		(a === 198 && b === 51 && c === 100) ||
		(a === 203 && b === 0 && c === 113)
	) {
		return { blocked: true, reason: "RFC 5737 non-routable documentation range" };
	}
	// 192.168.0.0/16 (RFC 1918 private)
	if (a === 192 && b === 168) {
		return { blocked: true, reason: "192.168.0.0/16 RFC 1918 private network" };
	}
	// 198.18.0.0/15 (RFC 2544 benchmarking)
	if (a === 198 && (b === 18 || b === 19)) {
		return { blocked: true, reason: "198.18.0.0/15 benchmarking network" };
	}
	// 224.0.0.0/4 multicast & 240.0.0.0/4 reserved / broadcast (255.255.255.255)
	if (a >= 224 || (a === 255 && b === 255 && c === 255 && d === 255)) {
		return { blocked: true, reason: "Multicast / reserved IPv4 space" };
	}

	return { blocked: false };
}

export function parseIpv6Groups(rawHost: string): number[] | null {
	const clean = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
	if (!clean.includes(":")) return null;
	// Immediately reject IPv6 zone indices (%eth0 / %25eth0) via null/caller block
	if (clean.includes("%")) return null;

	let working = clean.toLowerCase();

	// Handle trailing dotted-quad IPv4 inside IPv6 (e.g., ::ffff:127.0.0.1)
	const lastColon = working.lastIndexOf(":");
	const possibleIpv4Tail = working.slice(lastColon + 1);
	if (possibleIpv4Tail.includes(".")) {
		const v4 = parseIpv4Octets(possibleIpv4Tail);
		if (!v4) return null;
		const hi = ((v4[0] << 8) | v4[1]).toString(16);
		const lo = ((v4[2] << 8) | v4[3]).toString(16);
		working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
	}

	const doubleColonParts = working.split("::");
	if (doubleColonParts.length > 2) return null;

	const parseSide = (side: string): number[] | null => {
		if (side === "") return [];
		const tokens = side.split(":");
		const nums: number[] = [];
		for (const tok of tokens) {
			if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
			nums.push(Number.parseInt(tok, 16));
		}
		return nums;
	};

	if (doubleColonParts.length === 1) {
		const full = parseSide(doubleColonParts[0]);
		return full && full.length === 8 ? full : null;
	}

	const left = parseSide(doubleColonParts[0]);
	const right = parseSide(doubleColonParts[1]);
	if (!left || !right) return null;
	const missing = 8 - (left.length + right.length);
	if (missing < 1) return null;

	return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIpv6Groups(groups: readonly number[]): {
	blocked: boolean;
	reason?: string;
} {
	if (groups.length !== 8) {
		return { blocked: true, reason: "Malformed IPv6 address" };
	}

	const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

	// ::/128 unspecified
	if (groups.every((g) => g === 0)) {
		return { blocked: true, reason: "::/128 unspecified IPv6 address" };
	}

	// ::1/128 loopback
	if (
		g0 === 0 &&
		g1 === 0 &&
		g2 === 0 &&
		g3 === 0 &&
		g4 === 0 &&
		g5 === 0 &&
		g6 === 0 &&
		g7 === 1
	) {
		return { blocked: true, reason: "::1/128 IPv6 loopback address" };
	}

	// IPv4-mapped (::ffff:0:0/96), IPv4-compatible (::/96), and NAT64 well-known (64:ff9b::/96, 64:ff9b:1::/48)
	const isIpv4Mapped =
		g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0);
	const isNat64 =
		(g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) ||
		(g0 === 0x0064 && g1 === 0xff9b && g2 === 1);

	if (isIpv4Mapped || isNat64) {
		const a = (g6 >> 8) & 0xff;
		const b = g6 & 0xff;
		const c = (g7 >> 8) & 0xff;
		const d = g7 & 0xff;
		const v4Check = isBlockedIpv4Octets(a, b, c, d);
		if (v4Check.blocked) {
			return {
				blocked: true,
				reason: `Embedded IPv4-in-IPv6 blocked (${v4Check.reason})`,
			};
		}
	}

	// 6to4 (2002::/16) embeds an IPv4 address in g1:g2
	if (g0 === 0x2002) {
		const a = (g1 >> 8) & 0xff;
		const b = g1 & 0xff;
		const c = (g2 >> 8) & 0xff;
		const d = g2 & 0xff;
		const v4Check = isBlockedIpv4Octets(a, b, c, d);
		if (v4Check.blocked) {
			return { blocked: true, reason: `6to4 embedded IPv4 blocked (${v4Check.reason})` };
		}
	}

	// Teredo tunneling (2001:0000::/32) & Documentation (2001:0db8::/32)
	if (g0 === 0x2001 && (g1 === 0x0000 || g1 === 0x0db8)) {
		return { blocked: true, reason: "Teredo / RFC 3849 non-routable IPv6 prefix" };
	}

	// Discard-only (0100::/64)
	if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
		return { blocked: true, reason: "100::/64 discard-only IPv6 prefix" };
	}

	// IPv6 Unique Local Address (ULA) fc00::/7 (covers fc00:: and fd00:: including AWS fd00:ec2::254)
	if ((g0 & 0xfe00) === 0xfc00) {
		return { blocked: true, reason: "fc00::/7 IPv6 Unique Local Address (ULA)" };
	}

	// IPv6 Link-Local fe80::/10 & deprecated Site-Local fec0::/10
	if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) {
		return { blocked: true, reason: "fe80::/10 IPv6 link-local / site-local address" };
	}

	// IPv6 Multicast ff00::/8
	if ((g0 & 0xff00) === 0xff00) {
		return { blocked: true, reason: "ff00::/8 IPv6 multicast address" };
	}

	return { blocked: false };
}

export function isBlockedIpLiteral(ipRaw: string): {
	isIp: boolean;
	blocked: boolean;
	reason?: string;
} {
	const trimmed = ipRaw.trim();
	const unbracketed =
		trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;

	if (unbracketed.includes("%")) {
		return { isIp: true, blocked: true, reason: "IPv6 zone index is forbidden" };
	}

	const v4 = parseIpv4Octets(unbracketed);
	if (v4) {
		const check = isBlockedIpv4Octets(v4[0], v4[1], v4[2], v4[3]);
		return { isIp: true, blocked: check.blocked, reason: check.reason };
	}

	if (unbracketed.includes(":")) {
		const v6 = parseIpv6Groups(unbracketed);
		if (!v6) {
			return { isIp: true, blocked: true, reason: "Malformed IPv6 literal" };
		}
		const check = isBlockedIpv6Groups(v6);
		return { isIp: true, blocked: check.blocked, reason: check.reason };
	}

	// Catch single-integer / hex / octal IPv4 forms before or after URL normalization
	if (/^(?:0x[0-9a-f]+|\d+)$/i.test(unbracketed)) {
		return { isIp: true, blocked: true, reason: "Integer/hex IP encoding is forbidden" };
	}

	return { isIp: false, blocked: false };
}

export function validateAuditTargetUrl(
	rawTarget: string,
	isRedirectHop = false,
): UrlValidationResult {
	const trimmed = rawTarget.trim();
	if (!trimmed) {
		return {
			valid: false,
			error_code: "SSRF_INVALID_URL",
			message: "Target domain or HTTPS URL cannot be empty.",
		};
	}

	// If caller supplied an explicit scheme (e.g., http://, ftp://, file://, javascript:), DO NOT upgrade to https://
	const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
	let candidate = trimmed;
	if (schemeMatch) {
		if (schemeMatch[1].toLowerCase() !== "https") {
			return {
				valid: false,
				error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_SCHEME",
				message: `HTTPS-only enforcement: rejected non-HTTPS scheme '${schemeMatch[1].toLowerCase()}:'.`,
			};
		}
	} else if (trimmed.startsWith("//")) {
		return {
			valid: false,
			error_code: "SSRF_INVALID_URL",
			message:
				"Protocol-relative URLs are not permitted; pass an explicit domain or https:// URL.",
		};
	} else {
		candidate = `https://${trimmed}`;
	}

	// Reject explicit userinfo (@) or explicit custom ports (:port != 443) in raw authority before WHATWG normalization
	const authorityMatch = /^https:\/\/([^/?#]+)/i.exec(candidate);
	if (!authorityMatch) {
		return {
			valid: false,
			error_code: "SSRF_INVALID_URL",
			message: "Malformed HTTPS target authority.",
		};
	}
	const rawAuthority = authorityMatch[1];
	if (rawAuthority.includes("@")) {
		return {
			valid: false,
			error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_USERINFO",
			message: "URLs containing userinfo credentials (user:pass@host) are forbidden.",
		};
	}

	const explicitPortMatch = rawAuthority.startsWith("[")
		? /\]:(\d+)$/.exec(rawAuthority)
		: /:(\d+)$/.exec(rawAuthority);
	if (explicitPortMatch && explicitPortMatch[1] !== "443") {
		return {
			valid: false,
			error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_PORT",
			message: `Custom port :${explicitPortMatch[1]} is forbidden; only default HTTPS port 443 is permitted.`,
		};
	}

	let parsed: URL;
	try {
		parsed = new URL(candidate);
	} catch {
		return {
			valid: false,
			error_code: "SSRF_INVALID_URL",
			message: "Invalid URL syntax.",
		};
	}

	if (parsed.protocol !== "https:") {
		return {
			valid: false,
			error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_SCHEME",
			message: "Only HTTPS URLs are permitted.",
		};
	}

	if (parsed.username !== "" || parsed.password !== "") {
		return {
			valid: false,
			error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_USERINFO",
			message: "URLs with userinfo credentials are forbidden.",
		};
	}

	if (parsed.port !== "") {
		return {
			valid: false,
			error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_PORT",
			message: `Custom port :${parsed.port} is forbidden.`,
		};
	}

	const hostLower = parsed.hostname.toLowerCase().replace(/\.$/, "");
	if (!hostLower) {
		return {
			valid: false,
			error_code: "SSRF_INVALID_URL",
			message: "Missing target hostname.",
		};
	}

	const ipCheck = isBlockedIpLiteral(hostLower);
	if (ipCheck.isIp) {
		if (ipCheck.blocked) {
			return {
				valid: false,
				error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_IP",
				message: `Blocked private/internal IP target (${ipCheck.reason}).`,
			};
		}
		// Even public raw IP literals lack domain DNS/TLS identity for agentic domain audits — wait:
		// Keep public IP check valid at IP layer while allowing domain checks, or reject blocked IPs above.
	} else {
		if (
			BLOCKED_HOSTNAMES.has(hostLower) ||
			BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostLower.endsWith(suffix)) ||
			!hostLower.includes(".")
		) {
			return {
				valid: false,
				error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_HOST",
				message: `Hostname '${hostLower}' is an internal, single-label, or reserved local name.`,
			};
		}

		// Block octal/hex dotted IPv4 segments that failed strict decimal parse (e.g. 0177.0.0.1)
		if (/^[0-9x.]+$/i.test(hostLower)) {
			return {
				valid: false,
				error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_IP",
				message: "Ambiguous numeric hostname / IP encoding is forbidden.",
			};
		}
	}

	return {
		valid: true,
		url: parsed,
		origin: parsed.origin,
		hostname: hostLower,
	};
}

export async function defaultDohResolver(
	hostname: string,
	fetchImpl: FetchFn = (input, init) => fetch(input, init),
): Promise<string[]> {
	const ipLiteral = isBlockedIpLiteral(hostname);
	if (ipLiteral.isIp) {
		return [hostname];
	}

	const queryRecordType = async (type: "A" | "AAAA"): Promise<string[]> => {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), DNS_TIMEOUT_MS);
		try {
			const dohUrl = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`;
			const res = await fetchImpl(dohUrl, {
				method: "GET",
				headers: { Accept: "application/dns-json" },
				signal: controller.signal,
			});
			if (!res.ok) return [];
			const data = (await res.json()) as {
				Answer?: Array<{ type?: number; data?: string }>;
			};
			if (!Array.isArray(data.Answer)) return [];
			return data.Answer.filter(
				(ans) =>
					(type === "A" ? ans.type === 1 : ans.type === 28) &&
					typeof ans.data === "string",
			).map((ans) => ans.data as string);
		} catch {
			return [];
		} finally {
			clearTimeout(timer);
		}
	};

	const [aRecords, aaaaRecords] = await Promise.all([
		queryRecordType("A"),
		queryRecordType("AAAA"),
	]);
	return [...aRecords, ...aaaaRecords];
}

async function verifyHostnameDnsSafety(
	hostname: string,
	dnsCache: Map<string, UrlValidationFailure | null>,
	dnsResolver: DnsResolverFn,
	isRedirectHop: boolean,
): Promise<UrlValidationFailure | null> {
	if (dnsCache.has(hostname)) {
		return dnsCache.get(hostname) ?? null;
	}

	const literal = isBlockedIpLiteral(hostname);
	if (literal.isIp) {
		const err: UrlValidationFailure | null = literal.blocked
			? {
					valid: false,
					error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_BLOCKED_IP",
					message: `Blocked IP address (${literal.reason}).`,
				}
			: null;
		dnsCache.set(hostname, err);
		return err;
	}

	const resolvedIps = await dnsResolver(hostname);
	if (!resolvedIps || resolvedIps.length === 0) {
		const err: UrlValidationFailure = {
			valid: false,
			error_code: "SSRF_DNS_RESOLUTION_FAILED",
			message: `Domain '${hostname}' did not resolve to any public A or AAAA DNS records.`,
		};
		dnsCache.set(hostname, err);
		return err;
	}

	for (const ip of resolvedIps) {
		const check = isBlockedIpLiteral(ip);
		if (!check.isIp || check.blocked) {
			const err: UrlValidationFailure = {
				valid: false,
				error_code: isRedirectHop ? "SSRF_BLOCKED_REDIRECT" : "SSRF_DNS_PRIVATE_IP",
				message: `Domain '${hostname}' resolves to a restricted/private IP address (${check.reason ?? "non-public record"}).`,
			};
			dnsCache.set(hostname, err);
			return err;
		}
	}

	dnsCache.set(hostname, null);
	return null;
}

async function readBoundedText(
	response: Response,
	maxBytes: number,
): Promise<{
	text: string;
	truncated: boolean;
}> {
	if (!response.body) {
		return { text: "", truncated: false };
	}

	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;
	let truncated = false;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;

			if (totalBytes + value.byteLength > maxBytes) {
				const remaining = maxBytes - totalBytes;
				if (remaining > 0) {
					chunks.push(value.subarray(0, remaining));
					totalBytes += remaining;
				}
				truncated = true;
				await reader.cancel().catch(() => {});
				break;
			}
			chunks.push(value);
			totalBytes += value.byteLength;
		}
	} finally {
		reader.releaseLock();
	}

	const merged = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return {
		text: new TextDecoder("utf-8").decode(merged),
		truncated,
	};
}

interface SafeProbeResult {
	ok: boolean;
	status: number;
	finalUrl: string;
	headers: Headers;
	body: string;
	truncated: boolean;
	ssrfBlocked?: UrlValidationFailure;
	networkError?: string;
}

export async function safeSsrfFetch(
	initialUrl: string,
	options: {
		accept: string;
		fetchImpl: FetchFn;
		dnsResolver: DnsResolverFn;
		dnsCache: Map<string, UrlValidationFailure | null>;
	},
): Promise<SafeProbeResult> {
	let currentUrlStr = initialUrl;

	for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
		const isRedirect = hop > 0;
		const validated = validateAuditTargetUrl(currentUrlStr, isRedirect);
		if (!validated.valid) {
			return {
				ok: false,
				status: 0,
				finalUrl: currentUrlStr,
				headers: new Headers(),
				body: "",
				truncated: false,
				ssrfBlocked: validated,
			};
		}

		const dnsErr = await verifyHostnameDnsSafety(
			validated.hostname,
			options.dnsCache,
			options.dnsResolver,
			isRedirect,
		);
		if (dnsErr) {
			return {
				ok: false,
				status: 0,
				finalUrl: validated.url.toString(),
				headers: new Headers(),
				body: "",
				truncated: false,
				ssrfBlocked: dnsErr,
			};
		}

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
		let response: Response;
		try {
			response = await options.fetchImpl(validated.url.toString(), {
				method: "GET",
				redirect: "manual",
				headers: {
					Accept: options.accept,
					"User-Agent": "daca-agentic-readiness-auditor/1.0 (+https://daca.me/mcp)",
				},
				signal: controller.signal,
			});
		} catch (err) {
			clearTimeout(timer);
			return {
				ok: false,
				status: 0,
				finalUrl: validated.url.toString(),
				headers: new Headers(),
				body: "",
				truncated: false,
				networkError: err instanceof Error ? err.message : "Network timeout or TLS error",
			};
		}

		// Manual redirect handling with full SSRF re-validation on every hop
		if (
			response.status === 301 ||
			response.status === 302 ||
			response.status === 303 ||
			response.status === 307 ||
			response.status === 308
		) {
			clearTimeout(timer);
			await response.body?.cancel().catch(() => {});

			if (hop === MAX_REDIRECT_HOPS) {
				return {
					ok: false,
					status: response.status,
					finalUrl: validated.url.toString(),
					headers: response.headers,
					body: "",
					truncated: false,
					ssrfBlocked: {
						valid: false,
						error_code: "SSRF_MAX_REDIRECTS_EXCEEDED",
						message: `Target exceeded maximum redirect hop limit (${MAX_REDIRECT_HOPS}).`,
					},
				};
			}

			const locationHeader = response.headers.get("location");
			if (!locationHeader) {
				return {
					ok: false,
					status: response.status,
					finalUrl: validated.url.toString(),
					headers: response.headers,
					body: "",
					truncated: false,
					networkError: `HTTP ${response.status} redirect missing Location header.`,
				};
			}

			// Detect explicit non-HTTPS scheme in Location before resolving against HTTPS base
			const rawLocTrimmed = locationHeader.trim();
			const locScheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(rawLocTrimmed);
			if (locScheme && locScheme[1].toLowerCase() !== "https") {
				return {
					ok: false,
					status: response.status,
					finalUrl: rawLocTrimmed,
					headers: response.headers,
					body: "",
					truncated: false,
					ssrfBlocked: {
						valid: false,
						error_code: "SSRF_BLOCKED_REDIRECT",
						message: `Blocked redirect to non-HTTPS scheme '${locScheme[1].toLowerCase()}:'.`,
					},
				};
			}

			let nextUrl: URL;
			try {
				nextUrl = new URL(rawLocTrimmed, validated.url);
			} catch {
				return {
					ok: false,
					status: response.status,
					finalUrl: rawLocTrimmed,
					headers: response.headers,
					body: "",
					truncated: false,
					ssrfBlocked: {
						valid: false,
						error_code: "SSRF_BLOCKED_REDIRECT",
						message: "Malformed redirect Location URL.",
					},
				};
			}

			currentUrlStr = nextUrl.toString();
			continue;
		}

		try {
			const { text, truncated } = await readBoundedText(response, MAX_BODY_BYTES);
			return {
				ok: response.status >= 200 && response.status < 300,
				status: response.status,
				finalUrl: validated.url.toString(),
				headers: response.headers,
				body: text,
				truncated,
			};
		} catch (err) {
			return {
				ok: false,
				status: response.status,
				finalUrl: validated.url.toString(),
				headers: response.headers,
				body: "",
				truncated: false,
				networkError: err instanceof Error ? err.message : "Body stream read timeout",
			};
		} finally {
			clearTimeout(timer);
		}
	}

	return {
		ok: false,
		status: 0,
		finalUrl: currentUrlStr,
		headers: new Headers(),
		body: "",
		truncated: false,
		ssrfBlocked: {
			valid: false,
			error_code: "SSRF_MAX_REDIRECTS_EXCEEDED",
			message: `Exceeded maximum of ${MAX_REDIRECT_HOPS} redirect hops.`,
		},
	};
}

function isLikelyHtmlSoft404(body: string, contentType: string): boolean {
	if (contentType.toLowerCase().includes("text/html")) return true;
	const head = body.trimStart().slice(0, 200).toLowerCase();
	return head.startsWith("<!doctype html") || head.startsWith("<html");
}

function tryParseJsonObject(body: string, contentType: string): Record<string, unknown> | null {
	if (!body || isLikelyHtmlSoft404(body, contentType)) return null;
	try {
		const parsed = JSON.parse(body);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
		return null;
	} catch {
		return null;
	}
}

function extractInlineJsonLdEntities(html: string): number {
	const regex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
	let count = 0;
	let match: RegExpExecArray | null;
	while ((match = regex.exec(html)) !== null) {
		const raw = match[1]?.trim();
		if (!raw) continue;
		try {
			const parsed = JSON.parse(raw) as Record<string, unknown> | unknown[];
			if (Array.isArray(parsed)) {
				count += parsed.length;
			} else if (parsed && typeof parsed === "object") {
				if (Array.isArray(parsed["@graph"])) {
					count += parsed["@graph"].length;
				} else if (
					typeof parsed["@context"] === "string" &&
					parsed["@context"].includes("schema.org")
				) {
					count += 1;
				}
			}
		} catch {
			// Invalid JSON-LD block does not count
		}
	}
	return count;
}

function enforceInMemoryRateLimit(
	clientIp: string,
	nowEpochSec: number,
): { allowed: boolean; retryAfterSec: number } {
	const key = clientIp || "anonymous";
	const existing = inMemoryRateWindow.get(key);
	if (!existing || nowEpochSec - existing.windowStart >= AUDIT_RATE_LIMIT_WINDOW_SEC) {
		inMemoryRateWindow.set(key, { windowStart: nowEpochSec, count: 1 });
		return { allowed: true, retryAfterSec: 0 };
	}
	if (existing.count >= AUDIT_RATE_LIMIT_MAX) {
		return {
			allowed: false,
			retryAfterSec: Math.max(
				1,
				AUDIT_RATE_LIMIT_WINDOW_SEC - (nowEpochSec - existing.windowStart),
			),
		};
	}
	existing.count += 1;
	return { allowed: true, retryAfterSec: 0 };
}

export interface PassedCheckItem {
	check: string;
	detail: string;
	points_awarded: number;
}

export interface MissingSurfaceItem {
	surface: string;
	impact: string;
	remediation: string;
}

export interface SecurityFindingItem {
	header:
		| "Content-Security-Policy"
		| "Strict-Transport-Security"
		| "Cross-Origin-Opener-Policy"
		| "X-Content-Type-Options";
	status: "pass" | "weak" | "missing";
	severity: "high" | "medium" | "low" | "info";
	finding: string;
	recommendation: string;
}

export interface ConsultingTierRecommendation {
	tier_name: string;
	estimated_investment: string;
	rationale: string;
	engagement_url: string;
	contact_email: string;
}

export async function auditAgenticReadiness(
	input: { target: string },
	deps?: {
		db?: D1Database;
		clientIp?: string;
		fetchImpl?: FetchFn;
		dnsResolver?: DnsResolverFn;
		now?: Date;
	},
) {
	const parsed = z.object(AuditAgenticReadinessInputSchema).safeParse(input);
	if (!parsed.success) {
		return {
			ok: false as const,
			error_code: "VALIDATION_ERROR" as const,
			message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
		};
	}

	// 1. Pre-flight SSRF URL validation BEFORE rate-limit DB writes or DNS calls
	const initialValidation = validateAuditTargetUrl(parsed.data.target, false);
	if (!initialValidation.valid) {
		return {
			ok: false as const,
			error_code: initialValidation.error_code,
			message: initialValidation.message,
		};
	}

	const nowDate = deps?.now ?? new Date();
	const nowEpochSec = Math.floor(nowDate.getTime() / 1000);
	const clientIp = deps?.clientIp ?? "anonymous";

	// 2. Per-IP Rate Limiting (D1 SHA-256 hashed when DB bound, isolate memory fallback otherwise)
	const rl = deps?.db
		? await enforceD1RateLimit(
				deps.db,
				clientIp,
				"audit_agentic_readiness",
				AUDIT_RATE_LIMIT_MAX,
				AUDIT_RATE_LIMIT_WINDOW_SEC,
				nowEpochSec,
			)
		: enforceInMemoryRateLimit(clientIp, nowEpochSec);

	if (!rl.allowed) {
		return {
			ok: false as const,
			error_code: "RATE_LIMITED" as const,
			retry_after_seconds: rl.retryAfterSec,
			message: `Rate limit reached for audit_agentic_readiness. Please retry in ${rl.retryAfterSec} seconds.`,
		};
	}

	const fetchImpl: FetchFn = deps?.fetchImpl ?? ((url, init) => fetch(url, init));
	const dnsResolver = deps?.dnsResolver ?? ((host) => defaultDohResolver(host, fetchImpl));
	const dnsCache = new Map<string, UrlValidationFailure | null>();

	// 3. Verify root DNS safety once up front; abort immediately if private/unresolvable
	const rootDnsErr = await verifyHostnameDnsSafety(
		initialValidation.hostname,
		dnsCache,
		dnsResolver,
		false,
	);
	if (rootDnsErr) {
		return {
			ok: false as const,
			error_code: rootDnsErr.error_code,
			message: rootDnsErr.message,
		};
	}

	const baseOrigin = initialValidation.origin;
	const probe = (path: string, accept: string) =>
		safeSsrfFetch(`${baseOrigin}${path}`, {
			accept,
			fetchImpl,
			dnsResolver,
			dnsCache,
		});

	// 4. Probe root HTML first (catches immediate private-IP redirect traps on `/`)
	const rootHtmlRes = await probe("/", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8");
	if (rootHtmlRes.ssrfBlocked) {
		return {
			ok: false as const,
			error_code: rootHtmlRes.ssrfBlocked.error_code,
			message: rootHtmlRes.ssrfBlocked.message,
		};
	}
	if (!rootHtmlRes.ok && rootHtmlRes.status === 0) {
		return {
			ok: false as const,
			error_code: "TARGET_UNREACHABLE" as const,
			message: `Unable to establish HTTPS connection to ${baseOrigin}: ${rootHtmlRes.networkError ?? "connection failed"}.`,
		};
	}

	// 5. Execute discovery & Markdown negotiation probes concurrently (all SSRF-guarded per hop)
	const [
		markdownNegRes,
		robotsRes,
		sitemapRes,
		llmsTxtRes,
		mcpJsonRes,
		serverCardRes,
		agentCardRes,
		schemaJsonLdRes,
	] = await Promise.all([
		probe("/", "text/markdown, text/plain;q=0.8"),
		probe("/robots.txt", "text/plain"),
		probe("/sitemap.xml", "application/xml, text/xml;q=0.9"),
		probe("/llms.txt", "text/plain, text/markdown;q=0.9"),
		probe("/.well-known/mcp.json", "application/json"),
		probe("/.well-known/mcp/server-card.json", "application/json"),
		probe("/.well-known/agent-card.json", "application/json"),
		probe("/schema.jsonld", "application/ld+json, application/json;q=0.9"),
	]);

	// If any probe hit an SSRF redirect trap, abort and surface the SSRF block immediately
	for (const r of [
		markdownNegRes,
		robotsRes,
		sitemapRes,
		llmsTxtRes,
		mcpJsonRes,
		serverCardRes,
		agentCardRes,
		schemaJsonLdRes,
	]) {
		if (r.ssrfBlocked) {
			return {
				ok: false as const,
				error_code: r.ssrfBlocked.error_code,
				message: r.ssrfBlocked.message,
			};
		}
	}

	let score = 0;
	const passedChecks: PassedCheckItem[] = [];
	const missingSurfaces: MissingSurfaceItem[] = [];
	const securityFindings: SecurityFindingItem[] = [];

	// Check 1: /robots.txt (8 pts)
	const robotsCt = robotsRes.headers.get("content-type") ?? "";
	if (
		robotsRes.ok &&
		!isLikelyHtmlSoft404(robotsRes.body, robotsCt) &&
		/user-agent\s*:/i.test(robotsRes.body)
	) {
		score += 8;
		passedChecks.push({
			check: "robots.txt",
			detail: "Valid crawler directives served at /robots.txt",
			points_awarded: 8,
		});
	} else {
		missingSurfaces.push({
			surface: "/robots.txt",
			impact: "AI search crawlers (GPTBot, ClaudeBot, PerplexityBot) lack explicit crawl & Sitemap policy.",
			remediation:
				"Publish a static /robots.txt declaring User-agent rules and absolute HTTPS Sitemap location.",
		});
	}

	// Check 2: /sitemap.xml (7 pts)
	if (sitemapRes.ok && /<(?:urlset|sitemapindex)\b/i.test(sitemapRes.body)) {
		score += 7;
		passedChecks.push({
			check: "sitemap.xml",
			detail: "Valid XML sitemap index/urlset served at /sitemap.xml",
			points_awarded: 7,
		});
	} else {
		missingSurfaces.push({
			surface: "/sitemap.xml",
			impact: "Search & RAG indexers cannot enumerate canonical public URLs deterministically.",
			remediation:
				"Serve a clean XML /sitemap.xml listing canonical HTTPS URLs without internal admin routes.",
		});
	}

	// Check 3: /llms.txt (15 pts)
	const llmsCt = llmsTxtRes.headers.get("content-type") ?? "";
	if (
		llmsTxtRes.ok &&
		!isLikelyHtmlSoft404(llmsTxtRes.body, llmsCt) &&
		/^#\s+\S+/m.test(llmsTxtRes.body)
	) {
		score += 15;
		passedChecks.push({
			check: "/llms.txt",
			detail: "Canonical llmstxt.org Markdown briefing detected at /llms.txt",
			points_awarded: 15,
		});
	} else {
		missingSurfaces.push({
			surface: "/llms.txt",
			impact: "LLMs must scrape noisy HTML DOM instead of ingesting a concise, canonical brand & pricing briefing.",
			remediation:
				"Author a structured /llms.txt (`text/plain; charset=utf-8`) summarizing services, boundaries, and canonical links.",
		});
	}

	// Check 4: /.well-known/mcp.json (12 pts)
	const mcpManifest = mcpJsonRes.ok
		? tryParseJsonObject(mcpJsonRes.body, mcpJsonRes.headers.get("content-type") ?? "")
		: null;
	if (mcpManifest) {
		score += 12;
		passedChecks.push({
			check: "/.well-known/mcp.json",
			detail: "Machine-readable MCP endpoint manifest served at /.well-known/mcp.json",
			points_awarded: 12,
		});
	} else {
		missingSurfaces.push({
			surface: "/.well-known/mcp.json",
			impact: "Autonomous MCP clients cannot auto-discover a Streamable HTTP /mcp server on this domain.",
			remediation:
				"Deploy a Cloudflare Worker Streamable HTTP MCP server and publish /.well-known/mcp.json with CORS enabled.",
		});
	}

	// Check 5: /.well-known/mcp/server-card.json (10 pts)
	const serverCard = serverCardRes.ok
		? tryParseJsonObject(serverCardRes.body, serverCardRes.headers.get("content-type") ?? "")
		: null;
	if (serverCard) {
		score += 10;
		passedChecks.push({
			check: "/.well-known/mcp/server-card.json",
			detail: "MCP Server Card metadata served at /.well-known/mcp/server-card.json",
			points_awarded: 10,
		});
	} else {
		missingSurfaces.push({
			surface: "/.well-known/mcp/server-card.json",
			impact: "MCP registries and agent directories cannot pre-inspect serverInfo, protocolVersion, or tool capabilities.",
			remediation:
				"Expose /.well-known/mcp/server-card.json describing transport, protocolVersion, and registered tools.",
		});
	}

	// Check 6: /.well-known/agent-card.json (10 pts)
	const agentCard = agentCardRes.ok
		? tryParseJsonObject(agentCardRes.body, agentCardRes.headers.get("content-type") ?? "")
		: null;
	if (agentCard) {
		score += 10;
		passedChecks.push({
			check: "/.well-known/agent-card.json",
			detail: "A2A Agent Card capability manifest served at /.well-known/agent-card.json",
			points_awarded: 10,
		});
	} else {
		missingSurfaces.push({
			surface: "/.well-known/agent-card.json",
			impact: "Agent-to-Agent (A2A) orchestrators cannot discover domain skills or supported interfaces.",
			remediation:
				"Publish /.well-known/agent-card.json mapping verified business skills and MCP/A2A endpoints.",
		});
	}

	// Check 7: JSON-LD Schema.org Entity Graph (10 pts)
	const inlineJsonLdCount = rootHtmlRes.ok ? extractInlineJsonLdEntities(rootHtmlRes.body) : 0;
	const standaloneJsonLd = schemaJsonLdRes.ok
		? tryParseJsonObject(
				schemaJsonLdRes.body,
				schemaJsonLdRes.headers.get("content-type") ?? "",
			)
		: null;
	if (inlineJsonLdCount > 0 || standaloneJsonLd) {
		score += 10;
		passedChecks.push({
			check: "JSON-LD (Schema.org)",
			detail:
				inlineJsonLdCount > 0 && standaloneJsonLd
					? `Detected ${inlineJsonLdCount} inline Schema.org entity node(s) plus standalone /schema.jsonld`
					: inlineJsonLdCount > 0
						? `Detected ${inlineJsonLdCount} inline Schema.org JSON-LD entity node(s)`
						: "Detected standalone /schema.jsonld Schema.org graph",
			points_awarded: 10,
		});
	} else {
		missingSurfaces.push({
			surface: "JSON-LD (Schema.org)",
			impact: "Google Search and AI answer engines lack disambiguated Organization/LocalBusiness/Service structured entities.",
			remediation:
				'Embed a validated <script type="application/ld+json"> @graph (and optional /schema.jsonld) aligned 1:1 with live business facts.',
		});
	}

	// Check 8: Accept: text/markdown Content Negotiation (8 pts)
	const mdCt = (markdownNegRes.headers.get("content-type") ?? "").toLowerCase();
	const hasAlternateMarkdownLink =
		rootHtmlRes.ok && /<link\b[^>]*type=["']text\/markdown["'][^>]*>/i.test(rootHtmlRes.body);
	if ((markdownNegRes.ok && mdCt.includes("text/markdown")) || hasAlternateMarkdownLink) {
		const fullNegotiation = markdownNegRes.ok && mdCt.includes("text/markdown");
		const pts = fullNegotiation ? 8 : 5;
		score += pts;
		passedChecks.push({
			check: "Accept: text/markdown negotiation",
			detail: fullNegotiation
				? "Root URL negotiates native text/markdown payload for AI agents"
				: 'HTML head exposes <link rel="alternate" type="text/markdown"> discovery link',
			points_awarded: pts,
		});
		if (!fullNegotiation) {
			missingSurfaces.push({
				surface: "Accept: text/markdown edge negotiation",
				impact: "Agents requesting Accept: text/markdown on `/` still receive HTML bytes unless they follow alternate links.",
				remediation:
					"Enable Cloudflare Markdown negotiation or Worker/Transform Rule routing for Accept: text/markdown.",
			});
		}
	} else {
		missingSurfaces.push({
			surface: "Accept: text/markdown negotiation",
			impact: "Agents requesting Accept: text/markdown waste 5–10x context tokens parsing raw HTML layout markup.",
			remediation:
				"Configure Cloudflare edge content negotiation (`Accept: text/markdown`) and publish a clean Markdown representation.",
		});
	}

	// Check 9: Security Headers on Root Document (20 pts total)
	const h = rootHtmlRes.headers;

	// 9A. Content-Security-Policy (8 pts strict, 4 pts with unsafe-inline/unsafe-eval)
	const csp = h.get("content-security-policy");
	if (!csp) {
		securityFindings.push({
			header: "Content-Security-Policy",
			status: "missing",
			severity: "high",
			finding: "No Content-Security-Policy HTTP header returned on root document.",
			recommendation:
				"Enforce strict `script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'` via Cloudflare Pages `_headers` or Worker response headers.",
		});
	} else if (/'unsafe-inline'|'unsafe-eval'/i.test(csp)) {
		score += 4;
		securityFindings.push({
			header: "Content-Security-Policy",
			status: "weak",
			severity: "medium",
			finding:
				"Content-Security-Policy is present but weakened by 'unsafe-inline' or 'unsafe-eval'.",
			recommendation:
				"Eliminate inline event handlers, inline style attributes, and innerHTML sinks so 'unsafe-inline' and 'unsafe-eval' can be removed.",
		});
	} else {
		score += 8;
		passedChecks.push({
			check: "Strict Content-Security-Policy",
			detail: "CSP header present without 'unsafe-inline' or 'unsafe-eval'",
			points_awarded: 8,
		});
		securityFindings.push({
			header: "Content-Security-Policy",
			status: "pass",
			severity: "info",
			finding:
				"Strict Content-Security-Policy enforced without 'unsafe-inline' or 'unsafe-eval'.",
			recommendation: "Maintain zero inline script/style regressions in CI.",
		});
	}

	// 9B. Strict-Transport-Security (4 pts)
	const hsts = h.get("strict-transport-security");
	const hstsMaxAgeMatch = hsts ? /max-age=(\d+)/i.exec(hsts) : null;
	const hstsMaxAge = hstsMaxAgeMatch ? Number(hstsMaxAgeMatch[1]) : 0;
	if (!hsts) {
		securityFindings.push({
			header: "Strict-Transport-Security",
			status: "missing",
			severity: "medium",
			finding: "Strict-Transport-Security (HSTS) header is missing.",
			recommendation:
				"Serve `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` on HTTPS responses.",
		});
	} else if (hstsMaxAge < 15_552_000) {
		score += 2;
		securityFindings.push({
			header: "Strict-Transport-Security",
			status: "weak",
			severity: "low",
			finding: `HSTS max-age (${hstsMaxAge}s) is shorter than the recommended 180-day minimum.`,
			recommendation: "Increase HSTS max-age to at least 31536000 seconds (1 year).",
		});
	} else {
		score += 4;
		passedChecks.push({
			check: "Strict-Transport-Security (HSTS)",
			detail: `HSTS enforced with max-age=${hstsMaxAge}`,
			points_awarded: 4,
		});
		securityFindings.push({
			header: "Strict-Transport-Security",
			status: "pass",
			severity: "info",
			finding: `Strong HSTS policy active (max-age=${hstsMaxAge}).`,
			recommendation: "No change needed.",
		});
	}

	// 9C. Cross-Origin-Opener-Policy (4 pts)
	const coop = (h.get("cross-origin-opener-policy") ?? "").toLowerCase();
	if (!coop) {
		securityFindings.push({
			header: "Cross-Origin-Opener-Policy",
			status: "missing",
			severity: "low",
			finding: "Cross-Origin-Opener-Policy (COOP) header is missing.",
			recommendation:
				"Set `Cross-Origin-Opener-Policy: same-origin` to isolate browsing context groups from cross-window attacks.",
		});
	} else if (coop.includes("same-origin")) {
		score += 4;
		passedChecks.push({
			check: "Cross-Origin-Opener-Policy (COOP)",
			detail: `COOP isolated (${coop})`,
			points_awarded: 4,
		});
		securityFindings.push({
			header: "Cross-Origin-Opener-Policy",
			status: "pass",
			severity: "info",
			finding: `Cross-Origin-Opener-Policy set to '${coop}'.`,
			recommendation: "No change needed.",
		});
	} else {
		score += 1;
		securityFindings.push({
			header: "Cross-Origin-Opener-Policy",
			status: "weak",
			severity: "low",
			finding: `Cross-Origin-Opener-Policy is '${coop}' (not isolated).`,
			recommendation: "Prefer `Cross-Origin-Opener-Policy: same-origin`.",
		});
	}

	// 9D. X-Content-Type-Options (4 pts)
	const xcto = (h.get("x-content-type-options") ?? "").toLowerCase();
	if (xcto.includes("nosniff")) {
		score += 4;
		passedChecks.push({
			check: "X-Content-Type-Options",
			detail: "MIME-sniffing protection (`nosniff`) active",
			points_awarded: 4,
		});
		securityFindings.push({
			header: "X-Content-Type-Options",
			status: "pass",
			severity: "info",
			finding: "X-Content-Type-Options: nosniff enforced.",
			recommendation:
				"Ensure explicit Content-Type headers on all static and /.well-known/* assets.",
		});
	} else {
		securityFindings.push({
			header: "X-Content-Type-Options",
			status: "missing",
			severity: "medium",
			finding: "X-Content-Type-Options: nosniff header is missing.",
			recommendation: "Add `X-Content-Type-Options: nosniff` across all routes.",
		});
	}

	const recommendedConsultingTier: ConsultingTierRecommendation =
		score < 50
			? {
					tier_name: "Full Agentic Web & Edge Security Transformation",
					estimated_investment: "$7,500–$10,000",
					rationale:
						"Domain lacks core MCP/A2A agent discovery manifests and/or strict browser security headers. Recommended turnkey build: Cloudflare Worker Streamable HTTP MCP server, canonical /llms.txt + /.well-known/* + Schema.org entity graph, and strict zero-unsafe-inline CSP hardening.",
					engagement_url: `${CANONICAL_IDENTITY.website}/#contact`,
					contact_email: CANONICAL_IDENTITY.email,
				}
			: score < 85
				? {
						tier_name: "Agentic Discovery & Cloudflare Worker MCP Integration",
						estimated_investment: "$5,000–$7,500",
						rationale:
							"Foundational web/SEO surfaces exist, but remaining MCP discovery, Markdown content negotiation, or CSP/COOP security gaps prevent top-tier AI agent interoperability.",
						engagement_url: `${CANONICAL_IDENTITY.website}/#contact`,
						contact_email: CANONICAL_IDENTITY.email,
					}
				: {
						tier_name: "Transactional D1 MCP Tooling & Edge Security Retainer",
						estimated_investment: "$2,500–$5,000 (or custom scope)",
						rationale:
							"Domain demonstrates strong agentic discovery and edge security posture. Next milestone: wire live D1-backed booking/quoting tools, SSRF/rate-limit defenses, and automated CI regression gates.",
						engagement_url: `${CANONICAL_IDENTITY.website}/#contact`,
						contact_email: CANONICAL_IDENTITY.email,
					};

	return {
		ok: true as const,
		audited_origin: baseOrigin,
		audited_at: nowDate.toISOString(),
		score,
		max_score: 100,
		passed_checks: passedChecks,
		missing_surfaces: missingSurfaces,
		security_findings: securityFindings,
		recommended_consulting_tier: recommendedConsultingTier,
		auditor: {
			architect: CANONICAL_IDENTITY.architect,
			reference_implementation: CANONICAL_IDENTITY.website,
			mcp_endpoint: `${CANONICAL_IDENTITY.website}/mcp`,
			local_support_brand: CANONICAL_GBP.business_name,
		},
	};
}
