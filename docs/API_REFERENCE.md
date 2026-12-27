# SAITM College Bus Booking & Attendance — API Reference

All endpoints enforce server-side authentication (`lib/apiAuth.ts`) and route-scoped authorization (`lib/permissions.ts`).

| Endpoint | Methods | Roles | Purpose |
|---|---|---|---|
| `/api/auth/[...nextauth]` | `GET, POST` | Public | NextAuth credentials auth (bcrypt + forcePasswordChange + coordinatorRoutes) |
| `/api/student/status` | `GET` | `student` | My Bus Details (route, stop, seq, pickup time), availability, active exams, coordinator status |
| `/api/booking` | `POST` | `student` | Next-day booking validated via `calendarService.ts` |
| `/api/booking/batch` | `POST` | `student` | Exam-period multi-day booking with per-date validation & feedback |
| `/api/booking/history` | `GET` | `student, incharge` | Booking history (previous complete month + current month) |
| `/api/routes` | `GET, POST` | Any / `incharge` | List & upsert routes with stops |
| `/api/stops` | `GET, POST, PATCH, DELETE` | Any / `incharge` | Manage stops; safe delete refuses to orphan assigned students without `reassignToStopId` |
| `/api/stops/reorder` | `POST` | `incharge` | Atomic sequence reorder preserving stable stop IDs |
| `/api/calendar` | `GET, POST, PATCH, DELETE` | Any / `incharge` | Permanent weekly/date rules & auto-expiring temporary overrides |
| `/api/exam-periods` | `GET, POST, PATCH` | Any / `incharge` | Exam period CRUD + student eligible calendar |
| `/api/coordinators` | `GET, POST, DELETE` | `incharge` | Assign/revoke route-scoped student coordinators |
| `/api/driver-permissions` | `GET, POST, DELETE` | `incharge` | Grant/revoke permanent, single-day, or specified-days driver attendance permissions |
| `/api/hostelers` | `GET, PATCH` | `incharge` | Manage permanent regular hosteler status |
| `/api/attendance` | `GET, POST` | `driver` | Driver stop-ordered roster + permission-enforced attendance marking |
| `/api/attendance/shared` | `GET, POST` | `incharge, coordinator, driver` | Single shared stop-ordered attendance workspace + single-day notes + manual add |
| `/api/attendance/whatsapp` | `GET` | `incharge, coordinator, driver` | Generates exact SAITM WhatsApp attendance share message from persisted data |
| `/api/passwords` | `GET, POST` | Any (`self`) / `incharge` (`admin_reset`) | Self password change + incharge reset with temp password & force change |
| `/api/audit-logs` | `GET` | `incharge` | View recent audit trail |
| `/api/notifications/subscribe` | `GET, POST, DELETE` | Any | Web Push subscription management & delivery logs |
| `/api/cron/booking-reminder` | `GET` | `CRON_SECRET` Bearer | Daily 7 PM IST reminder sender with eligibility & duplicate checks |
| `/api/daily-dashboard` | `GET` | `incharge` | Existing daily dashboard summary + vehicle/student views |
| `/api/clubbing` | `POST` | `incharge` | Existing clubbing flow (preserved) |
| `/api/vehicle-status` | `POST` | `incharge` | Existing Sent / Not Sent marking (route-scoped) |
| `/api/students` | `GET, POST, PATCH` | `incharge` | Route-scoped students + stop & hosteler assignment |
| `/api/drivers` | `GET, POST, PATCH` | `incharge` | Route-scoped drivers |
| `/api/vehicles` | `GET, POST, PATCH` | Any (`GET`) / `incharge` | Route-scoped vehicles |
| `/api/non-working-days` | `GET, POST, DELETE` | Any / `incharge` | Legacy holiday API (preserved) |
| `/api/reports/monthly` | `GET` | `incharge` | Existing PDFKit monthly report (preserved) |
