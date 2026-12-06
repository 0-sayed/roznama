# Design system

The client HTML supplies the production palette. D24–D26 record the palette, brand name, and primary action.

## Palette

The app defaults to dark on every device. The header toggle and Settings can select light for the current device. The server applies the device choice before paint. Browser theme color and installed app manifest colors stay dark. Use the accent for primary buttons, focus outlines, and the landing action. Use the chip background and text for selected options and steps.

| CSS token | Dark | Light |
| --- | --- | --- |
| `--page` | `#0A1411` | `#EEF3F0` |
| `--surface` | `#101C18` | `#FDFEFC` |
| `--surface-2` | `#162721` | `#EEF4F0` |
| `--ink` | `#E4EEE9` | `#14302A` |
| `--muted` | `#9DB3A9` | `#55685F` |
| `--line` | `#26392F` | `#D5E2DA` |
| `--accent` | `#4CB383` | `#17734B` |
| `--on-accent` | `#06140F` | `#F2F7F4` |
| `--deep` | `#1E5C47` | `#0F4D3F` |
| `--on-deep` | `#EAF3EE` | `#F2F7F4` |
| `--chip` | `#1B3A2D` | `#DCEDE3` |
| `--chip-ink` | `#BFE3CF` | `#0F4D3F` |
| `--bezel` | `#2B3D36` | `#14302A` |
| `--shade` | `rgba(0,0,0,.5)` | `rgba(20,48,42,0.16)` |
| `--scrim` | `rgba(0,0,0,.6)` | `rgba(12,30,25,0.42)` |

Cards use either surface with a line border. Use muted text for secondary details and control outlines. On surface 2, ink contrast is 13.15:1 in dark mode and 12.67:1 in light mode.

| Use | Dark foreground on background | Light foreground on background | Dark contrast | Light contrast |
| --- | --- | --- | --- | --- |
| Primary button and selected calendar date | On-accent on accent | On-accent on accent | 7.25:1 | 5.40:1 |
| Selected chip and step | Chip ink on chip | Chip ink on chip | 8.94:1 | 8.02:1 |
| Today and focus outline | Accent on surface 2 | Accent on surface 2 | 6.00:1 | 5.25:1 |
| Publication and success | `#91D6AF` on chip | `#176248` on chip | 7.36:1 | 6.00:1 |
| Effective date | On-deep on deep | On-deep on deep | 6.93:1 | 9.00:1 |
| Deadline warning and urgency | `#E7D78E` on `#30342B` | `#405527` on `#E7EEDC` | 8.78:1 | 6.93:1 |
| Neutral badge | Muted on surface 2 | Muted on surface 2 | 7.02:1 | 5.33:1 |
| Destructive action | Page on `#F3A4A0` | Surface on `#A12D25` | 9.48:1 | 7.12:1 |

Use the accent for focus, today, selected dates, and upcoming deadline text in both themes.

## Type and geometry

Use Noto Naskh Arabic for display text and Noto Sans Arabic for body text and controls. Use tabular numerals for dates and sign-in codes.

The type scale is 14, 16, 17, 20, 24, 29, and 35px. The hero title uses `clamp(32px, 6vw, 56px)`. Body text uses a 1.7 line height and headings use 1.3.

Use the 14px card radius and keep the action footer outside scrollable content. Use a 3px focus outline with a 2px offset. On the landing phone, pause motion on hover and focus. If the device requests reduced motion, show the first screen.

## Components and calendar

The month view shows Gregorian days in a seven-column grid with secondary Hijri numerals. The selected day shows its agenda beneath the grid. Keep the next deadline above the grid on phones. Use labels alongside status colors in the agenda and on detail pages.

Production uses the device notification prompt under D11. D10 requires the label «تغيّر الموعد». D26 adds «الكل», «أم القرى», and «استطلاع» as a source filter. The agenda, month grid, and next deadline use the same selection. D12 defers the other calendar controls in the earlier brief.
