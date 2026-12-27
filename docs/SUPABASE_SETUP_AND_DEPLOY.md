# Supabase Setup, Local Sync, GitHub Push & Vercel Deployment Guide

## Step 1 — Create Free Supabase Project
1. Go to https://supabase.com and sign in (Free Plan — zero cost).
2. Click **New Project**:
   - Name: `saitm-transport`
   - Region: **Mumbai (ap-south-1)** (fastest for Gurugram / Delhi NCR)
   - Save your database password safely.
3. Wait ~1–2 minutes for provisioning.

## Step 2 — Run SQL Migrations
In Supabase Dashboard → **SQL Editor → New Query**:
1. Paste and run [001_saitm_schema.sql](file:///i:/LEARNING%20REACT/college-transport-managementv2/college-transport/supabase/migrations/001_saitm_schema.sql).
2. Paste and run [002_rls_policies.sql](file:///i:/LEARNING%20REACT/college-transport-managementv2/college-transport/supabase/migrations/002_rls_policies.sql).

## Step 3 — Connect Localhost to Supabase
In Supabase Dashboard → **Project Settings → API**, copy:
- **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
- **service_role (secret)** key → `SUPABASE_SERVICE_ROLE_KEY` *(NEVER expose this with `NEXT_PUBLIC_`!)*

Add them to `college-transport/.env.local`:
```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key_here
```

## Step 4 — Upload All Your Local Data to Supabase
Run this single command from `college-transport/`:
```powershell
npm run sync:supabase
```
It reads `.local-mock-db.json` and `.saitm-local-state.json` and uploads all your routes, stops, vehicles, drivers, students (with login emails, bcrypt passwords, pickup stops, and hosteler flags), bookings, attendance, calendar rules, overrides, exam periods, coordinators, and driver permissions into Supabase!

Verify rows appear in Supabase → **Table Editor** (`routes`, `route_stops`, `students`, `profiles`, `vehicles`, `bookings`).

## Step 5 — Optional: Free 7 PM IST Web Push Keys
```powershell
npx web-push generate-vapid-keys
```
Add `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:transport@saitm.ac.in`, and a random `CRON_SECRET` to `.env.local` and Vercel.

## Step 6 — Push to Your Existing GitHub Repo (Only When Ready)
> Never commit `.env.local`, `.local-mock-db.json`, or `.saitm-local-state.json` (all are in `.gitignore`).

```powershell
cd "i:\LEARNING REACT\college-transport-managementv2\college-transport"
git status
git add .
git commit -m "Upgrade SAITM Transport Portal: maroon theme, routes/stops, coordinators, exams, Supabase schema"
git push origin main
```

## Step 7 — Deploy on Vercel
In Vercel → **Project → Settings → Environment Variables**, add:
- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXTAUTH_SECRET` (generate a fresh secret for production)
- `NEXTAUTH_URL` = `https://your-production-domain.vercel.app`
- `APP_TIMEZONE` = `Asia/Kolkata`
- `USE_LOCAL_MOCK` = `false`
- `NEXT_PUBLIC_LOCAL_DEMO` = `false`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET` (optional)

Then trigger a redeploy in Vercel.
