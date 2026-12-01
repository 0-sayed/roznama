# Product

## Problem and audience

Saudi rules appear in Umm Al-Qura. Draft regulations and their consultation deadlines appear in Istitlaa. People must revisit both sites to spot new material, distinguish publication from legal effect, and notice deadline changes. The deck describes this problem on pp. 2–3.

The audience includes individuals who want to know when rules affect them or comment on a proposal, business owners preparing for changes, and specialists such as lawyers, compliance officers, and researchers. The pilot serves the owner and colleagues. [Deck p. 4, D1.]

## Position and V1 scope

رصد → تنظيم → تذكير. Monitor the two official sources, organize dates around the user's choices, and send reminders before the chosen dates. Roznama is a tracking and reminder tool. A legal library, analysis, and consulting are outside its scope. [Deck pp. 5–8, 19–21.]

| In V1 | Outside V1 |
| --- | --- |
| iPhone-first Home Screen web app with an Arabic RTL experience. | Native App Store or Google Play apps, paid plans, and paid subscriptions. |
| UQN publication and effective dates. Istitlaa consultation openings and closing dates. Filter by official classification and event type. | Full law library, impact analysis, text comparisons and diffs, legal advice, and consultations. |
| In-app agenda and month view, Gregorian and Hijri dates, official links, and evidence for legal effective dates. | Extra calendar filters, Hijri-first toggle, swipe navigation, and desktop split view. See D12. |
| Account-saved choices, Google and email code sign-in, push or email reminders, and deadline-change handling. | Additional portals and separate Android or desktop launch gates. |
| Optional Apple calendar subscription under D13. Internal `/admin` for source and delivery failures. | None for signup: D16 makes it open. |

## Screen journey

| # | Screen or state | User action |
| --- | --- | --- |
| 1 | Home | Learn what both portals cover and start building before sign-in. |
| 2 | Builder | Choose UQN categories, Istitlaa sectors, or both. Choose event types. The prototype uses the category groups in place of a separate source picker. |
| 3 | Help sheet | Read a short explanation and close it without losing selections. |
| 4 | Reminders | Pick one or more lead times before effective and closing dates, or clear them. |
| 5 | Save calendar | Use Google or enter a six-digit code sent to the email address. Save choices to the account. |
| 6 | Notifications | Open from the iPhone Home Screen and choose push or email. The user can continue to the calendar without enabling push. |
| 7 | Calendar | Browse upcoming events, the last 30 days, or a Gregorian month with Hijri day numbers. |
| 8 | Event detail | Open from a card or notification, read both dates, and follow the official link. |
| 9 | Settings | Edit choices, lead times, or reminder channel. View the account email, manage the optional calendar feed, or delete the calendar. |
| 10 | Empty calendar | See that monitoring is active and widen the choices. The list tabs and individual dates also have empty states. |

The screen sequence follows the prototype `JUMPS` and deck pp. 8–18. D11 sets the production iPhone setup hint. D5 adds the live nineteenth sector.

## Success

The first release succeeds when users can understand and complete selection, dates are accurate, and reminders arrive when due. The deck sets no numeric thresholds or launch date. [Deck p. 22.]
