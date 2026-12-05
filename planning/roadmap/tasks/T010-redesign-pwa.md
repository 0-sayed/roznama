# T010 PWA redesign

## Goal

Make it easier for Saudi lawyers to install Roznama, receive reminders, and see their next regulatory date in the Arabic RTL calendar.

## Scope (in)

- Replace text glyph icons with Phosphor icons. Point Back and previous month right, next month and send left, and external links up-left. Keep expand and collapse vertical. Replace the oversized builder help glyphs.
- Show «ثبّت التطبيق» in mobile headers. Show install cards after builder choices, during notification setup, and in Settings. Chromium uses the native install prompt when available and shows Chrome menu steps while waiting. On iOS, illustrate Share (under `•••` in the iOS 26 compact layout), «إضافة إلى الشاشة الرئيسية», and «إضافة» with «فتح كتطبيق ويب» on. Guide WhatsApp, Instagram, and Facebook users to Safari or Chrome. Hide install controls when standalone or after `appinstalled`. «لاحقاً» hides only cards for 14 days on that device.
- Enable push when the browser provides a secure context, service workers, `PushManager`, and `Notification`. Require standalone on iOS and iPadOS, including iPadOS with a Mac user agent. Register the service worker wherever secure service workers are supported. Allow `*.notify.windows.com` through the existing push endpoint safeguards.
- Explain the permission prompt before the tap that invokes it. Show platform-specific recovery steps after denial and offer email when configured.
- Add «أضف لتقويم Google» beside Apple Calendar. Use `https://calendar.google.com/calendar/r?cid=` plus the encoded `webcal` URL. Preserve the copy-link option and explain Other calendars → + → From URL on a computer. Set the expectation that Google refreshes in about a day, with variable timing.
- Use self-hosted Noto Naskh Arabic for headings and law titles and Noto Sans Arabic for body and controls. Remove IBM Plex Sans Arabic and Readex Pro. Use tabular dates, a 14/16/17/20/24/29/35px scale, `clamp(32px, 6vw, 56px)` for the hero, and line heights of 1.7 for body and 1.3 for headings.
- Generate the navy rounded-square calendar artwork from a checked-in script. Use a cream leaf, two binding rings, and a brass date dot. Provide SVG and 32px ICO favicons, an opaque 180px Apple touch icon, 192px and 512px standard PNGs, a 512px maskable PNG with its motif inside the 80% safe zone, and a monochrome icon.
- On phones, show the next matching consultation deadline or effective date above the month grid. Shorten the landing page. Use wide desktop layouts for landing, calendar, Settings, and builder. Show a dismissible three-card welcome at the first signed-in calendar visit on a device. Cover the calendar, reminders and install, and the calendar feed. Store dismissal on the device.

### Palette and theme rendering

| Token      | Light     | Dark      |
| ---------- | --------- | --------- |
| Primary    | `#183B59` | `#9CC9F0` |
| Accent     | `#8A5214` | `#F4BE72` |
| Background | `#F7F5EF` | `#101820` |
| Surface    | `#FFFFFF` | `#19242E` |
| Text       | `#192630` | `#F3F5F4` |
| Muted      | `#51606C` | `#ADB9C2` |
| Success    | `#176248` | `#84D6B0` |
| Warning    | `#795400` | `#F8D67A` |
| Danger     | `#A42F39` | `#FFA1A7` |
| Line       | `#E3DFD3` | `#3B4854` |

Use `#101820` text on dark primary. Reserve the accent for deadlines and effective dates in the interface. Use a stronger border for controls that need 3:1 contrast. Keep the device theme applied before paint. Set both manifest colors to the light background.

## Exclusions

Deployment, indexing, official source ingestion changes, auth changes, and calendar feed protocol changes.

## Requirement IDs

R1, R4, R7–R14, R31–R32. The T010 owner brief extends push support and wide layouts. D22 amends D11 for in-app browser install guidance. D23 amends D13 for Google Calendar subscriptions. See the [owner decisions](../../context/decisions.md).

## Sources

[Requirements](../../context/business/requirements.md), [decisions](../../context/decisions.md), [design system](../../context/design/design-system.md), and the T010 owner brief.

## Ownership

Own the shared interface, landing, onboarding, calendar, Settings, push setup and endpoint allowlist, PWA assets, and affected tests. Reuse the existing session, preferences, and feed contracts.

## Acceptance evidence

- Run [the T010 evidence spec](../../../tests/e2e/t010-evidence.spec.ts) with `T010_EVIDENCE_DIR=/tmp/roznama-t010-evidence`. It captures Chromium at 1440 × 900 and iPhone WebKit at 390 × 844 in both themes. It saves screenshots under `screens/` and Chromium Impeccable reports under `detector/`.
- Capture the landing, builder and help, Chrome and Safari install help, welcome, month view, Settings and feed, and notification permission before the prompt and after denial. Use an inert calendar feed URL.
- Record fixture results for RTL navigation, install states and snooze, push capabilities and permission recovery, Google Calendar and feed rotation, responsive layouts, and welcome dismissal. Record WCAG AA contrast measurements in the existing browser checks.

### Measured results

- `pnpm validate` passed with 210 unit tests. `pnpm licenses:check` and all 87 integration tests passed.
- Playwright reported 183 passed and 29 skipped across `chromium-desktop` and `iphone-webkit`.
- The T010 evidence spec passed all four cases and captured 40 screenshots.

### Accepted device coverage gap

The owner verifies native installation and push after deployment on physical devices with Android Chrome, iOS Safari, and Windows Edge. CI covers browser fixtures and emulation.

## Blockers

None for local completion.

## Done definition

Pass local checks and review the evidence. Tick T010, set its diagram class to `done`, and run the roadmap check again.
