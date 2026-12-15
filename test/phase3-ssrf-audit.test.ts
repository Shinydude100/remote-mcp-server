import { describe, expect, it, vi } from "vitest";
import {
	auditAgenticReadiness,
	type FetchFn,
	validateAuditTargetUrl,
} from "../src/tools/phase3.js";

describe("Phase 3 SSRF-Hardened Proof-of-Work Tool (audit_agentic_readiness)", () => {
	it("blocks non-HTTPS schemes, custom ports, userinfo, and all loopback/RFC1918/link-local/ULA/CGNAT/metadata IPs", () => {
		const blockedCases: Array<[string, string]> = [
			["http://169.254.169.254/latest/meta-data/", "SSRF_BLOCKED_SCHEME"],
			["http://example.com", "SSRF_BLOCKED_SCHEME"],
			["ftp://example.com/robots.txt", "SSRF_BLOCKED_SCHEME"],
			["https://admin:secret@example.com/", "SSRF_BLOCKED_USERINFO"],
			["https://example.com:8443/", "SSRF_BLOCKED_PORT"],
			["https://example.com:8080/", "SSRF_BLOCKED_PORT"],
			["https://localhost/", "SSRF_BLOCKED_HOST"],
			["https://api.internal/", "SSRF_BLOCKED_HOST"],
			["https://metadata.google.internal/", "SSRF_BLOCKED_HOST"],
			["https://127.0.0.1/", "SSRF_BLOCKED_IP"],
			["https://127.0.0.53/", "SSRF_BLOCKED_IP"],
			["https://0.0.0.0/", "SSRF_BLOCKED_IP"],
			["https://10.0.0.1/", "SSRF_BLOCKED_IP"],
			["https://172.16.0.1/", "SSRF_BLOCKED_IP"],
			["https://172.31.255.254/", "SSRF_BLOCKED_IP"],
			["https://192.168.1.1/", "SSRF_BLOCKED_IP"],
			["https://169.254.169.254/", "SSRF_BLOCKED_IP"],
			["https://100.64.0.1/", "SSRF_BLOCKED_IP"],
			["https://100.100.100.200/", "SSRF_BLOCKED_IP"], // Alibaba Cloud metadata
			["https://192.0.0.192/", "SSRF_BLOCKED_IP"], // Oracle Cloud metadata
			["https://2130706433/", "SSRF_BLOCKED_IP"], // Decimal 127.0.0.1
			["https://0x7f000001/", "SSRF_BLOCKED_IP"], // Hex 127.0.0.1
			["https://[::1]/", "SSRF_BLOCKED_IP"],
			["https://[::ffff:127.0.0.1]/", "SSRF_BLOCKED_IP"],
			["https://[::ffff:169.254.169.254]/", "SSRF_BLOCKED_IP"],
			["https://[64:ff9b::169.254.169.254]/", "SSRF_BLOCKED_IP"],
			["https://[fe80::1]/", "SSRF_BLOCKED_IP"],
			["https://[fc00::1]/", "SSRF_BLOCKED_IP"],
			["https://[fd00:ec2::254]/", "SSRF_BLOCKED_IP"], // AWS IPv6 IMDS
		];

		for (const [target, expectedCode] of blockedCases) {
			const res = validateAuditTargetUrl(target);
			expect(res.valid, `Expected ${target} to be blocked`).toBe(false);
			if (!res.valid) {
				expect(res.error_code, `Mismatch for ${target}`).toBe(expectedCode);
			}
		}

		// Bare domain normalizes cleanly to https://<domain>
		const validBare = validateAuditTargetUrl("daca.me");
		expect(validBare.valid).toBe(true);
		if (validBare.valid) {
			expect(validBare.origin).toBe("https://daca.me");
		}
	});

	it("blocks DNS rebinding (public domain resolving to private/IMDS IP) before sending any HTTP request", async () => {
		const fetchSpy = vi.fn();
		const res = await auditAgenticReadiness(
			{ target: "https://rebind.example.com" },
			{
				clientIp: "198.51.100.40",
				dnsResolver: async () => ["169.254.169.254"],
				fetchImpl: fetchSpy as unknown as FetchFn,
			},
		);

		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.error_code).toBe("SSRF_DNS_PRIVATE_IP");
		}
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("blocks private-IP redirects, HTTP downgrade redirects, and redirect loops (>3 hops)", async () => {
		// 1. Public domain redirecting to https://127.0.0.1/admin
		const privateRedirectFetch: FetchFn = async () =>
			new Response(null, {
				status: 302,
				headers: { Location: "https://127.0.0.1/internal" },
			});

		const privHop = await auditAgenticReadiness(
			{ target: "https://public.example.com" },
			{
				clientIp: "198.51.100.41",
				dnsResolver: async () => ["93.184.216.34"],
				fetchImpl: privateRedirectFetch,
			},
		);
		expect(privHop.ok).toBe(false);
		if (!privHop.ok) {
			expect(privHop.error_code).toBe("SSRF_BLOCKED_REDIRECT");
		}

		// 2. Public domain redirecting to http://169.254.169.254/latest/meta-data/
		const httpDowngradeFetch: FetchFn = async () =>
			new Response(null, {
				status: 301,
				headers: { Location: "http://169.254.169.254/latest/meta-data/" },
			});

		const downgradeHop = await auditAgenticReadiness(
			{ target: "https://public.example.com" },
			{
				clientIp: "198.51.100.42",
				dnsResolver: async () => ["93.184.216.34"],
				fetchImpl: httpDowngradeFetch,
			},
		);
		expect(downgradeHop.ok).toBe(false);
		if (!downgradeHop.ok) {
			expect(downgradeHop.error_code).toBe("SSRF_BLOCKED_REDIRECT");
		}

		// 3. Redirect chain exceeding 3 hops
		let hopCounter = 0;
		const loopFetch: FetchFn = async () => {
			hopCounter += 1;
			return new Response(null, {
				status: 302,
				headers: { Location: `https://public.example.com/step-${hopCounter}` },
			});
		};

		const loopRes = await auditAgenticReadiness(
			{ target: "https://public.example.com" },
			{
				clientIp: "198.51.100.43",
				dnsResolver: async () => ["93.184.216.34"],
				fetchImpl: loopFetch,
			},
		);
		expect(loopRes.ok).toBe(false);
		if (!loopRes.ok) {
			expect(loopRes.error_code).toBe("SSRF_MAX_REDIRECTS_EXCEEDED");
		}
		expect(hopCounter).toBe(4); // Initial + 3 hops max
	});

	it("truncates oversized streaming responses at 256 KB and produces accurate 100-pt scorecards for both agent-native and legacy domains", async () => {
		// Case A: Fully agent-ready domain (100/100)
		const agentNativeFetch: FetchFn = async (input, init) => {
			const url = new URL(typeof input === "string" ? input : input.toString());
			const accept = new Headers(init?.headers).get("accept") ?? "";

			if (url.pathname === "/" && accept.includes("text/markdown")) {
				return new Response("# Agent Native Markdown\n", {
					status: 200,
					headers: { "Content-Type": "text/markdown; charset=utf-8" },
				});
			}

			if (url.pathname === "/") {
				return new Response(
					`<!DOCTYPE html><html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization","name":"Acme"}]}</script></head><body>Hello</body></html>`,
					{
						status: 200,
						headers: {
							"Content-Type": "text/html; charset=utf-8",
							"Content-Security-Policy":
								"default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'",
							"Strict-Transport-Security":
								"max-age=31536000; includeSubDomains; preload",
							"Cross-Origin-Opener-Policy": "same-origin",
							"X-Content-Type-Options": "nosniff",
						},
					},
				);
			}

			if (url.pathname === "/robots.txt") {
				return new Response(
					"User-agent: *\nAllow: /\nSitemap: https://ready.example.com/sitemap.xml\n",
					{
						status: 200,
						headers: { "Content-Type": "text/plain" },
					},
				);
			}
			if (url.pathname === "/sitemap.xml") {
				return new Response(
					'<?xml version="1.0"?><urlset><url><loc>https://ready.example.com/</loc></url></urlset>',
					{
						status: 200,
						headers: { "Content-Type": "application/xml" },
					},
				);
			}
			if (url.pathname === "/llms.txt") {
				// Stream 300 KB body to verify 256 KB stream truncation works cleanly without failing valid prefix
				const bigMarkdown = `# Ready Corp\n\n${"Agentic specification line.\n".repeat(12_000)}`;
				return new Response(bigMarkdown, {
					status: 200,
					headers: { "Content-Type": "text/plain; charset=utf-8" },
				});
			}
			if (
				url.pathname === "/.well-known/mcp.json" ||
				url.pathname === "/.well-known/mcp/server-card.json" ||
				url.pathname === "/.well-known/agent-card.json" ||
				url.pathname === "/schema.jsonld"
			) {
				return new Response(JSON.stringify({ name: "ready", version: "1.0.0" }), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}

			return new Response("Not Found", { status: 404 });
		};

		const fullScore = await auditAgenticReadiness(
			{ target: "ready.example.com" },
			{
				clientIp: "198.51.100.50",
				dnsResolver: async () => ["93.184.216.34"],
				fetchImpl: agentNativeFetch,
			},
		);

		expect(fullScore.ok).toBe(true);
		if (fullScore.ok) {
			expect(fullScore.score).toBe(100);
			expect(fullScore.missing_surfaces).toHaveLength(0);
			expect(fullScore.recommended_consulting_tier.tier_name).toContain(
				"Transactional D1 MCP",
			);
		}

		// Case B: Legacy SPA returning soft-404 HTML for /.well-known/* and weak 'unsafe-inline' CSP
		const legacySpaFetch: FetchFn = async () =>
			new Response("<!DOCTYPE html><html><body>SPA Shell</body></html>", {
				status: 200,
				headers: {
					"Content-Type": "text/html; charset=utf-8",
					"Content-Security-Policy": "default-src * 'unsafe-inline' 'unsafe-eval'",
				},
			});

		const legacyScore = await auditAgenticReadiness(
			{ target: "https://legacy-spa.example.com" },
			{
				clientIp: "198.51.100.51",
				dnsResolver: async () => ["93.184.216.34"],
				fetchImpl: legacySpaFetch,
			},
		);

		expect(legacyScore.ok).toBe(true);
		if (legacyScore.ok) {
			expect(legacyScore.score).toBe(4); // Only weak CSP gets partial 4 pts; all soft-404 HTML surfaces rejected!
			expect(legacyScore.missing_surfaces.length).toBeGreaterThanOrEqual(7);
			expect(legacyScore.recommended_consulting_tier.estimated_investment).toBe(
				"$7,500–$10,000",
			);
			const cspFinding = legacyScore.security_findings.find(
				(f) => f.header === "Content-Security-Policy",
			);
			expect(cspFinding?.status).toBe("weak");
		}
	});
});
