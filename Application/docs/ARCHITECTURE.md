# ARCHITECTURE TEMPLATE — how the project and its files are designed

## 1. Principles
- Three layers, one direction: routes -> features -> shared.
- A file does ONE job and its name says which job.
- Shared code is earned (2+ features), never assumed.
- Routes are thin; features own their screens and logic.
- Anything used across the app lives in exactly one place.

## 2. Folder structure
```
app/                      # ROUTES ONLY
  _layout.tsx             # root providers / boot sequence
  (auth)/                 # logged-out route group
    _layout.tsx
    login.tsx
  (app)/                  # logged-in route group
    _layout.tsx
    (tabs)/               # main tab shell
      _layout.tsx
      index.tsx
      orders.tsx
      profile.tsx
    checkout.tsx          # one file per route, nothing more
src/
  theme/                  # design tokens + useTheme()
  components/
    themed/               # ThemedText, ThemedView
    layout/               # Screen, Stack, Row, Card, Divider + index.ts
    ui/                   # Button, TextInput, Badge, Sheet + index.ts
  icons/                  # Icon wrapper + curated icon exports + index.ts
  features/<name>/        # ONE domain per folder
    components/           # feature-only UI
    screens/              # full screens used by routes
    store/                # slice + selectors
    services/             # api endpoints / data access
    hooks/                # feature-only hooks
    types/                # feature types
  store/                  # root store + typed hooks
  services/               # ONE shared API client
  hooks/                  # cross-feature hooks
  lib/                    # cross-feature utilities (storage, format, env)
  constants/              # env, routes, static config
  types/                  # global types
assets/                   # images, fonts, splash
docs/                     # specs, guidelines (not shipped)
```

## 3. Dependency direction (never break)
`app`  ->  `features`  ->  `shared`  ->  `theme`
- `app/` imports screens/hooks only. No business logic, no data fetching.
- A feature imports shared code. It NEVER imports another feature's internals.
- `src/components|hooks|lib` NEVER import from `features/` or `app/`.
- `theme` imports nothing from the app.
- If feature A needs feature B, move the shared piece up to `src/`.

## 4. What goes in each file type
| File | Contains | Must NOT contain |
|---|---|---|
| `app/**/*.tsx` route | imports a screen, route params, layout config | styling, state logic, fetch |
| `features/<f>/screens/*.tsx` | screen composition, wiring hooks | low-level styled views, api calls inline |
| `features/<f>/components/*.tsx` | presentational UI for that feature | screen-level navigation, feature-agnostic logic |
| `features/<f>/store/*-slice.ts` | state shape, reducers, actions | selectors, side effects in reducers |
| `features/<f>/store/selectors.ts` | derived reads | component code |
| `features/<f>/services/*-api.ts` | endpoint definitions | UI, caching copies of data |
| `features/<f>/hooks/*.ts` | feature behaviour, effects | rendering |
| `features/<f>/types/*.ts` | types/interfaces only | runtime code |
| `src/components/*` | reusable, token-styled primitives | feature imports, route imports |
| `src/lib/*` | pure utilities, storage, formatting | React components |
| `src/constants/*` | env, routes, static values | mutable state |
| `src/store/*` | configure store, typed hooks, RootState | feature reducers defined here |
| `src/services/*` | single API client/base | endpoints (features inject them) |
| `src/types/*` | global/navigation/api envelope types | feature-specific types |

## 5. Feature module anatomy
```
src/features/orders/
  components/order-card.tsx       # OrderCard
  screens/orders-screen.tsx       # OrdersScreen
  store/orders-slice.ts           # ordersSlice
  store/selectors.ts              # selectOrders, selectOrderById
  services/orders-api.ts          # injectEndpoints(baseApi)
  hooks/use-order-filter.ts       # option: feature logic
  types/index.ts                  # Order, OrderStatus
```
Everything a feature needs lives here. A route file is then just:
```tsx
// app/(app)/(tabs)/orders.tsx
export { OrdersScreen as default } from '@/features/orders/screens/orders-screen';
```
(or import and render — either way, no logic in the route.)

## 6. Naming conventions
- Files: `kebab-case.tsx` / `kebab-case.ts`
- Components/functions: `PascalCase` / `camelCase`
- Hooks: `use-x.ts`, export `useX`
- Slices: `<feature>-slice.ts`, service: `<feature>-api.ts`
- Constants: `UPPER_SNAKE_CASE`
- Types: `PascalCase`, no `I` prefix
- Booleans: `is|has|should|can...`
- Event handlers: `handleX`, callbacks: `onX`
- Barrel files: `index.ts` only in shared folders, never in features or `app/`

## 7. File design rules (maintainability)
- One primary export per file. Name the file after it.
- Size budget: component < 200 lines, slice < 150, util module < 100.
- Exceed it -> split by responsibility.
- No kitchen-sink files. No `helpers.ts`; name it after the behaviour (`format-price.ts`, `secure-storage.ts`, `debounce.ts`).
- No circular imports. If two modules import each other, extract the shared part downward.
- No relative parent imports. Use aliases: `@/*`, `@app/*`, `@assets/*`.
- Co-locate what changes together: tests next to source, types next to the slice/component that owns them, selectors next to their slice.
- Screen = composition only. It lays out feature components and calls hooks. No inline API calls, no inline business rules.
- Components are pure/presentational. Props in, UI out. Data/effects live in hooks or screens.
- One direction of data: UI -> hook/service -> store/cache -> selectors -> UI.
- No dead code, no commented-out blocks, no TODOs in shared layers.
- Comments explain WHY (constraints, workarounds), never WHAT.
- Delete before duplicate. Reuse beats copy-paste; promote to shared.

## 8. Where state lives
| Kind | Location |
|---|---|
| Form input, toggle, open/closed | local `useState` in the component |
| Server data | query cache (single API client) |
| Session/user/tokens | auth slice |
| Cross-screen UI (cart, filters) | owning feature slice |
| Persisted secrets | secure storage, hydrated at boot into state |
| Derived values | selectors next to the slice |

- Never copy server data into a slice.
- Never read raw state shape from a component — go through a selector.

## 9. Import / export conventions
- Aliases only: `@/components/ui/button`, `@app/...`, `@assets/...`.
- Shared folders expose a barrel `index.ts`; import from the barrel.
- Features import their own files directly (no barrel clutter).
- Type-only imports marked with `type`.
- No default exports except route files (framework requirement).

## 10. Baseline quality gates (empty project must pass)
- `tsc --noEmit` clean, `strict: true`
- lint clean
- app boots: root layout -> auth group -> tab shell, no console errors
- every folder above exists with placeholder screens so routes resolve
- no relative `../../` imports
- no shared -> feature or feature -> feature imports
- no file in `app/` contains styling, state logic, or fetching
- no file over its size budget
- one concern per file; file name matches its primary export

