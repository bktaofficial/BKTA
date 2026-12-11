# Bushra Khan Talent Agency (BKTA) — Official Android App

- **Application ID:** `com.aistudio.bkta.kqzmrt`
- **Target / Compile SDK:** Android 15 (API 35), Min SDK: Android 7.0 (API 24)
- **Architecture:** Native Kotlin Android app synced live with your Firebase & Web Portal

## Included Capabilities
1. **Live Firebase & Portal Sync:** Loads your BKTA Artist, Casting, Production, Staff, Owner, and Daily Accounts workspace.
2. **Camera & Media Chooser:** Directly upload CNIC photos, artist headshots, and audition videos from Android Camera or Gallery.
3. **Google Sign-In & Payment Redirects:** Custom Tabs & popup window support for Firebase Google Auth, JazzCash, and Easypaisa.
4. **Native Intents & Print:** Opens WhatsApp, Phone Dialer, and Google Maps natively, plus Android PrintManager support for Digital ID Cards & Agreements, and DownloadManager for PDF/Excel/Word exports.
5. **Verified App Links:** Configured for `www.bktalentagency.com` and your Cloud Run URL via `/.well-known/assetlinks.json`.

## How to Build the APK / Play Store Bundle (.aab)
1. Open the `android` folder in **Android Studio** (Ladybug or newer).
2. Wait for Gradle Sync to complete.
3. Update `BKTA_BASE_URL` in `app/build.gradle.kts` if you point it to a custom domain.
4. Click **Build > Generate Signed App Bundle / APK** to produce your release `.apk` or `.aab`.
5. *(For App Links)* Copy your release keystore SHA-256 fingerprint into `public/.well-known/assetlinks.json` (or set `ANDROID_SHA256_FINGERPRINTS` in server environment variables).
