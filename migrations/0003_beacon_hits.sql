-- ============================================================================
-- Migration: 0003_beacon_hits.sql
-- Target Database: daca-crm (f9e43c8a-ba37-46ca-b3b1-f0fb6583401a)
-- Policy: STRICTLY ADDITIVE & NON-DESTRUCTIVE.
--   - Zero PII, zero cookies, zero IP storage, zero fingerprinting.
--   - Aggregated daily counters keyed by (day, page, event, ref_host, bot).
-- ============================================================================

CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, page TEXT NOT NULL, event TEXT NOT NULL, ref_host TEXT NOT NULL, bot TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (day, page, event, ref_host, bot)) WITHOUT ROWID;
