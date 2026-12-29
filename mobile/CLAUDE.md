# ShyPy mobile: rules for working in this folder

Expo SDK 58, expo-router, TypeScript strict, npm. Read `AGENTS.md` too: Expo APIs change every SDK, so check the docs (`npx @expo/agent-cli docs:search <query>`) before using an Expo or React Native API from memory, and install packages with `npx @expo/agent-cli install <pkg>`.

## Before you build a screen

1. Read its spec `docs/screens/<ID>.md` (generated from the PRD) and look at `design/screens/light/<ID>-*.svg`.
2. Find its route file in `README.md`. Routes live in `src/app/`. Replace the `StubScreen` body, keep the first-line comment with the screen ID.
3. Reuse `@/ui` components. Add a new shared component to `src/ui/` only when two areas need it. Otherwise put it in `src/features/<area>/`.

## Hard rules

- **Colours and sizes come from the theme.** `const { c, border, motion } = useTheme()`, or import `border`/`motion` from `@/theme` directly (they do not change with the theme). Never write a hex value, a `borderWidth` number or an animation `duration` in a screen: use `c.*`, `border.*` and `motion.*`. White on `bg="night"` or `bg="brand"` screens is the only exception. All of it is generated from `design/tokens.json` — change that file and run `npm run tokens`, never edit `src/theme/tokens.ts`.
- **Every string goes through i18n**, in `src/i18n/en/<namespace>.json` and `src/i18n/hi/<namespace>.json` in the same change. Namespaces: `common`, `onboarding`, `home`, `calls`, `clubs`, `chats`, `profile`, `money`, `safety`. Keep keys alphabetical. Use `const { t } = useTranslation('home')` and `t('common:retry')` for shared ones. Layouts must fit longer Hindi text: no fixed widths on text.
- **Server state lives in react-query**, never in zustand. Put endpoint functions and their types in `src/api/<area>.ts` and hooks in `src/features/<area>/`. Paths are passed without `/v1`: `api.get('/topics')`. The contract is `docs/api.md`.
- **Limits and prices are remote config.** Read them with `useLimit('key', prdDefault)` or `useConfig()`. The server enforces them; the app only reflects them.
- **Every screen handles four states:** loading (`Skeleton`/`SkeletonList`, no full-screen spinner), error (`ErrorRetry`), empty (`EmptyState` with one action) and offline (`useOnline()` to disable network actions; the banner is global).
- **Accessibility:** every `Pressable` has `accessibilityRole` and a label, touch targets are at least 44 pt, text scales to 200%, and colour is never the only signal (add an icon, text or weight).
- **Report and Block** are two separate, labelled actions wherever another user's content appears: `useUI().openReport(...)` and `useUI().openBlock(...)`.
- **Never open ShyPy Plus during a call or a safety flow.** Hide entry points for releases that have not shipped behind `useConfig().features`.
- Analytics events carry the screen ID. Never log message text, topic text or audio.

## Shared building blocks

- `@/ui`: `Screen`, `TopBar`, `Text`, `Icon`, `Button`, `IconButton`, `Avatar`, `Cover`, `Card`, `Chip`, `ChipFlow`, `Tag`, `Field`, `Toggle`, `Checkbox`, `Radio`, `Segments`, `Tabs`, `ListGroup`, `ListRow`, `SectionLabel`, `Sheet`, `Dialog`, `Stars`, `RatingText`, `Coin`, `CoinPill`, `Logo`, `Skeleton`, `SkeletonList`, `EmptyState`, `ErrorRetry`.
- `@/state`: `useAuth` (session, `bootstrap`), `useMe`, `useConfig`, `useIsPlus`, `useLimit`, `useUI` (toasts and overlays), `toast()`, `useCall`, `useRequests`, `useBadges`, `queryClient`.
- `@/realtime/socket`: `socket.on(type, handler)`, `socket.send(type, data)`, `useSocketEvent(type, handler)`.
- `@/voice`: `createVoiceSession()`, `voiceAvailable()`.
- `@/lib/online`: `useOnline()`. `@/lib/layout`: `useTabBarSpace()` (the floating tab bar covers the bottom of
  every tab screen: pad scroll content and anything pinned low by this much). `@/lib/a11y`: `useReduceMotion()`,
  `useReduceTransparency()`. `@/lib/storage`: `prefs`, `secure`.

## Navigation

`router.push('/topic/' + id)` from `expo-router`. The auth gate in `src/lib/gate.ts` owns redirects between sign-in, onboarding, the restriction screen and the tabs. After an onboarding step succeeds call `useAuth.getState().setOnboardingStep(next)` and navigate to the next step.

## Done means

`npm run typecheck` and `npm run export:web` pass, and both languages have every new key.
