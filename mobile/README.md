# ShyPy mobile

The ShyPy app for Android and iOS: React Native with Expo SDK 58, expo-router and TypeScript (strict).

## Run it

```bash
cd mobile
npm install
cp .env.example .env        # set EXPO_PUBLIC_API_URL if the API is not on localhost:8080
npm start                   # then press a (Android), i (iOS) or w (web)
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | port 8080 (or `EXPO_PUBLIC_API_PORT`) on the computer that runs `expo start` | Base URL of the Go API, without `/v1` |

A real phone on the same Wi-Fi needs no setting: the app uses the address it loaded the bundle from. Set `EXPO_PUBLIC_API_URL` only when the API runs somewhere else.

## Calls are always real

Voice and video use LiveKit (WebRTC). A call either carries real audio or fails to connect: there is no simulated session.

- **Development build:** `npx expo run:android` or `npx expo run:ios` (or `npx eas-cli@latest build --profile development`). Voice and video through LiveKit's native module, with background audio and the speaker switch.
- **Expo Go:** it has no WebRTC module, so the call runs in LiveKit's browser client inside a WebView (`src/voice/webview/`, mounted by `<VoiceHost />` in the root layout). Real voice in calls and live rooms, and real video: the WebView becomes a transparent layer over the call screen and draws each picture in the window `VideoSurface` leaves for it, so on that screen the other person's picture sits between the top bar and the controls instead of filling it. The system picks the audio route (the loudspeaker), there is no camera preview before asking, and the call stops when the app goes to the background. Development bundles only.
- **Web:** calls work in the browser through `livekit-client`.
- **Anything else:** `connect()` rejects and the call screen says it could not connect.

`src/voice/webview/livekitUmd.ts` is a packed copy of `livekit-client` for that WebView. After upgrading `livekit-client`, run `npm run voice-bridge` from the repository root.

The `android/` and `ios/` folders are generated. Never edit them by hand: change `app.json` and its config plugins.

## Checks

```bash
npm run typecheck     # tsc --noEmit
npm run export:web    # bundles every route, catches import errors
npm run lint
```

## Layout

| Path | What lives there |
| --- | --- |
| `src/app/` | Routes (expo-router). One file per screen, named in the table below |
| `src/ui/` | The component library. Screens import from `@/ui` only |
| `src/theme/` | Design tokens, generated from `design/tokens.json` by `node tools/sync-tokens.mjs`, and `useTheme()` |
| `src/i18n/` | `en/<namespace>.json` and `hi/<namespace>.json`, one file per area |
| `src/api/` | `client.ts` (fetch wrapper), `auth.ts`, then one module per area |
| `src/state/` | zustand stores (session, overlays, call, requests, badges) and the react-query client |
| `src/realtime/` | WebSocket client |
| `src/voice/` | `createVoiceSession()` over LiveKit: native, browser, or a hidden WebView in Expo Go. Never simulated |
| `src/features/<area>/` | Components and hooks that belong to one area |
| `src/lib/` | Storage, connectivity, auth gate, layout constants |

## Routes

| Screen | Route file |
| --- | --- |
| O1 Splash | `src/app/index.tsx` |
| O2–O8 | `src/app/(onboarding)/{welcome,code,age,rules,profile,interests,permissions}.tsx` |
| H1, H7, K1, M1, P1 (tabs) | `src/app/(tabs)/{index,carousel,clubs,chats,profile}.tsx` |
| H2 Filters, H6 Search | `filters.tsx`, `search.tsx` |
| H3, H4, H5 | `topic/new.tsx`, `topic/[id]/index.tsx`, `topic/[id]/promote.tsx` |
| C3, C4 (+C5, C6), C7, C8 | `call/connecting.tsx`, `call/[id].tsx`, `call/rate.tsx`, `call/history.tsx` |
| K2, K3, K5, K6, K4 | `club/[id]/index.tsx`, `club/new.tsx`, `club/[id]/members.tsx`, `club/[id]/settings.tsx`, `room/[id].tsx` |
| M2, M3 | `chat/[id].tsx`, `activity.tsx` |
| P2, P3, P4, P5 | `user/[id].tsx`, `profile/edit.tsx`, `faves.tsx`, `visitors.tsx` |
| P6–P9 | `settings/{index,privacy,notifications,account,blocked,grievance,consents}.tsx` |
| S1, S2 | `plus.tsx`, `coins.tsx` |
| R3 | `restricted.tsx` |

C1, C2, S3, R1, R2 and the mini call bar are global overlays in `src/features/`, mounted once in `src/app/_layout.tsx` and opened through `useUI()`.

## Icons

`src/ui/icons.ts` is generated from `design/src/icons.mjs`. After adding an icon to the design file, regenerate it from the `mobile` folder:

```bash
node -e "import('../design/src/icons.mjs').then(({ICONS})=>{let o='// Generated from design/src/icons.mjs. Do not edit by hand.\nexport const ICONS = {\n';for(const[k,v]of Object.entries(ICONS))o+='  '+k+': '+JSON.stringify(v)+',\n';require('fs').writeFileSync('src/ui/icons.ts',o+'} as const;\n\nexport type IconName = keyof typeof ICONS;\n')})"
```
