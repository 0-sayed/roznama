Here is the complete, thoroughly verified Master Handoff Brief for Claude—zero
code, all facts, prototype details, live website findings, exact design tokens,
Arabic copy dictionary, decisions already locked in, and the only 3 tiny open
choices left. You can paste this entire document straight into Claude.

Master Project Handoff Brief — روزنامة الأنظمة السعودية (Roznama)

Context for Claude (Read First)

We have completed discovery, live research on both official Saudi government
websites, design extraction from the boss's approved prototype, and architecture
decisions. Please do not re-open settled decisions or over-engineer this
project.

What I want you to produce from this brief: Create a downloadable planning
folder called roznama-plan/ with two subfolders:

1.  business/
      - project-overview.md — Problem, audience, V1 scope, success criteria,
        and 10-screen user journey.
      - sources-and-rules.md — Live findings from both portals, official
        taxonomies, change-detection rules, and legal date accuracy rules.
      - quality-standards.md — All non-functional requirements (important: do
        NOT name this file "non-functional-requirements.md").
2.  technical/
      - design-system.md — Complete design system faithful to the boss's
        approved HTML prototype (all tokens, fonts, radii, components, motion,
        dark mode, calendar styling, and Arabic UX copy tone).
      - architecture.md — Simple self-hosted VPS monolith architecture and
        end-to-end automated data flow.
      - frontend-and-calendar.md — Arabic-first PWA (iPhone & Android) + premium
        open-source in-app dual calendar.
      - backend-and-scraper.md — Database structure, UQN & Istitlaa scraping
        approach, Arabic date extraction, change detector, and reminder
        dispatcher.
      - deployment-and-handover.md — Simple VPS deployment, cron schedule,
        backups, /admin failure page, and handover checklist for the boss.

1. Project Identity, Problem & Audience

  - Name: روزنامة الأنظمة السعودية (Saudi Regulations Calendar / Roznama).
  - Tagline: "اختار مرة، والباقي علينا." (Choose once, we handle the rest.)
  - Origin & Scale: A small, straightforward, practical tool built initially for
    my boss and his friends (Saudi lawyers / legal colleagues). It must be
    simple to build, reliable to run, easy to hand over, and clean enough to
    expand in the future (more lawyers, law firms, business owners, or
    additional Saudi portals).
  - Core Problem Solved: Lawyers check official portals manually, get busy with
    work, and forget to follow up. They miss three critical things:
    1.  What's New (الجديد): Newly published laws, regulations, and decisions on
        Umm Al-Qura, and newly opened draft consultations on Istitlaa.
    2.  What Changed (التغييرات): Istitlaa consultation deadlines that get
        extended or shortened, status changes (e.g., closed early), and laws
        transitioning into force (نافذة).
    3.  What's Expiring / Taking Effect Soon (قرب ينتهي / ينفذ): Closing
        deadlines on public consultations and delayed effective dates of
        published laws (which frequently take effect 30, 90, 120, or 180 days
        after publication).
  - Supporting Context (From Boss's Pitch Deck):
      - Istitlaa published 511 draft projects in 2025 (~10/week), including 217
        projects in Q3 2025 alone across 58 government entities, receiving
        25,017 public submissions.
      - Since 2021, Saudi Arabia has been rapidly rolling out major specialized
        legislation (Personal Status, Civil Transactions, Evidence,
        Penal/Discretionary Penalties).
      - Istitlaa already has a basic email newsletter, which confirms why a
        calendar + push-alert tool is needed: newsletters get buried in inboxes,
        don't combine both portals, don't place deadlines on a calendar, and
        don't warn lawyers about upcoming expirations or deadline extensions.
  - Product Positioning (Explicit Boundaries): Monitor (رصد) → Organize (تنظيم)
    → Remind (تذكير). It is explicitly NOT a legal library, NOT a legislative
    impact analysis tool, and NOT a legal consulting platform.
  - How V1 Success Is Measured (From Pitch Deck): Clarity of the selection
    experience, accuracy of dates, and on-time delivery of reminders—not number
    of screens.

2. Live Research Findings From the Two Official Websites

Website 1: Umm Al-Qura Official Gazette (https://www.uqn.gov.sa/)

  - Live HTTP Verification (Tested From PC): Returned 200 OK. Server headers
    confirm it runs Laravel behind Nginx (session + XSRF cookies, clean
    server-rendered HTML, no WAF block encountered from PC).
  - Release Cadence & Structure: Publishes weekly official issues (Fridays) plus
    categorized decision lists (قرارات) with individual detail pages containing
    full plain Arabic legal text and both Hijri and Gregorian publication dates.
  - Key Discovery — Built-in "نفاذ الأنظمة" Section: The live site already has a
    dedicated "نفاذ الأنظمة" (Effective Dates) section with two tabs: قادمة
    (upcoming laws showing exact live day countdowns until entry into force,
    e.g., 167 days, 37 days) and نافذة (already in force). Scraping this section
    directly provides official effective dates without needing AI/LLM parsing as
    a primary method.
  - Maintenance Risk Discovered: The site currently carries a "نسخة تجريبية"
    (Beta) tag, meaning its HTML structure may shift occasionally—making
    lightweight scrape-failure alerting essential.
  - Exact 10 Official Categories (نوع الإصدار):
    1.  لوائح وأنظمة
    2.  مراسيم ملكية
    3.  أوامر ملكية
    4.  قرارات مجلس الوزراء
    5.  قرارات وزارية
    6.  هيئات
    7.  هيئة الخبراء بمجلس الوزراء
    8.  الديوان الملكي
    9.  اتفاقيات
    10. مذكرات تفاهم
  - 2 Events Generated From Umm Al-Qura:
      - النشر (Publish): Official publication date + link to the official
        decision page.
      - النفاذ (Effective Date): Date the law/regulation enters into force (from
        the built-in countdown section or extracted deterministically from the
        enforcement clause in the legal text).

Website 2: Istitlaa Platform (https://istitlaa.scbc.gov.sa/ar/Pages/default.aspx)

  - Live HTTP Verification (Tested From PC): Returned 200 OK. Server headers
    confirm it runs Microsoft SharePoint behind IIS with GET/OPTIONS API CORS
    headers.
  - Key Technical Discovery — Dynamic Project Loading: On the live Projects
    (المشروعات) page, filter options load in static HTML (Statuses: قيد
    الاستطلاع, ستنتهي قريباً, قادم, منتهي, نتائج و قرارات; plus Sectors and
    Government Entities), while the actual project list loads dynamically via
    JavaScript / AJAX JSON calls. Plain static HTML fetching alone returns empty
    results.
  - Update Cadence: Frequently releases large weekly batches (e.g., 60+ projects
    in a single Thursday batch).
  - Exact Live Sectors (القطاع — 19 Sectors): The live portal includes all 18
    sectors from the pitch deck plus 1 additional active sector (قطاع الشؤون
    الخارجية):
    1.  التجارة والاقتصاد والاستثمار
    2.  المال والرقابة
    3.  العمل والرعاية الاجتماعية
    4.  الصحة
    5.  التعليم والعلوم
    6.  السلطة القضائية وحقوق الإنسان
    7.  الأمن الداخلي والأحوال المدنية والأنظمة الجنائية
    8.  الخدمات البلدية والتخطيط والتطوير الحضري
    9.  المواصلات والاتصالات
    10. الطاقة والصناعة والتعدين
    11. البيئة والزراعة والمياه والثروات الحية
    12. الإعلام والثقافة والنشر
    13. السياحة والآثار
    14. الحج والشؤون الإسلامية والأوقاف
    15. الشباب والرياضة
    16. الهيئات الملكية
    17. الخدمة العسكرية
    18. الشؤون الخارجية (newly observed on live site)
    19. قطاعات أخرى
  - Government Entity (الجهة): Every project lists its issuing entity (e.g.,
    Ministry of Justice, Ministry of Commerce, SAMA, CMA). We will store الجهة
    in the database and display it in Event Details from Day 1 (keeping V1
    filters strictly to sectors for simplicity, while making entity filtering
    trivial to add in V1.1).
  - 2 Events Generated From Istitlaa:
      - طرح مشروع (Consultation Opened): Opening date for submitting feedback.
      - انتهاء الاستطلاع (Consultation Closing): Final deadline to submit
        opinions—must be re-checked on every scrape to catch deadline extensions
        or early closures.

3. Scope, Business Rules & Legal Accuracy Standards

Strictly In Scope (V1)

  - Arabic-first, full RTL PWA supporting both iPhone (iOS Safari Home Screen)
    and Android (Chrome Install), plus clean desktop responsiveness.
  - 2 official sources (uqn.gov.sa and istitlaa.scbc.gov.sa) using exact
    official taxonomies.
  - 4 event types + change tracking: Publish, Effective Date, Consultation
    Opened, Consultation Closing, plus automatic detection of deadline
    extensions/changes.
  - Self-contained In-App Dual Calendar (Umm Al-Qura Hijri + Gregorian, Month
    Grid + List/Agenda views).
  - Automated Notifications: Free self-hosted Web Push (iOS Home Screen +
    Android) + Email fallback.
  - Passwordless Auth: Google Sign-In or 6-digit Email OTP (triggered after
    users build their calendar).
  - Single Protected /admin Health Page: Displays scraper status, parse
    warnings, and failed notifications—strictly for monitoring, never an
    approval gate.

Strictly Out of Scope (V1)

  - No Google Calendar or Apple Calendar reliance — and completely remove the
    optional .ics export that appeared in the prototype's settings screen so the
    calendar lives 100% inside the web app.
  - No legal/legislative impact analysis, legal consulting, AI text summaries,
    or text-diff comparison.
  - No comprehensive searchable law archive (link straight to official source
    pages).
  - No native App Store / Google Play apps.
  - No paid plans or billing.

Legal Date Accuracy & Change-Tracking Rules

1.  No Fabricated Dates: Never assume Publication Date = Effective Date. If an
    effective date is not clearly specified in the official countdown or text,
    store it as null and display "غير محدد في النص".
2.  Verbatim Proof Saved: Whenever an effective date is calculated from a
    relative clause (e.g., "يُعمل به بعد مضي (180) يوماً من تاريخ نشره" or
    "يُعمل به من تاريخ نشره"), save and display the exact verbatim Arabic
    sentence under "أساس التاريخ" in Event Details.
3.  All-Day Dates + Umm Al-Qura Hijri: Store every date as a
    timezone-independent All-Day date so dates never shift by ±1 day. Always
    compute Hijri dates using the official Saudi Umm Al-Qura calendar and
    display Western Arabic numerals (0–9, standard in modern Saudi apps).
4.  Automatic Change Handling: When an Istitlaa closing date changes or extends,
    update the date automatically, preserve the previous date for transparency,
    mark the item as Changed (تغيّر الموعد), automatically cancel old pending
    reminders, schedule fresh reminders for the new date, and notify affected
    users.
5.  Graceful Degradation: Uncertainty never blocks publishing. If effective-date
    parsing fails, still publish the Publish event and log a warning on /admin.
    If a scraped category doesn't match a known label, still save it under an
    unclassified bucket so users who chose "الكل" still see it.
6.  Mandatory Legal Disclaimer: Every Event Details screen shows: "المرجع دايماً
    النص المنشور في المصدر الرسمي؛ الروزنامة أداة متابعة وتذكير."

4. Exact 10-Screen User Flow & Behavioral Rules (From HTML Prototype & Video)

1.  Home (الصفحة الرئيسية): Calm landing with brand icon (روزنامة الأنظمة),
    headline ("كل جديد في الأنظمة، في روزنامتك."), dismissible
    Add-to-Home-Screen tip, one primary CTA (سوّ روزنامتي), caption ("مجانية،
    وتبدأ بدون تسجيل"). No dashboards, no sidebars, no login wall upfront.
2.  Calendar Builder (سوّ روزنامتك):
      - Grouped checkbox cards for Umm Al-Qura categories and Istitlaa sectors.
      - Each list initially shows the first 5 items with an expand toggle (عرض
        الكل (10) / عرض الكل (19)) to keep the screen calm.
      - Selecting الكل clears individual picks; selecting any individual item
        while الكل is on turns الكل off.
      - Event type toggle chips (النشر, النفاذ, طرح مشروع, انتهاء الاستطلاع).
      - Validation: At least 1 category/sector (from either source) AND 1 event
        type required. Warning text: "اختار تصنيف واحد على الأقل، ونوع حدث
        واحد."
      - Selections save temporarily in browser storage until login.
3.  Plain-Language Help (وش يعني؟): Bottom sheet opened from ؟ icons without
    losing scroll position. The prototype already defines 16 plain Saudi Arabic
    explanations that must be preserved verbatim:
      - النشر: اليوم اللي يُنشر فيه النظام أو اللائحة أو القرار رسمياً في جريدة
        أم القرى.
      - النفاذ: اليوم اللي يبدأ فيه العمل بالنظام فعلاً. ممكن يكون نفس يوم
        النشر، وممكن بعده بمدة يحددها النص، مثل: «يُعمل به بعد مضي (180) يوماً
        من تاريخ نشره».
      - طرح مشروع: اليوم اللي تعرض فيه جهة حكومية مشروع نظام أو لائحة على منصة
        استطلاع، عشان الناس يقدّمون مرئياتهم عليه.
      - انتهاء الاستطلاع: آخر يوم تقدر تشارك فيه برأيك على المشروع في منصة
        استطلاع.
      - تصنيفات أم القرى: هذي نفس الأقسام اللي تنشر تحتها جريدة أم القرى
        قراراتها. تختار منها نوع الإصدار اللي يهمك.
      - قطاعات استطلاع: هذي نفس القطاعات اللي تصنّف بها منصة استطلاع مشاريعها.
        تختار منها القطاع اللي يهمك.
      - Plus brief plain-Arabic explanations for each of the 10 Umm Al-Qura
        categories.
4.  Reminder Setup (متى نذكّرك؟): Multi-select chips (0, 1, or multiple
    allowed):
      - Before Effective Date (قبل نفاذ نظام أو لائحة): 30 يوم, 14 يوم, 7 أيام
        (default), يوم واحد.
      - Before Consultation End (قبل نهاية الاستطلاع): 7 أيام, 3 أيام (default),
        24 ساعة.
5.  Save Account (احفظ روزنامتك): Passwordless Google Sign-In OR Email 6-digit
    OTP ("بنرسل لك رمز على بريدك تدخل فيه، بدون كلمة مرور"). Happens after setup
    so users experience value first.
6.  Enable Notifications (فعّل الإشعارات): Success checkmark (روزنامتك
    جاهزة), 2-step checklist:
      - Step 1: App installed on Home Screen (auto-checked when opened in
        standalone PWA mode; on iOS Safari browser tab shows Share → Add to Home
        Screen instructions; on Android Chrome triggers native install prompt).
      - Step 2: Allow Push Notifications (اسمح بالإشعارات triggering native OS
        prompt).
      - Always includes visible Email fallback link: أفضّل التذكير بالبريد.
7.  In-App Calendar (روزنامتي):
      - Header with settings gear + live green-dot status strip: "آخر تحديث
        للمصادر: اليوم 6:00 ص".
      - Segmented switch: List (القائمة) and Month (الشهر).
      - Month View: Sunday–Saturday Saudi week grid, borderless airy cells
        displaying both Gregorian & Hijri day numbers + up to 3 color-coded
        indicator dots, smooth RTL horizontal swipe between months, 1-tap هجري /
        ميلادي primary calendar flip, اليوم quick-return pill, and selected
        day's events sliding smoothly underneath (or side-by-side on desktop).
      - List View: Quick filter pills directly answering the boss's core need —
        الجاية · تغيّرت · قربت تنتهي · آخر 30 يوم — grouped by Month → Day
        (showing Gregorian + Hijri + relative label like اليوم / بكرة / بعد 3
        أيام).
      - Same-Day Priority Order: Reminder → Consultation Closing → Effective
        Date → Publish → Consultation Opened.
      - Inline Reminder Cards: Dashed-border cards shown in the calendar for
        future/today reminders (e.g., "تذكير: باقي 3 أيام على نهاية الاستطلاع:
        [Title]"); tapping opens the parent event's detail screen.
8.  Event Details (تفاصيل الحدث):
      - Fixed template: Event Type pill, Title, Full Gregorian date + · طوال
        اليوم, Hijri date + relative countdown, Source, Category/Sector, Entity
        (الجهة if present), plus:
          - For UQN Effective event: shaded quote box for أساس التاريخ.
          - For UQN Publish event: النفاذ date (or غير محدد في النص).
          - For Istitlaa: فترة الاستطلاع (start → end) + clear change callout if
            deadline moved (old date → new date).
          - Scheduled Reminders row (exact dates).
      - Legal disclaimer text.
      - Context-aware bottom CTA button:
          - UQN: "اقرأ النص الرسمي في أم القرى"
          - Istitlaa (active/upcoming): "شارك برأيك في منصة استطلاع"
          - Istitlaa (closed): "افتح المشروع في منصة استطلاع"
9.  Settings (إعدادات روزنامتك):
      - Summary rows with inline تعديل buttons for UQN categories, Istitlaa
        sectors, Event types, Reminders, Notification method (إشعارات الجوال /
        البريد الإلكتروني / بدون تذكير), and Account email.
      - Notice: "التعديل يتطبّق فوراً على روزنامتك وتذكيراتك."
      - "أرسل إشعار تجريبي" test notification button (when Push is enabled).
      - Subtle underlined "احذف روزنامتي" with confirmation bottom sheet that
        permanently deletes user account, preferences, and push tokens.
      - (No .ics / Apple Calendar export button.)
10. Empty State (ما فيه أحداث بعد): Calendar icon, reassuring message ("ما فيه
    أحداث جديدة الحين — روزنامتك شغّالة، وأول ما ينزل شي في اختياراتك بيطلع لك
    هنا ويوصلك إشعار"), last sync timestamp, and "وسّع اختياراتك" CTA.

5. Approved Design System (Extracted From Boss's HTML Prototype)

Visual polish is non-negotiable—Saudi users strongly expect refined, calm,
native-feeling mobile experiences.

  - Visual Identity: Calm Saudi botanical emerald and warm off-white surfaces,
    generous whitespace, soft green-tinted shadows, crisp Arabic typography,
    zero harsh #000 black, zero cluttered gridlines.
  - Typography:
      - Headings / Display: Readex Pro (weights 400–700).
      - Body / UI: IBM Plex Sans Arabic (weights 400–700).
      - Tabular numeral alignment on all calendar numbers, countdowns, and OTP
        codes.
      - Scale: Hero 28px (weight 600), Screen/Event Title 22px (weight 600),
        Bottom Sheet Title 19px, Header Title 17px, Primary CTA 16px, Lead
        Copy 15px, Card Titles 14.5px (weight 600), Captions/Meta 12.5–13px,
        Pills 12px, Calendar Day Primary 15px (weight 600) / Secondary 10px.
  - Light Mode Palette:
      - Page Canvas: #EEF3F0 | Primary Card/App Surface: #FDFEFC | Secondary
        Surface (notes, tabs, reminders): #EEF4F0
      - Primary Ink: #14302A | Muted Ink: #55685F | Hairline Borders: #D5E2DA
      - Primary Accent (CTAs, active picks, selected calendar day): #17734B
        (text #F2F7F4)
      - Deep Forest (brand wordmark, Effective Date pills): #0F4D3F (text
        #F2F7F4)
      - Soft Mint Chips (نشر pill, ؟ buttons, done checkmark circle): #DCEDE3
        (text #0F4D3F)
      - Soft Shadow: rgba(20, 48, 42, 0.16) | Modal Backdrop Scrim:
        rgba(12, 30, 25, 0.42)
  - Dark Mode Palette (Automatic via OS preference + optional toggle):
      - Page Canvas: #0A1411 | Primary Surface: #101C18 | Secondary Surface:
        #162721
      - Primary Ink: #E4EEE9 | Muted Ink: #9DB3A9 | Borders: #26392F
      - Accent: #4CB383 (text #06140F) | Deep: #1E5C47 (text #EAF3EE) | Chip:
        #1B3A2D (text #BFE3CF)
  - Semantic Badges & Calendar Indicator Dots:
      - Publish (نشر): Soft mint fill / deep green ink; soft mint calendar dot.
      - Effective Date (نفاذ): Deep forest solid fill / off-white ink; deep
        emerald calendar dot.
      - Project Open (طرح للاستطلاع): Outlined emerald pill (1.5px accent
        border); hollow emerald ring dot.
      - Consultation Closing (انتهاء الاستطلاع): Solid emerald pill; warm amber
        dot (#D97706 / #F59E0B) when closing soon.
      - Changed / Extended Deadline (تغيّر الموعد): Calm warm amber tint
        (#FEF3C7 fill / #92400E ink in light mode; #3B2A14 fill / #FCD34D ink in
        dark mode).
      - Reminder Card (تذكير): Secondary surface background with dashed hairline
        border and neutral bordered pill.
  - Geometry, Safe Areas & Motion:
      - Radii: Buttons & option groups 16px; Event cards, inputs & notes 14px;
        Calendar cells & segmented bar 12px; App icon badge 10px; Bottom sheets
        26px top corners with 44×5px handle; Chips & pills full rounded; Header
        icon buttons 40×40px circles.
      - Mobile safe-area insets respected (viewport-fit=cover); sticky bottom
        action bar keeps CTAs under the user's thumb; high-contrast 3px emerald
        focus rings for accessibility.
      - Motion (guarded by reduced-motion preference): smooth screen entry
        (~0.28s), bottom-sheet slide-up (~0.24s), notification banner drop-in
        (~0.35s), and native-feeling RTL horizontal month swipe.
  - Copy Tone: Natural, calm, plain Saudi Arabic (matches prototype
    phrasing—never stiff bureaucratic translations).

6. Locked-In Technical & Architectural Decisions

1.  100% Self-Hosted on Our Own VPS (Explicitly Rejected: Supabase & Vercel):
      - We already own a VPS and want full ownership, zero free-tier database
        pausing, zero serverless scraper timeouts, and effortless room to expand
        later.
2.  Simple Single-Repo Monolith (Explicitly Rejected: Over-Engineering):
      - No Redis, no BullMQ/Kafka, no microservices, no Kubernetes, no paid
        scraping SaaS, no AI/LLM dependency for V1.
      - Web App & API: One Next.js (App Router, TypeScript) + Tailwind CSS (RTL)
        codebase serving the PWA, REST API routes, and /admin health page.
      - Database: Standard PostgreSQL directly on the VPS with Drizzle ORM (or
        Prisma), storing users, preferences, push subscriptions, scraped
        regulatory items, change history, notification deduplication logs, and
        scraper run logs. Backed up daily with automated rotating database dumps
        (14-day retention).
      - Self-Hosted Authentication: Better Auth (or Auth.js) stored in our
        PostgreSQL database—handling Google OAuth + 6-digit Email OTP (10-minute
        expiry, single-use, rate-limited) plus an optional environment-variable
        email allowlist for private launch.
3.  Premium Open-Source In-App Calendar:
      - Avoid generic Western hourly meeting-scheduler widgets.
      - Built on @internationalized/date (official Saudi islamic-umalqura Hijri
        + Gregorian timezone-safe math) + headless open-source calendar
        primitives (react-day-picker v9 or React Aria) + motion for smooth RTL
        month swipes and native-feeling transitions.
4.  Open-Source Scraping & Change Detection (Running Directly on VPS):
      - Umm Al-Qura: Lightweight Node fetch + cheerio HTML parser targeting (1)
        the built-in نفاذ الأنظمة countdown page first, and (2) recent decisions
        across all 10 categories with deterministic Arabic regex rules to
        extract effective dates and save verbatim legal quotes.
      - Istitlaa: First inspect the SharePoint XHR/GET JSON endpoint in Chrome
        DevTools and call it directly via fetch; use open-source Playwright
        (headless Chromium) as fallback to intercept the JSON response / read
        rendered cards if SharePoint requires browser cookies/tokens.
      - Schedule: Standard VPS cron running twice daily (e.g., 6:00 AM and 6:00
        PM Riyadh time). Compares fetched items against PostgreSQL to detect New
        items, Extended/Changed deadlines, and Status flips.
5.  Notifications Engine:
      - Free self-hosted Web Push (web-push with VAPID keys) for iPhone Home
        Screen PWA and Android Chrome; tapping a lock-screen notification opens
        the exact Event Details screen inside the PWA.
      - Lightweight SMTP relay (company SMTP, AWS SES, Brevo, or similar—not raw
        VPS mail to avoid spam folders) for 6-digit OTP login, email fallback
        reminders, and instant scraper-failure alerts to admin.
      - Daily morning cron job (08:00 or 09:00 Asia/Riyadh) dispatches due
        countdown reminders; every send is deduplicated in PostgreSQL using user
        + item + target date + lead time (so extended deadlines cleanly trigger
        fresh reminders without duplicates). Dead browser subscriptions
        (410/404) are auto-cleaned.
6.  HTTPS & Deployment:
      - Mandatory HTTPS (required for Service Workers & Web Push) via Docker
        Compose + Caddy (automatic SSL) or PM2 + Nginx + Certbot.

7. Only 3 Small Open Questions Remaining (Confirm With Me If Needed)

1.  VPS Setup Preference: Docker Compose + Caddy vs. PM2 + Nginx (depends on
    what is already running on our VPS).
2.  Launch Access Mode: Private invite-only via an email allowlist (boss &
    friends only) vs. open signup to anyone with the link.
3.  VPS IP Check: Before deployment, verify both uqn.gov.sa and
    istitlaa.scbc.gov.sa also return 200 OK directly from the VPS terminal (they
    already passed 200 OK from my PC).

Everything from the video, prototype, 22-page deck, live site checks, and our
full discussion is captured in one place—ready to hand straight to Claude!
