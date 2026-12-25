---
name: shypy-design
description: ShyPy's visual direction ("After Hours") and the workflow for designing or restyling any screen, SVG mockup, component, illustration or marketing surface. Use before touching design/tokens.json, design/src, mobile/src/theme or mobile/src/ui, before building a new screen's UI, and whenever a design "looks generic", "looks AI-made" or needs to feel like a modern dating app for young adults.
---

# ShyPy design: "After Hours"

ShyPy should feel like the dating apps a 19-to-24-year-old in India already keeps on their home screen: warm, a bit
flirty, confident, never corporate. It is a voice-first app, so the look is about mood and conversation, not photos.

**Who it is for.** Adults aged 18–24 in India, on mid-range Android phones, late at night. ShyPy is 18+ only (PRD O4):
never design for, depict or market to anyone younger. "Young" here means college-age adults.

## What we take from other dating apps, and what we leave

Look at what works elsewhere, then make our own thing. Never reuse another app's name, logo, colours-as-signature,
layout, icons, illustrations or wording (PRD §12 risk "rejection as a copycat", Apple guideline 4.1).

| App | The principle worth learning | What we must not copy |
| --- | --- | --- |
| Tinder (2026 rebrand) | One hot signature colour balanced by cooler counter-colours, so the app carries more than one emotion. Loud, opinionated voice. | The flame, the pink-to-orange gradient, all-caps wordmark, the swipe-card deck look |
| Bumble | Flat, friendly solids and rounded shapes that feel safe and approachable, especially to women | Yellow as the brand colour, the hive/hexagon motifs |
| Hinge | Editorial restraint: big type, lots of air, prompts instead of bios, one idea per screen | The serif-on-white look, the "designed to be deleted" voice, prompt card layouts |
| Feeld | Mood through colour and darkness; a brand that feels like a place, not a tool | Its gradients and typeface |
| Gen Z behaviour in general | "Relatable imperfection": stickers, hand-placed tilt, real talk. Polished and glossy reads as fake | Meme or collage imagery we do not own |

What that becomes for ShyPy:

1. **One hot colour, one cool signal.** Lychee pink is for "do it" (Talk, Post, Send). Lime is for "yes, now"
   (available, online, live, accepted). Nothing else competes with those two.
2. **Dark is the hero theme.** Most use is at night. Design dark first, then check light. Light is warm cream, never grey.
3. **Stickers, not gloss.** Solid fills, hard offset shadows, a 1.5 px ink outline on the main action. No soft
   drop shadows, no glass, no glow, no multi-colour gradients.
4. **Words do the talking.** The topic text is the hero of every card. People are a coloured initial or an
   illustration: a face photo is never required and never the focus.

## Colour roles (values live in `design/tokens.json`, never in a screen)

| Token | Light | Dark | Use it for |
| --- | --- | --- | --- |
| `bg` | cream `#FFF6EE` | plum-black `#140A12` | Screen background |
| `surface` / `surface2` | white / peach | `#21121D` / `#301C2A` | Cards, sheets / quiet fills, quotes |
| `ink` / `ink2` / `ink3` | plum-black and two greys with a warm cast | cream and two mauves | Text, secondary text, placeholders only |
| `primary` (+`primaryInk`, `primarySoft`, `primaryText`) | lychee `#DD0F66` | `#FF4D94` | The one main action per screen, selected chips, links |
| `good` (+`goodSoft`, `goodInk`) | green dot, lime tint | lime `#C6F432` | Available, online, live, accepted, speaking |
| `accent` (+`accentSoft`, `accentInk`) | marigold | marigold | Coins, Plus, promoted topics. Money only |
| `danger` (+`dangerSoft`, `dangerInk`) | true red | coral red | End call, block, report, delete. Always with an icon and a label |
| `shadow` | ink | black | The hard sticker shadow under solid buttons |
| `brand.from → brand.to` | pink to deep berry | same | Splash, Plus hero, balance card. One hue, never two |
| `night.*` | berry to black | same | Call screens (C3–C5), identical in both themes |

Rules:

- At most one `primary` button per screen. Second actions are `outline` or `soft`; third are text links.
- Pink is never a warning and red is never decoration. If pink and red sit next to each other, one of them is wrong.
- Colour is never the only signal (PRD accessibility): pair it with an icon, a label or a shape.
- Text contrast AA (4.5:1) in both themes. White on `primary` light and dark ink on `primary` dark are pre-checked;
  re-check any new pair.
- No purple, no blue-to-purple gradients, no teal-on-navy. Those are the default "AI app" look we moved away from.

## Type

- App fonts: **Bricolage Grotesque** (800) for display, titles and numbers; **DM Sans** (400/500/700) for everything
  else; **Noto Sans Devanagari** as the Hindi fallback. Load them with `expo-font`; SVG mockups fall back to the
  system stack and tighten display tracking to imitate the feel.
- Headings are short, lower-friction and sentence case: "Enter the code", "Five rules we all keep". No all caps
  except 11–12 px section labels with +0.6 tracking.
- Sizes come from `font.size` tokens (28 / 22 / 18 / 15 / 13 / 12 / 11). Body never below 13. Layouts must survive
  Hindi strings that are 30% longer and dynamic type up to 200%.

## Shape and layout

- Radii from tokens: chips 18, fields 16, cards 22, sheets 32, buttons fully round. Nothing square.
- Main buttons are 52 high, sit on a 4 px hard shadow, and are full width at the bottom of the screen. Touch
  targets are at least 44.
- 20 px side margins, 8 px grid. Cards have a 1 px `line` border and no shadow.
- One idea per screen. If a screen needs a second scroll area or a third button row, split it or use a sheet.
- Small labels ("Plus", "LIVE", "Promoted", "Author") are sticker tags. In the app they may tilt 2–3° when they
  sit on a photo or a card corner. Never tilt anything a user has to read at length.
- Avatars are a pastel disc with the initial, or a ShyPy illustration. Online = lime/green dot. Speaking = ring.

## Motion and feel (app only)

- Fast and springy: 150–220 ms, slight overshoot on presses (scale 0.97 → 1), sheets slide with a spring.
- Haptics on the actions that matter: Talk sent, request accepted, call connected, gift sent.
- The speaking ring pulses with audio level. Nothing else loops. Respect "reduce motion".
- Skeletons, never full-screen spinners (PRD §2).

## Voice

Talk like a friend who is good at introductions: short, warm, a little cheeky, never cringe.

- Do: "Say what's on your mind", "Both said yes", "You've seen everyone for now", "Not available right now".
- Don't: exclamation marks in a row, emoji in buttons, pick-up lines, guilt ("Don't miss out!"), baby talk,
  slang that will date in six months.
- Declines never give a reason and never blame anyone. Safety copy is plain and calm.
- Every string exists in English and Hindi (`mobile/src/i18n`). Write the Hindi the way people speak it, not a
  dictionary translation.

## Slop check: fix these before you call a screen done

- [ ] More than one filled pink button, or pink used for something that is not an action or a selection
- [ ] A soft blurred shadow, a glow, glassmorphism, or a gradient with two different hues
- [ ] Purple, indigo or default blue anywhere
- [ ] A grey (not cream / not plum) background
- [ ] Three or more equal-weight cards in a row with icon + title + two lines of grey text
- [ ] Centre-aligned paragraphs longer than two lines
- [ ] A hex value typed into a screen file or component instead of a token
- [ ] Emoji used as an icon (use `design/src/icons.mjs` / `mobile/src/ui/Icon`)
- [ ] A face photo as the hero of a card
- [ ] Text that overflows in Hindi or at 200% text size
- [ ] Dark theme not checked

## Workflow

1. Read the screen's spec: `docs/screens/<ID>.md` (extracted from `ref/ShyPy PRD.md`). Every element in "Layout" must be on screen.
2. Colours, radii, sizes: change `design/tokens.json` only. Then run `node tools/sync-tokens.mjs` so
   `mobile/src/theme/tokens.ts` matches.
3. Mockups: edit `design/src/screens/<area>.mjs` using helpers from `design/src/kit.mjs`
   (`btn`, `chip`, `flow`, `card`, `group`, `topicCard`, `sheet`, `tabBar`…). Add icons to `design/src/icons.mjs`
   (24 px grid, 2 px round strokes, drawn by us).
4. Build: `node design/build.mjs` (all) or `node design/build.mjs H1 C4`. Output: `design/screens/{light,dark}/<ID>-<slug>.svg`
   and the gallery `design/index.html`.
5. Look at it, in both themes, before saying it is done:
   `chrome --headless=new --screenshot=out.png --window-size=1180,1500 "file:///…/design/index.html?area=home&theme=dark"`.
6. App UI: build from `mobile/src/ui` components and `useTheme()`; the SVG is the reference for layout and states.
7. Run the slop check above.
