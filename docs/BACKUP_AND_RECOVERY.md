# Supabase Free Plan — Backup, Recovery & Inactivity Pause Guide

## 1. Free-Tier Inactivity Pausing
Supabase Free Plan projects automatically **pause after 7 days of inactivity**.
Do **not** rely on artificial keep-alive hacks.

### How to resume a paused Supabase database
1. Log in to https://supabase.com/dashboard.
2. Select your SAITM Transport project.
3. Click **Restore / Resume Project**.
4. Wait ~1–2 minutes until status shows **Active (Healthy)**.
5. Verify by opening the app and checking `/api/daily-dashboard`.

## 2. Portable PostgreSQL Backups (`pg_dump`)
Because the schema in `supabase/migrations/001_saitm_schema.sql` uses standard PostgreSQL 15+, you can back up and migrate to **any** PostgreSQL provider (Neon, Railway, self-hosted Postgres, etc.).

```bash
# Export schema + data (replace with your direct Postgres connection string)
pg_dump "$SUPABASE_DB_URL" --no-owner --no-acl -f saitm_backup_$(date +%F).sql
```

Recommended cadence: export weekly during active semesters and keep encrypted copies in Google Drive / institutional storage.

## 3. Restore / Migrate to Another Provider
```bash
psql "$NEW_POSTGRES_URL" -f supabase/migrations/001_saitm_schema.sql
psql "$NEW_POSTGRES_URL" -f supabase/migrations/002_rls_policies.sql
psql "$NEW_POSTGRES_URL" -f saitm_backup_YYYY-MM-DD.sql
```

## 4. Google Sheets Read-Only Fallback
The original Google Sheets workbook is **never modified or deleted** by `scripts/migrateSheetsToSupabase.ts`. Retain it as a read-only archive until final production sign-off.
