# Official sources

These are observed endpoints, with no documented public API contract in the research. [D2](../decisions.md) sets the owner access policy.

## Umm Al-Qura (UQN)

Base URL: `https://www.uqn.gov.sa`.

1. Discover publications with `GET /rssFeed/21`. Read `title`, `link`, `guid`, `pubDate` (Gregorian with `+0300`), and `category`. The observed feed held 50 items. Ignore the body of `description`. Editions can appear on Thursdays as well as Fridays.
2. Follow the canonical decision link, for example `/decisions-and-regulations/4002511`. Read the numeric article ID, title, breadcrumbs, visible Gregorian and Hijri publication dates, and `datePublished` and `dateModified` with `+03:00`. Inspect the legal body for the governing clause. A page can link to an attachment instead of exposing the clause in HTML.
3. Reconcile coverage when needed through `GET /decisions/{slug}`. The initial HTML showed six results per page. Follow `rel=next`, for example `/Decisions/rules-and-regulations?pgno=2`. The listing accepts `query`; category selection uses the path. The sitemap index is `/sitemap_0.xml`; RSS issue discovery is `/rssFeed/pdf`.
4. For effective dates use both `/official-access?type=قادمة` and `/official-access?type=نافذة` (the default tab). The shell renders as HTML and the records load via widget 77. Use the observed anonymous GET, with no request body.

```http
GET /api/widget/77/json?image_thumbs=400,600&ts=<page timestamp>&query=&pgno=1&type=<URL-encoded tab>&subsection_id=0
```

Read `widget_data.widget_data_info.articles` and follow its HTML `paginator` for `pgno`. In-force links can omit `type`. Join each row's `cms_article_id` or `permalink` to the detail. Read `article_title`, Gregorian `publish_time`, and, where present, `hijri_date` and `gregorian_date` for publication. Decode the JSON string `article_custom_fields` and read `start_date[0]` as `DD-MM-YYYY HH:mm` without an offset.

| Category | Slug |
| --- | --- |
| لوائح وأنظمة | `rules-and-regulations` |
| مراسيم ملكية | `royal-decrees` |
| أوامر ملكية | `royal-orders` |
| قرارات مجلس الوزراء | `council-of-ministers-decisions` |
| قرارات وزارية | `ministerial-decisions` |
| هيئات | `authorities` |
| هيئة الخبراء بمجلس الوزراء | `the-experts-authority-at-the-council-of-ministers` |
| الديوان الملكي | `the-royal-court` |
| اتفاقيات | `agreements` |
| مذكرات تفاهم | `memorandums-of-understanding` |

### Effective-date evidence

Use the widget's `start_date` as the portal date and the exact legal clause as evidence. Recognize a clear explicit date, explicit effect on publication, and unambiguous intervals from the official publication date. Normalize Arabic digits for parsing and preserve the original clause. Store calendar days without assigning the widget's offsetless clock time to the event.

For `4002491`, `26-05-2027 15:00` agrees on the calendar day with publication on 27 November 2026 plus the stated 180 days. The same payload's `days_remaining` and `remaining_time` disagree. Never use either countdown field, or the display text `countdown_date`, to derive a date.

If the date or reliable clause is missing, they disagree, or the clause is PDF-only, ambiguous, or phased, show «غير محدد في النص» and log an `/admin` warning. Keep the publication event and omit the effective event and its reminders. Coverage of the effective-date grid is unverified.

Evidence: live portal research on 2026-11-28 (raw responses not retained), deck pp. 6 and 19–20, D3. The deck names the Gazette issue link. The prototype's detail action opens the official text, so the main CTA follows the decision URL.

## Istitlaa

Base URL: `https://istitlaa.scbc.gov.sa`. The projects page is `/ar/Pages/projects.aspx`. Its browser script calls a SharePoint handler. An anonymous GET worked without cookies, request digest, referer, or special headers.

```http
GET /_layouts/15/NCC.Rayak/NCCHandler.ashx?op=searchProjectsByFiltersAdv&pageNum=1&pageSize=5&projTitle=&projISIC=&sort=0&projStatus=&projSector=&projAgency=&projTag=&lang=ar&projStartFrom=&projStartTo=
GET /ar/_LAYOUTS/15/NCC.Rayak/NCCHandler.ashx?op=getAllSectorsAndAgencies
```

Read `{projects, TotalSearchResults}` and parse the total as an integer. Start at `pageNum=1` and stop at the reported count or a short page. Check for overlaps, missing rows, and unexpected count changes. The site uses `pageSize=5`, `sort=0` for days remaining, and `sort=1` for newest. `projStatus` accepts comma-separated codes. Use sector and agency IDs from the lookup response (`Id`, `Title`, `TitleEn`, `Agencies`).

| Filter code | Portal label |
| --- | --- |
| 1 | منتهي |
| 2 | قيد الاستطلاع |
| 3 | قادم |
| 4 | نتائج و قرارات |
| 5 | ستنتهي قريباً |

These are listing filter codes. Interpret the record's `Status`, `HasResults`, and `RemainDays` separately. The sampled active rows returned `Status=Valid`. Read `AllowComment` as a participation signal. Keep the canonical Arabic `Title`, `SectorId`, `AgencyId`, `Agency.Title`, and `URL`, plus dates and operational state. The response also includes `Id`, `TitleEn`, and `Modified`. Resolve the relative `URL` against the portal and follow the official project link.

Use `IdUnique` as the identity and join key. Repeat the query with `lang=en` to get Gregorian `StartDate` and `EndDate`. Both languages use `DD/MM/YYYY`, with Hijri values in Arabic. Keep the original Arabic dates. When the English counterpart or date is missing, convert only dates that round-trip within the supported Umm Al-Qura table. Flag dates that fail this test. In the live sample, `29/05/1448` and `30/07/1448` pair with `09/11/2026` and `08/01/2027`. A closing date supplies no verified clock time, time zone, or inclusivity rule.

| ID | Sector | ID | Sector |
| --- | --- | --- | --- |
| 4 | التجارة والاقتصاد والاستثمار | 15 | المال والرقابة |
| 14 | العمل والرعاية الاجتماعية | 1 | الصحة |
| 6 | التعليم والعلوم | 11 | السلطة القضائية وحقوق الإنسان |
| 5 | الأمن الداخلي والأحوال المدنية والأنظمة الجنائية | 8 | الخدمات البلدية والتخطيط والتطوير الحضري |
| 16 | المواصلات والاتصالات | 13 | الطاقة والصناعة والتعدين |
| 10 | البيئة والزراعة والمياه والثروات الحية | 3 | الإعلام والثقافة والنشر |
| 12 | السياحة والآثار | 7 | الحج والشؤون الإسلامية والأوقاف |
| 2 | الشباب والرياضة | 19 | الهيئات الملكية |
| 9 | الخدمة العسكرية | 17 | الشؤون الخارجية |
| 23 | قطاعات أخرى | | |

The table omits the shared «قطاع» prefix. D5 adds live sector 17 to the prototype and deck's 18 sectors.

Evidence: live portal research on 2026-11-28 (raw responses not retained), D4–D5. Quarterly XLSX open data lacks the cadence needed for deadline changes.

## Change detection and fetch limits

- Compare normalized dates and source state by stable ID, UQN article ID or Istitlaa `IdUnique`. Use the portal timestamps as signals to inspect changes. An Istitlaa record gives the current closing date, with no previous date or extension flag in the observed records.
- Poll active project filters `2,3,5` and keep a bounded refresh of recently closed items via the closed listing. Reconcile by ID so a reopened or recategorized project keeps its history. The exact refresh window is a tuning parameter. The research confirmed listing pagination. Direct ID lookup is unverified.
- Save verified old and new dates. Rebuild the reminder schedule after a deadline change. Treat an unexpectedly empty or partial fetch as a source issue and preserve the last good records. Run initial loads and re-syncs silently per D9.
- Use few requests in two daily batches, serialize per host, space requests, and send a truthful User-Agent. Cache unchanged responses where the portal supports it. Bound retries and back off on failures. Stop polling the affected path and report blocks or repeated failures in `/admin`. Keep official links and exclude full publisher texts from storage and republication.
- UQN labels its site «نسخة تجريبية». HTML and widgets can change. Its [terms](https://www.uqn.gov.sa/terms-and-conditions) require prior written consent for automated monitoring or extraction. Its [robots file](https://www.uqn.gov.sa/robots.txt) disallows `/ajax/`, `/*page=`, and `/*redirect=` for the general crawler. The observed `pgno` differs from `page=`.
- Istitlaa's [robots file](https://istitlaa.scbc.gov.sa/robots.txt) disallows `/_layouts/`, which covers the handler. Its [data protection terms](https://istitlaa.scbc.gov.sa/ar/Pages/Data-Protection.aspx) require written consent for reuse. Open data has separate licensing. D2 records the owner's choice to forgo permission and limit reuse.
- Both hosts responded from Egypt in the supplied probes. Production VPS egress, rate limits, paging during updates, and sustained access remain unverified. An IP block or access restriction can interrupt a source. Verify reachability from the VPS before launch.

Evidence: the linked terms and robots pages as read on 2026-11-28, D2, D8–D10.
