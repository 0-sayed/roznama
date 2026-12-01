# Requirements

Screen IDs refer to the [prototype inventory](../design/inventory.json). D-entries refer to the [owner decisions](../decisions.md).

## Screens

| ID | Screen | Requirement |
| --- | --- | --- |
| R1 | Home | Explain both sources and offer one primary action to start building before sign-in. Use the single production iPhone setup hint in D11. |
| R2 | Builder | Show separate UQN category and Istitlaa sector groups. Provide «الكل», collapsed groups with five initial rows, and expand and collapse actions. Apply the 10 and 19 live values in D5. |
| R3 | Builder | Preselect «لوائح وأنظمة», «قرارات مجلس الوزراء», «الصحة», «المال والرقابة», and all four event types. Require at least one category or sector across both groups and at least one event type. Clear individual selections when «الكل» is selected. |
| R4 | Help | Open four event explanations, two source explanations, and one explanation for each UQN category. Use all 16 prototype titles and bodies and dismiss with «فهمت». Istitlaa sectors share one explanation. |
| R5 | Reminders | Offer 30, 14, 7, and 1 day before legal effect, with 7 days selected. Offer 7 days, 3 days, and «24 ساعة» before closing, with 3 days selected. Allow multiple or zero choices per group. D21 sets send times. |
| R6 | Sign-in | Offer Google or a six-digit code after setup. Show the destination email, allow changing it, and save the draft on successful sign-in. Load the saved choices on another device when the user signs in. |
| R7 | Notifications | Show the setup and channel choices. On iPhone, invoke the system permission prompt only after a tap inside the installed Home Screen app. Offer email when push is declined or unavailable. Allow entry to the calendar without push. |
| R8 | Calendar list | Show upcoming events in date order and the last 30 days newest first, excluding past reminder cards. Group by month and date, show both dates, and respect account choices. Upcoming same-day order: reminder, closing, effect, publication, opening. |
| R9 | Calendar month | Show Gregorian months with smaller Hijri day numbers, month arrows, and a selected-day list below. Use the same same-day order as the upcoming list. Default to today in the current month and to day one in other months. |
| R10 | Calendar health and empty states | Replace the demo sync strip with actual freshness. Use the full empty state when both upcoming and recent lists are empty. Offer wider choices and distinguish empty tabs and days from a failed sync. |
| R11 | Event detail | Show the title, event type, both dates, all-day label, official source, classification, and entity when present. Show the applicable evidence clause or consultation window, scheduled lead times, and the D15 disclaimer. A reminder card opens its parent event. |
| R12 | Official CTA | Open the official UQN decision or Istitlaa project. Use the participation CTA only while the project actually accepts comments. The prototype simulates the visit and can offer participation on a closed opening event. The official project state governs production eligibility. |
| R13 | Settings | Reuse the builder and reminders screens for edits. Apply saved edits immediately to the calendar and reminder eligibility. Show read-only account email and push, email, or off. Offer a test notification when push is active. |
| R14 | Calendar subscription | Under D13, let a signed-in user add the feed to Apple Calendar, copy the link for Google or Outlook, or rotate it to stop the old URL. Use stable event UIDs, all-day `VALUE=DATE` entries, and account filters. |
| R15 | Deletion | Ask for confirmation, return to home on completion, remove saved choices, and stop reminders. Revoke sessions, push subscriptions, and feed access as specified in [security](../technical/security.md). |

Screen evidence: `inputs/prototype.html` (`V`, `TERMS`, `events`, `monthView`, `sheetHtml`), deck pp. 8–18, and D5, D11–D15. The prototype's immediate-save settings text and deck p. 17 govern R13. Its alternative save toast mentions the next sync.

## Fetch, comparison, and delivery

| ID | Job | Requirement |
| --- | --- | --- |
| R16 | Source fetch | Poll both portals on D8's Riyadh schedule. Accept a protected manual trigger. Use the RSS-first and HTTP GET recipes in [sources](sources.md) and record each source result independently. |
| R17 | Source fetch | Treat partial traversal, malformed responses, unexpected empty results, and taxonomy drift as warnings or failures. Retain last good data and freshness on failure. Keep verified but unclassified items available to users who follow all categories for that source, per deck p. 20. |
| R18 | Change detection | Use stable source IDs to compare snapshots. Detect first sightings, date changes, and status changes including reopenings. Keep polling recently closed projects. Never infer closure or deletion from absence in a result. |
| R19 | Change detection | On a verified closing-date change, keep both dates, show «تغيّر الموعد», and supersede pending reminders for the old schedule. Notify affected users per D10. |
| R20 | Backfill | Ingest initial loads and re-syncs silently. Update dates and pending reminders without generating notifications from the backfill. D20 sets immediate notices for new publications and status updates. |
| R21 | Reminder planning | Generate lead-time reminders only for known dates and enabled event types that match user choices. Show applicable future reminder cards. Recompute pending sends when source dates or preferences change. |
| R22 | Reminder dispatch | Every 15 minutes, claim due work with a database lock. Deduplicate by event ID, schedule version, lead time, recipient, and channel. Recheck eligibility and the current version before sending. Expire stale sends and retry transient failures within a bounded window. |
| R23 | Notifications | Deliver through the selected push or email channel, or skip if off. Link notifications directly to the correct detail view. A foreground banner opens the same event. Expose email as the user-selected fallback when push is unavailable. |
| R24 | Notifications | Record delivery attempts and provider acceptance separately from any claim of receipt. Retire push endpoints on terminal 404 or 410 responses. Test the notification link on the owner's iPhone and the browser flows with Playwright WebKit on Linux. |
| R25 | Admin | Show each source's last attempt and last success, errors and partial data, unknown legal dates and mismatches, taxonomy drift, and dispatch or delivery failures. Offer a manual fetch. Continue publishing verified records independently of warnings. |
| R26 | Backup | Create a daily PostgreSQL backup, retain 14 days, and copy off-host. Test restoration during handover. |

Job evidence: D2–D4, D8–D11, [deck](../sources/inputs/deck.pdf) pp. 19–20, and [source notes](sources.md).

## Dates and quality

| ID | Area | Requirement |
| --- | --- | --- |
| R27 | Publication | Use the official source publication date. Keep publication distinct from legal effect. Continue showing publication when legal effect is unknown. |
| R28 | Legal effect | Read widget 77's date and corroborate it with the verbatim clause. Accept a clear explicit date, explicit effect on publication, or an unambiguous interval from official publication. For a missing or conflicting date, ambiguous or phased wording, or PDF-only evidence, show «غير محدد في النص», log a warning, and suppress the effective event and reminders. |
| R29 | Consultation dates | Preserve Arabic Hijri source dates and join Gregorian dates by `IdUnique`. Use guarded Umm Al-Qura conversion when an English date is missing. Flag invalid or conflicting dates. Preserve date-only precision and leave the source cutoff time unspecified. |
| R30 | Calendar arithmetic | Store legal calendar days as Gregorian dates and preserve the reported source representation. Display both calendars using Umm Al-Qura conversion where needed. Do arithmetic on calendar days. Use Asia/Riyadh for comparisons and reminder times so a user's device time zone cannot move an event to a different date. |
| R31 | Accessibility and RTL | Use logical layout and RTL navigation. Keep code and email fields LTR. Provide labels, visible focus, keyboard access, dialog focus and dismissal, readable contrast, and event text alongside color. Respect reduced motion. |
| R32 | Performance | Serve calendar reads from PostgreSQL. Fetch portals and send reminders outside user requests. Keep the mobile layout and ordinary navigation responsive. The approved sources give no numeric speed target. |
| R33 | Reliability | Keep source writes and schedule revisions consistent under retry and overlap. Preserve verified data when one source fails. Report stale syncs and missed jobs. Test date conversion around known Saudi dates and Hijri month boundaries. |

Date and quality evidence: [deck](../sources/inputs/deck.pdf) pp. 15–20, D3–D4, [prototype](../sources/inputs/prototype.html) CSS and date helpers, and [source notes](sources.md).
