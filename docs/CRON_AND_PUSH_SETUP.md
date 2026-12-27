# Daily 7:00 PM IST Web Push Notifications — Zero-Cost Setup

## 1. Generate Free VAPID Keys
```bash
npx web-push generate-vapid-keys
```
Copy the generated values into `.env.local` (and later Vercel Environment Variables):
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT=mailto:transport@saitm.ac.in`
- `CRON_SECRET=<long random string>`

## 2. Honest Limitation: Vercel Hobby (Free) Cron
- Vercel Hobby allows **once-daily cron jobs**, but does **not** guarantee exact-minute execution (runs within an hourly window).
- For **reliable 7:00 PM IST (`13:30 UTC`) delivery**, trigger `/api/cron/booking-reminder` from a free external scheduler instead:

### Option A — Free GitHub Actions Schedule
Create `.github/workflows/reminder.yml` (only after pushing is approved):
```yaml
name: SAITM 7 PM IST Bus Reminder
on:
  schedule:
    - cron: '30 13 * * *' # 19:00 IST daily
jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - name: Call reminder endpoint
        run: |
          curl -sf -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" \
            "https://YOUR_PRODUCTION_DOMAIN/api/cron/booking-reminder"
```

### Option B — Free `cron-job.org`
- URL: `https://YOUR_PRODUCTION_DOMAIN/api/cron/booking-reminder`
- Schedule: Daily at `19:00` (`Asia/Kolkata`)
- Header: `Authorization: Bearer <CRON_SECRET>`

## 3. Built-In Safeguards
- Checks `evaluateDateAvailability(tomorrow)` — automatically skips Sundays, holidays, and disabled dates (respects temporary activation overrides!).
- Checks `hasSentReminderForDate(tomorrow)` — prevents duplicate notifications.
- Automatically disables expired subscriptions (`404`/`410`) and logs every run in `notification_logs`.
