# Design system

The client HTML supplies the production palette. D24 and D25 record the palette, brand name, and primary CTA.

## Palette

The app uses dark colors on every device. Use the accent for primary buttons, focus outlines, and the landing eyebrow. Use the chip background and text for selected options and steps.

| CSS token | Value |
| --- | --- |
| `--page` | `#0A1411` |
| `--surface` | `#101C18` |
| `--surface-2` | `#162721` |
| `--ink` | `#E4EEE9` |
| `--muted` | `#9DB3A9` |
| `--line` | `#26392F` |
| `--accent` | `#4CB383` |
| `--on-accent` | `#06140F` |
| `--deep` | `#1E5C47` |
| `--on-deep` | `#EAF3EE` |
| `--chip` | `#1B3A2D` |
| `--chip-ink` | `#BFE3CF` |
| `--bezel` | `#2B3D36` |
| `--shade` | `rgba(0,0,0,.5)` |
| `--scrim` | `rgba(0,0,0,.6)` |

Cards use either surface with a line border. Use muted text for secondary details and control outlines. The muted and ink contrast ratios on the lighter surface are 7.02:1 and 13.15:1. The focus outline has 6.00:1 contrast on that surface.

| Use | Text or indicator | Background | Contrast |
| --- | --- | --- | --- |
| Primary button and selected calendar date | On-accent | Accent | 7.25:1 |
| Selected chip and step | Chip ink | Chip | 8.94:1 |
| Today and calendar selection outline | Accent | Surface 2 | 6.00:1 |
| Publication and success | `#91D6AF` | Chip | 7.36:1 |
| Effective date | On-deep | Deep | 6.93:1 |
| Deadline warning and urgency | `#E7D78E` | `#30342B` | 8.78:1 |
| Neutral badge | Muted | Surface 2 | 7.02:1 |
| Destructive action | Page | `#F3A4A0` | 9.48:1 |

## Type and geometry

Use Noto Naskh Arabic for display text and Noto Sans Arabic for body text and controls. Use tabular numerals for dates and sign-in codes.

The type scale is 14, 16, 17, 20, 24, 29, and 35px. The hero title uses `clamp(32px, 6vw, 56px)`. Body text uses a 1.7 line height and headings use 1.3.

Use the 14px card radius and keep the action footer outside scrollable content. Use a 3px focus outline with a 2px offset. On the landing phone, pause motion on hover and focus. If the device requests reduced motion, show the first screen.

## Components and calendar

The month view shows Gregorian days in a seven-column grid with secondary Hijri numerals. The selected day shows its agenda beneath the grid. Keep the next deadline above the grid on phones. Use labels alongside status colors in the agenda and on detail pages.

Production uses the device notification prompt under D11. D10 requires the label «تغيّر الموعد». D12 defers the extra calendar controls in the earlier brief.
