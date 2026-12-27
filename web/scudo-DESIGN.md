# Design System Inspired by Setter (for Scudo)

Made with the davinci skill from five reference screenshots. We took the system (colour, type, dots, layout), not the content: the pictures, words and mark are Scudo's own.

## 1. Visual Theme & Atmosphere
Loud, witty and exact. Full-width slabs of candy pink, hot orange and near-black carry very few words, a thin flared serif, and pictures built entirely from round dots. It feels like a print poster that happens to be software.

**Key Characteristics**
- Each section is one flat colour, edge to edge, with no gaps between sections
- Every illustration is dots on a 10px grid: ink body, one highlight tone, one small accent
- 3D pieces are lit from the upper left and dithered, never blurred or shaded smoothly
- Large, tight, light serif headlines, two lines at most
- One floating black navigation pill
- Black buttons with a trailing arrow
- Lime is a spotlight: one or two uses per screen
- Dot fields fade in by growing, not by transparency

## 2. Color Palette & Roles
### Primary
- **Ink** `#1A181D`: text, dark sections, primary buttons, dot art bodies
- **Pink** `#FFB3E7`: hero, cards, the demo stage
- **Orange** `#FE4B20`: closing section, "caught", dot fields
### Accent Colors
- **Lime** `#F1FD55`: the thing to look at, on ink only
- **Yellow** `#FFDF57`: keyhole, "suspicious"
- **Ember** `#C9330F`: dots on orange, addresses in code
### Interactive
- **Primary** ink with cream text. **On dark** pink with ink text. **In the demo** orange with ink text
- **Selected row** `#F4FFA3`. **Focus** 3px ink ring, lime on dark
### Neutral Scale
- **Cream** `#FFF6F1`, **Sand** `#F6E7E0`, **Muted on dark** `#B9ADB5`, **Muted on light** `#6D6268`
### Surface & Borders
- **White** `#FFFFFF`: app window, report. **Blush** `#FFDEF3`: quiet panels. **Peach** `#FFEFE8`: result box. **Line** `#E3D5D0`

## 3. Typography Rules
### Font Family
- **Primary (display):** `Hedvig Letters Serif` (optical size 24), "Iowan Old Style", Georgia, serif
- **Secondary (UI/body):** `Instrument Sans`, "Helvetica Neue", Arial, sans-serif
- **Code:** `DM Mono`, Menlo, monospace
### Hierarchy
| Role | Font | Size | Weight | Line Height | Letter Spacing | Notes |
|---|---|---|---|---|---|---|
| Display 1 | Hedvig | 48 to 96px | 400 | 0.98 | -0.055em | Hero only |
| Display 2 | Hedvig | 40 to 66px | 400 | 1.02 | -0.05em | Section titles |
| Heading 3 | Hedvig | 30px | 400 | 1.08 | -0.045em | Cards, report groups |
| Body Large | Instrument | 20px | 400 | 1.45 | -0.025em | Under headlines |
| Body Regular | Instrument | 18px | 400 | 1.45 | -0.025em | Everything else |
| Link | Instrument | 18px | 400 | 1.45 | -0.025em | Pink on hover in the nav |
| Input | Instrument | 18px | 400 | 1.45 | -0.025em | Placeholder in muted |
| Caption | DM Mono | 15px | 400 | 1.5 | 0 | Files, addresses, commands |
### Principles
- The serif speaks, the sans explains. Never set a paragraph in the serif
- Hierarchy comes from size, not weight. The serif has one weight
- Weight 600 is only for a hit row, a finding title or a small list heading
- Keep headlines under eight words, and supporting text to one or two sentences
- Mono only for real code, files and addresses
- Sentence case everywhere

## 4. Component Stylings
### Buttons
| Property | Primary | Secondary / Ghost | Tertiary |
|---|---|---|---|
| Background | `#1A181D` | none | none |
| Text Color | `#FFF6F1` | `#1A181D` | `#1A181D` |
| Padding | 0 22px | 0 22px | 11px |
| Border Radius | 5px | 5px | 0 |
| Border | none | 1px `#1A181D` | none |
| Font | Instrument 18px / 400 | same | same |
| Height | 51px | 51px | 48px |
| Line Height | 1.45 | 1.45 | 1.45 |
| Hover State | arrow moves 4px right | same | underline |
| Active State | moves 1px down | same | same |
### Cards & Containers
| Property | Standard Card | Feature Card (Wide) | Highlighted Container |
|---|---|---|---|
| Background | orange, pink or cream | pink stage, white window | `#F4FFA3` |
| Text Color | ink | ink | ink |
| Padding | 30px | 56px 72px 0 | 15px 13px |
| Border Radius | 10px | 10px | 6px |
| Border | none | none | none |
| Box Shadow | none | none | none |
| Width | one third | full container | full column |
### Inputs & Forms
- **Text Input:** cream tray, 8px radius, 6px padding around a 51px button, placeholder `#6D6268`; focus is a 3px ink ring; disabled is 70% opacity
- **Input Label:** spoken label only, as the placeholder and button say enough
- **Input Helper Text:** errors in lime on an ink box, 5px radius
### Navigation
- **Primary Navigation:** fixed ink pill, centred, 28px from the top, 8px radius, 10px padding
- **Navigation Link:** cream, no underline, pink on hover

## 5. Layout Principles
### Spacing System
Base unit 4px. Scale: 4, 6, 10, 16, 24, 30, 36, 48, 56, 72, 112. Up to 16 inside components, 24 to 56 inside sections, 72 to 112 between sections.
### Grid & Container
Max width 1360px with 48px sides. Three equal cards; two halves for the demo and closing. Hero and section titles are centred; the closing and the report are left aligned.
### Whitespace Philosophy
Few words and a lot of flat colour. If a section feels empty, make its picture bigger. Do not add text.
### Border Radius Scale
4px nav button and tab, 5px button, 6px row and code, 8px nav and input, 10px card and window, 50% dots.

## 6. Depth & Elevation
| Level | Treatment | Use |
|---|---|---|
| Flat | Colour change only | Sections, cards |
| Subtle | 1px `#E3D5D0` line | Inside the app window |
| Base | Dot field behind a flat panel | Hero, demo stage, closing |

## 7. Do's and Don'ts
### Do
- Show the product with real screenshots, taken by `web/tools/shots.js`
- Fill whole sections with one flat colour
- Build every illustration on the 10px dot grid
- Light the art from the upper left, and use one highlight tone
- Keep lime on ink, or use lime wash behind ink text
- Keep each section to one idea and one picture
- Use an orange verdict only for "caught"
- Say what Scudo cannot do, briefly
### Don't
- Don't add shadows, blur or smooth gradients
- Don't use stock photos or glossy 3D renders
- Don't put lime text on pink, cream or white
- Don't make the serif bold
- Don't write a third sentence under a headline
- Don't outline cards on coloured sections
- Don't write "safe" in a verdict

## 8. Responsive Behavior
### Breakpoints
| Name | Width | Key Changes |
|---|---|---|
| Mobile | up to 640px | Nav keeps the mark and button; wall narrows to 20px |
| Tablet | 641 to 900px | Cards, demo and report become one column |
| Desktop | 901 to 1360px | Full layout |
| Wide | over 1360px | Container stops growing, colour stays full width |
### Touch Targets
Minimum 44px, recommended 51px, at least 10px apart.
### Collapsing Strategy
The hero scene keeps its height and crops its sides. Cards stack. Pictures move above text. The wall always stays vertical, because it is the story.

## 9. Agent Prompt Guide
### Quick Color Reference
- Text and buttons `#1A181D`, hero `#FFB3E7`, alarm `#FE4B20`, page `#FFF6F1`, spotlight `#F1FD55`, warning `#FFDF57`
### Iteration Guide
1. Use `#1A181D` for text, never pure black.
2. Set headlines in Hedvig Letters Serif 400 at -0.05em.
3. Set everything else in Instrument Sans 18px at -0.025em.
4. Give each section one flat background from the palette.
5. Draw new art in `web/tools/art.py`, and run it to rebuild `web/art.js`.
6. Use letters for dots: `k` ink, `h` highlight, `y` accent, `p` second tone.
7. Change art colours with `--k`, `--h`, `--y` and `--p` on the parent, not in the art.
8. End buttons that lead somewhere with the arrow icon.
9. Use 10px radius for cards, 5px for buttons, and no shadows.
10. Keep one accent moment per screen.
11. Animate only the thrown key, the attack bar and the current step. Turn all of it off for reduced motion.
12. Show what untrusted code produced as plain text, never as HTML.
