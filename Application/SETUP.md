# HRMS Mobile Application — Full Setup Guide

Complete setup guide for running, configuring, testing, and building the **HRMS Mobile App** (`Application/`) built with **Expo SDK 58**, **Expo Router**, **React Native 0.88**, **React 19**, and **Redux Toolkit (RTK Query)**.

For folder rules and architecture conventions, see [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

## 1. Prerequisites

- **Node.js**: `20+` (verified on `v22.17.0`) and **npm**
- **Git**
- **Backend HRMS server** running (FastAPI at `http://127.0.0.1:8000` locally, or your HTTPS production domain)
- **For Android/iOS device testing**:
  - Physical device with **Expo Go** or a **development build** (`eas.json` → `development`)
  - For push notifications / standalone APK builds: **Firebase `google-services.json`** and an **Expo / EAS account**
- **For local Android emulator / native builds (optional)**: Android Studio (SDK + emulator) or Xcode (macOS)

---

## 2. Clone & Install Dependencies

From the repository root:

```bash
cd Application
npm install
```

> **Note:** After pulling updates that add or update native modules (such as `expo-secure-store`), always re-run `npm install` and rebuild your APK/dev client — an OTA JS reload alone will not include new native code.

---

## 3. Environment Configuration (`.env`)

1. Copy the example env file:
   ```bash
   cp .env.example .env
   ```
   On Windows PowerShell:
   ```powershell
   Copy-Item .env.example .env
   ```

2. Set `EXPO_PUBLIC_API_URL` (must include `/api/v1` and **no** trailing slash):
   ```env
   EXPO_PUBLIC_API_URL=http://127.0.0.1:8000/api/v1
   ```

### Which URL to Use?
| Target | `EXPO_PUBLIC_API_URL` |
| --- | --- |
| **Expo Web (same PC)** | `http://127.0.0.1:8000/api/v1` |
| **Android Emulator** | `http://10.0.2.2:8000/api/v1` |
| **iOS Simulator** | `http://127.0.0.1:8000/api/v1` |
| **Physical Phone (same Wi-Fi)** | `http://<YOUR_PC_LAN_IP>:8000/api/v1` (bind backend with `--host 0.0.0.0`) |
| **Physical Phone (remote tunnel)** | `https://<your-tunnel-url>/api/v1` |
| **Preview / Production APK** | `https://hrms.yourdomain.com/api/v1` (**HTTPS required**) |

> **Important (`src/constants/env.ts`):**
> - In **development (`__DEV__`)**, if `EXPO_PUBLIC_API_URL` is blank, it falls back to `http://127.0.0.1:8000/api/v1`.
> - In **preview/production release builds**, if `EXPO_PUBLIC_API_URL` is missing, the app **throws an error intentionally** so you never ship a broken/tunnel URL.

### Backend CORS Requirement (for Expo Web)
In the **root backend `.env`**, make sure `CORS_ORIGINS` includes your Expo Web origin (e.g., `http://localhost:8081` or `http://localhost:19006`). Android/iOS native APKs do not enforce browser CORS. The backend already exposes `X-Unread-Count` for the notification badge.

---

## 4. Firebase Push Notifications (`google-services.json`)

`google-services.json` is **ignored by Git** (`Application/.gitignore`) because it contains Firebase project credentials.

- **Local builds:** Place your Android `google-services.json` at:
  ```text
  Application/google-services.json
  ```
  The package name in Firebase must match `app.json` → `expo.android.package`: **`com.turtu.hrms`**.
- **EAS cloud builds:** Upload it as a file environment variable/secret in EAS instead of committing it to Git:
  ```bash
  eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment production
  ```

---

## 5. Secure Token Storage (`expo-secure-store`)

Authentication tokens are stored using [src/lib/secure-storage.ts](./src/lib/secure-storage.ts):
- **Android / iOS:** Hardware-backed **`expo-secure-store`** (Keystore / Keychain) — persists login sessions across app restarts.
- **Web:** `window.localStorage` (with an in-memory fallback for non-browser contexts).

The `expo-secure-store` config plugin is already registered in `app.json`. Because it is a **native module**, you must build a new APK/dev client after installing it.

---

## 6. Start the Backend Server

From the repository root (`hrms/`):

```powershell
# Local PC / Emulator / Web
.\venv\Scripts\uvicorn.exe main:app --reload --host 127.0.0.1 --port 8000

# Physical phone on same Wi-Fi
.\venv\Scripts\uvicorn.exe main:app --reload --host 0.0.0.0 --port 8000
```

Verify the API is reachable:
```bash
curl http://127.0.0.1:8000/health
```

---

## 7. Run the Mobile App Locally

From `Application/`:

```bash
# Start Metro / Expo dev server (scan QR code in Expo Go)
npm start

# Run directly on target platform
npm run android
npm run ios
npm run web
```

Clear Metro cache if `.env` changes aren't picked up:
```bash
npx expo start --clear
```

---

## 8. Typecheck & Lint

```bash
npm run typecheck    # Runs tsc --noEmit (must exit 0)
npm run lint         # ESLint check
```

> **Known note:** `npm run lint` currently fails because ESLint `9.x` expects a flat config (`eslint.config.*`), while the project still has legacy `.eslintrc.json`. Use `npm run typecheck` to verify TypeScript cleanly until the ESLint config is migrated.

---

## 9. Build Android APK / Production App (EAS Build)

Build profiles are defined in [eas.json](./eas.json):
- `development` — internal dev client (`developmentClient: true`)
- `preview` — internal APK/IPA for QA testing
- `production` — release build with `autoIncrement: true`

### Step-by-step
1. **Install & log in to EAS CLI:**
   ```bash
   npm install -g eas-cli
   eas login
   ```

2. **Configure `EXPO_PUBLIC_API_URL` for EAS builds:**
   ```bash
   # Preview
   eas env:create --name EXPO_PUBLIC_API_URL --value https://hrms.yourdomain.com/api/v1 --environment preview

   # Production
   eas env:create --name EXPO_PUBLIC_API_URL --value https://hrms.yourdomain.com/api/v1 --environment production
   ```

3. **Run the build:**
   ```bash
   # Internal testing APK
   eas build --platform android --profile preview

   # Production build
   eas build --platform android --profile production
   ```

4. **Check `app.json` before public store release:**
   - Update `"name"` (currently `"Application"`) and `"slug"` if branding for Play Store / App Store.
   - Confirm `"android.package": "com.turtu.hrms"`.
   - Keep `"permissions"` limited to location and notifications (already configured).

---

## 10. Git & Tracked Files

`Application/` is tracked in the root repository. [Application/.gitignore](./.gitignore) excludes sensitive and generated files:
- `node_modules/`, `.expo/`, `dist/`, `web-build/`
- `.env`, `.env*.local` *(only `.env.example` is tracked)*
- `google-services.json`
- `*.jks`, `*.p8`, `*.p12`, `*.key`, `*.mobileprovision`
- `*.bak`, `android/`, `ios/`

Never force-add (`git add -f`) `.env`, signing keys, or `google-services.json`.

---

## 11. Troubleshooting

| Issue | Fix |
| --- | --- |
| **`EXPO_PUBLIC_API_URL must be configured for release builds`** | Set `EXPO_PUBLIC_API_URL` in EAS Build environment variables (for `preview`/`production`) and rebuild. |
| **Network error on physical phone** | Use your PC's Wi-Fi LAN IP (not `127.0.0.1`), run uvicorn with `--host 0.0.0.0`, and allow port `8000` in Windows Firewall. |
| **Network error on Android emulator** | Use `http://10.0.2.2:8000/api/v1` instead of `127.0.0.1`. |
| **`.env` change not taking effect** | Restart with `npx expo start --clear`. |
| **Logged out or `expo-secure-store` native error** | Rebuild the APK/dev client after installing `expo-secure-store` (`eas build` or `npx expo run:android`). |
| **401 Unauthorized after password change** | Expected — backend enforces mandatory JWT `ver` claim and invalidates old tokens. Log in again. |
| **CORS / missing unread badge on Expo Web** | Add your Expo Web URL to `CORS_ORIGINS` in the backend `.env` and restart the backend. |
| **EAS build fails on `google-services.json`** | Ensure `Application/google-services.json` exists locally or is uploaded via EAS file env variable (`GOOGLE_SERVICES_JSON`). |
