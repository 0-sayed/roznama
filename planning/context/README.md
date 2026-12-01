# Roznama | روزنامة الأنظمة السعودية

Roznama is a private calendar for Saudi regulatory dates.
It tracks official publications and effective dates from Umm Al-Qura, and consultation openings and deadlines from Istitlaa.
People choose what to follow and get reminders before the dates that matter.
The pilot serves the project owner and colleagues.

Status as of 2026-11-28. The prototype and scope are approved. This folder records the V1 context, source findings, and pending launch decisions.

## Read in this order

1. Read [product](business/product.md) for the scope and journey, then [decisions](decisions.md) for owner choices.
2. Read [requirements](business/requirements.md) for expected behavior and [sources](business/sources.md) for the portal contracts.
3. Use the technical and design references below for implementation.

| File | Contents |
| --- | --- |
| [decisions.md](decisions.md) | Owner decisions, defaults, and open questions |
| [business/product.md](business/product.md) | Audience, scope, success criteria, and journey |
| [business/requirements.md](business/requirements.md) | Numbered product and job requirements |
| [business/sources.md](business/sources.md) | Portal recipes, taxonomy, date evidence, and polling |
| [technical/architecture.md](technical/architecture.md) | Monolith, data flow, tables, and jobs |
| [technical/infrastructure.md](technical/infrastructure.md) | Hosting, configuration, operations, and handover |
| [technical/security.md](technical/security.md) | Access, sessions, personal data, and secrets |
| [design/design-system.md](design/design-system.md) | Prototype tokens, components, and calendar |
| [design/copy-deck.json](design/copy-deck.json) | Verbatim prototype copy and dynamic text templates |
| [design/inventory.json](design/inventory.json) | Prototype screens, states, and navigation |

## Source authority

`prototype.html` > `deck.pdf` and `deck.txt` > [decisions.md](decisions.md) > other references. Use the prototype for screens, flows, copy, and tokens. Use the deck for scope, audience, and success criteria. Apply explicit owner decisions to production behavior, including the live taxonomy and the lean iPhone setup. Read simulated data and actions as walkthrough examples.

Source paths in this folder are relative to [sources/](sources/):

- Approved inputs: `inputs/prototype.html`, `inputs/deck.pdf`, `inputs/deck.txt`.
- Earlier draft: `inputs/handoff-brief.md`. Use it where the approved inputs, owner choices, and observed portal behavior agree.
- Research findings are recorded in [business/sources.md](business/sources.md) and [decisions.md](decisions.md).

## Roadmap

See the [task graph and briefs](../roadmap/tasks.md).
