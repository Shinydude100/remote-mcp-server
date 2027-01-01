import { describe, expect, it, vi } from "vitest";
import { handleBeaconRequest, normalizeRateLimitKey } from "../src/beacon.js";

function mockDb() {
	const run = vi.fn(async () => ({ success: true }));
	const bind = vi.fn(() => ({ run }));
	const prepare = vi.fn(() => ({ bind }));
	return { db: { prepare } as unknown as D1Database, prepare };
}

function req(headers: Record<string, string> = {}, method = "POST") {
	return new Request("https://daca.me/api/beacon", {
		method,
		headers: { "Content-Type": "text/plain", ...headers },
		body: method === "POST" ? JSON.stringify({ page: "/", event: "pageview" }) : undefined,
	});
}

function ctxMock() {
	const waitUntil = vi.fn();
	return { ctx: { waitUntil } as Pick<ExecutionContext, "waitUntil">, waitUntil };
}

describe("/api/beacon rate limiting", () => {
	it("returns 429 without touching D1 when limit() fails", async () => {
		const limit = vi.fn(async () => ({ success: false }));
		const { db, prepare } = mockDb();
		const { ctx, waitUntil } = ctxMock();
		const res = await handleBeaconRequest(
			req({ "cf-connecting-ip": "203.0.113.9" }),
			{ DB: db, BEACON_LIMITER: { limit } },
			ctx,
		);
		expect(res.status).toBe(429);
		expect(res.headers.get("Cache-Control")).toBe("no-store");
		expect(limit).toHaveBeenCalledWith({ key: "beacon:203.0.113.9" });
		expect(prepare).not.toHaveBeenCalled();
		expect(waitUntil).not.toHaveBeenCalled();
	});

	it("returns 204 when limit() succeeds, and never blocks AI crawler UAs", async () => {
		const limit = vi.fn(async () => ({ success: true }));
		const { db, prepare } = mockDb();
		const { ctx, waitUntil } = ctxMock();
		const res = await handleBeaconRequest(
			req({ "User-Agent": "Mozilla/5.0 GPTBot/1.2", "cf-connecting-ip": "203.0.113.9" }),
			{ DB: db, BEACON_LIMITER: { limit } },
			ctx,
		);
		expect(res.status).toBe(204);
		expect(prepare).toHaveBeenCalled();
		expect(waitUntil).toHaveBeenCalled();
	});

	it("fails open when limit() throws or the header is missing", async () => {
		const limit = vi.fn(async () => {
			throw new Error("down");
		});
		const { db } = mockDb();
		const { ctx } = ctxMock();
		const res = await handleBeaconRequest(req(), { DB: db, BEACON_LIMITER: { limit } }, ctx);
		expect(res.status).toBe(204);
		expect(limit).toHaveBeenCalledWith({ key: "beacon:anonymous" });
	});

	it("does not invoke the limiter for OPTIONS or GET", async () => {
		const limit = vi.fn(async () => ({ success: false }));
		expect(
			(await handleBeaconRequest(req({}, "OPTIONS"), { BEACON_LIMITER: { limit } })).status,
		).toBe(204);
		expect(
			(await handleBeaconRequest(req({}, "GET"), { BEACON_LIMITER: { limit } })).status,
		).toBe(405);
		expect(limit).not.toHaveBeenCalled();
	});

	it("normalizes IPv6 to /64 and keeps IPv4", () => {
		const a = normalizeRateLimitKey("2001:DB8:1:2:3:4:5:6");
		expect(a).toBe("beacon:2001:db8:1:2::/64");
		expect(normalizeRateLimitKey("2001:db8:1:2::9")).toBe(a);
		expect(normalizeRateLimitKey("2001:db8:0001:0002:ffff::1")).toBe(a);
		expect(normalizeRateLimitKey("2001:db8:1:3::1")).not.toBe(a);
		expect(normalizeRateLimitKey("::1")).toBe("beacon:0:0:0:0::/64");
		expect(normalizeRateLimitKey("198.51.100.7")).toBe("beacon:198.51.100.7");
		expect(normalizeRateLimitKey("::ffff:198.51.100.7")).toBe("beacon:::ffff:198.51.100.7");
		expect(normalizeRateLimitKey(null)).toBe("beacon:anonymous");
	});
});
