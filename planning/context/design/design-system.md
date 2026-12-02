# Design system

Source: `inputs/prototype.html`, app stylesheet and view functions. Design values below describe the approved prototype. D5, D10, and D11 record production changes where applicable.

## Palette

| CSS token | Light | Dark |
| --- | --- | --- |
| `--page` | `#EEF3F0` | `#0A1411` |
| `--surface` | `#FDFEFC` | `#101C18` |
| `--surface-2` | `#EEF4F0` | `#162721` |
| `--ink` | `#14302A` | `#E4EEE9` |
| `--muted` | `#55685F` | `#9DB3A9` |
| `--line` | `#D5E2DA` | `#26392F` |
| `--accent` | `#17734B` | `#4CB383` |
| `--on-accent` | `#F2F7F4` | `#06140F` |
| `--danger` | `#9F2F2A` | `#F59589` |
| `--on-danger` | `#FFF5F4` | `#290A07` |
| `--deep` | `#0F4D3F` | `#1E5C47` |
| `--on-deep` | `#F2F7F4` | `#EAF3EE` |
| `--chip` | `#DCEDE3` | `#1B3A2D` |
| `--chip-ink` | `#0F4D3F` | `#BFE3CF` |
| `--bezel` | `#14302A` | `#2B3D36` |
| `--shade` | `rgba(20, 48, 42, 0.16)` | `rgba(0,0,0,.5)` |
| `--scrim` | `rgba(12, 30, 25, 0.42)` | `rgba(0,0,0,.6)` |

Use `--danger` and `--on-danger` for the final deletion confirmation button.

Dark colors follow system preference unless the `data-theme` selector specifies a theme. The prototype provides no theme toggle. The bezel and simulated device chrome belong to the walkthrough.

## Type and geometry

- Display stack (`--display`) is Readex Pro, IBM Plex Sans Arabic, Tahoma, sans-serif. Body stack (`--text`) is IBM Plex Sans Arabic, Tahoma, Segoe UI, sans-serif. Both web fonts load weights 400, 500, 600, and 700.
- Hero is 28px/600 with 1.35 line height. Screen and event heading is 22px/600 with 1.4 line height. Sheet title is 19px. Header is 17px/600. Primary CTA is 16px/600 and secondary is 15px/600.
- Lead is 15px at 1.75 line height. Notes are 13.5px at 1.7. Small copy is 13px at 1.6. Event card titles are 14.5px/600, reminder card titles use 500, metadata is 12.5px, and badges are 12px/600. Selection chips are 14px.
- Gregorian day numbers are 15px/600 and Hijri numbers are 10px. Both, the OTP field, and the demo clock use tabular numerals. Detail dates and countdowns lack an explicit tabular rule.
- Use 16px radii for buttons and option groups, 14px for cards, inputs, and notes, 12px for cells and segmented tracks, and 10px for the app mark. Pills are fully rounded. Icon buttons are 40×40px. Sheet top corners are 26px, with a 44×5px handle.
- The general focus outline is 3px solid accent with a 2px offset and a 10px radius. Inputs use an accent border on focus. Use safe-area padding and keep the action footer outside the scrolling content.
- Motion uses ease-out for content entry at .28s, sheet rise at .24s, and banner drop at .35s. These animations apply under `prefers-reduced-motion: no-preference`.

## Components and calendar

Use the shared header, back and settings icon buttons, primary and secondary buttons, inline links, grouped option rows, checkbox marks, selection chips, note, event cards, status strip, detail rows, bottom sheet, toast, and notification banner. Reminder cards have dashed borders and a secondary surface. The demo shows a simulated system permission alert. Production uses the device prompt under D11.

| Badge | Prototype style |
| --- | --- |
| نشر | Chip background and chip ink |
| نفاذ | Deep background and on-deep text |
| طرح للاستطلاع | Transparent with accent text and a 1.5px inset accent outline |
| انتهاء الاستطلاع | Accent background and on-accent text |
| تذكير | Surface background, muted text, and a 1px inset line outline |

The calendar starts in list view with «الجاية» and «آخر 30 يوم». The month view uses a seven-column Gregorian grid, secondary Hijri day numbers, month arrows, and a selected-day agenda below. Days show up to three 5×5px dots. Regular dots use accent and selected-day dots use on-accent. Today uses accent on the Gregorian number. The selected cell uses accent fill and on-accent date text.

The prototype has no type-specific dot colors, hollow dots, amber closing dot, changed-deadline badge style, Hijri-first control, swipe, or split view. D10 requires «تغيّر الموعد» without prescribing a new token. D12 defers the extra controls in the earlier brief. The sample sync text is replaced by actual status in R10.
