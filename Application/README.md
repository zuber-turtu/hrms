# HRMS Mobile Application

A cross-platform mobile client for the HRMS built with **Expo**, **Expo Router**, **React Native**, and **Redux Toolkit (RTK Query)**, following the strict 3-tier architecture:
`routes -> features -> shared -> theme`.

## Features

- **Authentication (`auth`)**: Secure JWT login with official work credentials, automatic token storage, and session logout.
- **Dashboard (`home`)**: System connectivity, welcome card, and organization overview.
- **Attendance & Clock-in (`attendance`)**:
  - Live clock status & active shift duration timer.
  - One-tap Clock In / Clock Out with Work Mode toggle (Office / WFH).
  - Recent attendance logs with daily hours worked.
- **Leave Management (`leaves`)**:
  - Live leave quota balances (Casual, Sick, Privilege, Comp-off).
  - Leave application submission with date ranges and reasons.
  - History of submitted requests with review status badges (`pending`, `approved`, `rejected`).
- **Payroll & Payslips (`payroll`)**:
  - Monthly salary slips overview with days worked and net salary.
  - Detailed earnings and deductions itemization.
- **Compliance & Documents (`documents`)**:
  - Uploaded KYC and employment certificates status.
  - Rejection feedback and approval tracking.
- **Employee Profile (`profile`)**:
  - Department, designation, official email, bank details, and compliance navigation.

## Project Structure

```
Application/
├── app/                      # Thin routes only (no logic/styling/fetching)
│   ├── _layout.tsx           # Root store & theme provider
│   ├── (auth)/               # Unauthenticated route group
│   │   ├── _layout.tsx
│   │   └── login.tsx
│   └── (app)/                # Authenticated route group
│       ├── _layout.tsx
│       ├── documents.tsx     # My documents screen
│       └── (tabs)/           # Main bottom tab bar
│           ├── _layout.tsx
│           ├── index.tsx     # Home
│           ├── attendance.tsx # Attendance
│           ├── leaves.tsx    # Leaves
│           ├── payroll.tsx   # Payroll
│           └── profile.tsx   # Profile
├── src/
│   ├── theme/                # Design tokens & ThemeProvider
│   ├── components/
│   │   ├── themed/           # ThemedText, ThemedView
│   │   ├── layout/           # Screen, Stack, Row, Card, Divider
│   │   └── ui/               # Button, TextInput, Badge, Sheet
│   ├── icons/                # Icon wrapper & curated SVG/Unicode icons
│   ├── features/             # Isolated feature domain modules
│   │   ├── auth/
│   │   ├── home/
│   │   ├── attendance/
│   │   ├── leaves/
│   │   ├── payroll/
│   │   ├── profile/
│   │   └── documents/
│   ├── store/                # Redux Toolkit store & root reducer
│   ├── services/             # Base RTK Query API client (JWT Bearer injection)
│   ├── hooks/                # Cross-feature utility hooks (debounce, mounted)
│   ├── lib/                  # Storage, date & currency formatters, env
│   ├── constants/            # Routes, config, env URLs
│   └── types/                # API & navigation types
└── docs/
    └── ARCHITECTURE.md       # Architecture principles & quality rules
```

## Getting Started

For the full setup guide (`.env`, Firebase `google-services.json`, physical device/emulator URLs, `expo-secure-store`, EAS APK builds, and troubleshooting), see **[SETUP.md](./SETUP.md)**.

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Configure Environment**:
   ```bash
   cp .env.example .env
   ```

3. **Run Expo Server**:
   ```bash
   npm start
   ```

4. **Check Types & Lint**:
   ```bash
   npm run typecheck
   npm run lint
   ```
