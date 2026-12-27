# Android App — Installable PWA & Capacitor APK Packaging Guide

## 1. Installable PWA (Ready Today)
Configured files:
- `public/manifest.json` (SAITM maroon `#7f1d2d` theme, `standalone` mode, `192px` & `512px` St. Andrews crest icons)
- `public/sw.js` (offline static shell + Web Push notification handler)
- `components/PwaRegister.tsx` (automatic registration in `app/layout.tsx`)

Students on Android Chrome can open the portal → tap **⋮ Menu** → **Install app / Add to Home screen**.

## 2. Optional Native Android APK (Capacitor)
No fake download button is shown in the UI until an APK is genuinely built and hosted.

To package the live HTTPS portal into a signed Android APK:
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "SAITM Bus" "in.ac.saitm.transport" --web-dir=out
```
Configure `capacitor.config.ts` with `server: { url: "https://YOUR_VERCEL_URL", cleartext: false }` so all server-side Next.js API routes and NextAuth sessions continue working seamlessly.

Then:
```bash
npx cap add android
npx cap open android
```
In Android Studio: **Build → Generate Signed Bundle / APK → APK (release)**.

### Security Rules
- **NEVER** commit `.jks` / `.keystore` signing files or passwords to Git.
- Back up your keystore securely so future app updates can be signed with the same key.

### Notification Comparison
| Feature | Android Chrome PWA | Native Capacitor APK |
|---|---|---|
| 7 PM IST Web Push | Supported (Chrome/Edge) | Requires Firebase Cloud Messaging (free tier) |
| App icon & splash screen | Supported | Supported |
| Zero app-store fee | Yes | Yes (sideloaded APK) |
| Automatic instant updates | Yes (every deploy) | Only when web URL is wrapped |
