-- ============================================================================
-- Migration: 0001_phase2_mcp_support.sql
-- Target Database: daca-crm (f9e43c8a-ba37-46ca-b3b1-f0fb6583401a)
-- Policy: STRICTLY ADDITIVE & NON-DESTRUCTIVE.
--   - Never drops, renames, or alters existing production columns on
--     `clients` or `appointments` powering https://daca.me/support/.
--   - `CREATE TABLE IF NOT EXISTS clients` and `appointments` mirror the exact
--     production `sqlite_master` DDL so local `wrangler d1 migrations apply --local`
--     and CI create an identical schema while acting as a safe no-op in prod.
-- ============================================================================

-- 1. Production baseline guard (no-op on live daca-crm; bootstraps local/CI D1)
CREATE TABLE IF NOT EXISTS clients (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	phone TEXT NOT NULL,
	email TEXT,
	address TEXT,
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS appointments (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	ticket_number TEXT UNIQUE NOT NULL,
	client_id INTEGER REFERENCES clients(id),
	service_type TEXT NOT NULL,
	device_model TEXT,
	issue_description TEXT NOT NULL,
	appointment_date DATE NOT NULL,
	appointment_time TIME NOT NULL,
	status TEXT DEFAULT 'SCHEDULED',
	quote_amount DECIMAL(10, 2),
	paid_amount DECIMAL(10, 2) DEFAULT 0.00,
	notes TEXT,
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Additive GBP Holiday & Schedule Override Table (America/Chicago)
CREATE TABLE IF NOT EXISTS blackout_dates (
	blackout_date TEXT PRIMARY KEY,
	is_closed INTEGER NOT NULL DEFAULT 1 CHECK (is_closed IN (0, 1)),
	opens TEXT,
	closes TEXT,
	custom_slots_json TEXT,
	label TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT 'GBP_VERIFIED',
	created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Seed verified Dec 2026 / Jan 2027 Google Business Profile holiday overrides
INSERT OR IGNORE INTO blackout_dates (blackout_date, is_closed, opens, closes, custom_slots_json, label, source)
VALUES
	('2026-12-24', 1, NULL, NULL, NULL, 'Christmas Eve (Closed)', 'GBP_VERIFIED'),
	('2026-12-25', 1, NULL, NULL, NULL, 'Christmas Day (Closed)', 'GBP_VERIFIED'),
	('2026-12-31', 1, NULL, NULL, NULL, 'New Year''s Eve (Closed)', 'GBP_VERIFIED'),
	('2027-01-01', 1, NULL, NULL, NULL, 'New Year''s Day (Closed)', 'GBP_VERIFIED'),
	('2027-01-18', 0, '18:30', '20:00', '["18:30","19:15","20:00"]', 'Martin Luther King Jr. Day (Evening appointments: 6:30 / 7:15 / 8:00 PM)', 'GBP_VERIFIED');

-- 3. Additive Opaque Booking Handle Table (Zero PII & Zero Sequential ID Enumeration)
CREATE TABLE IF NOT EXISTS mcp_booking_handles (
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
);

CREATE INDEX IF NOT EXISTS idx_mcp_booking_handles_ticket
	ON mcp_booking_handles(ticket_number);

-- 4. Additive Edge Per-IP Rate Limit Table ($0/month D1-backed)
CREATE TABLE IF NOT EXISTS mcp_rate_limits (
	rate_key TEXT PRIMARY KEY,
	window_start INTEGER NOT NULL,
	request_count INTEGER NOT NULL DEFAULT 1
);

-- ============================================================================
-- ROLLBACK NOTES (Non-Destructive to Production `clients` and `appointments`):
-- To roll back ONLY the additive Phase 2 MCP tables without affecting live
-- `daca.me/support` or `daca.me/admin` records:
--
--   DROP INDEX IF EXISTS idx_mcp_booking_handles_ticket;
--   DROP TABLE IF EXISTS mcp_booking_handles;
--   DROP TABLE IF EXISTS blackout_dates;
--   DROP TABLE IF EXISTS mcp_rate_limits;
--
-- NEVER drop `clients` or `appointments`.
-- ============================================================================
