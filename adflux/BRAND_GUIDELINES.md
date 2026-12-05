# Untitled Brand Guidelines (v2.0, December 2026)

**Status: PERMANENT. The single source of truth for the Untitled brand.**
It covers the logo, colour, type, words, app screens, documents, decks and outdoor.
It replaces `_design_reference/Adflux_Design_Rules_v1.html` (June 2026).

- Visual version (open in any browser, works offline): `_design_reference/Untitled_Brand_Guidelines.html`
- Online version (logo files to download): the "Untitled brand guidelines" design system artifact
- Live code values: `src/styles/tokens.css` and `src/styles/v2.css`. If this file and the CSS disagree on a colour or size, **the CSS wins**. Fix this file in the same commit.
- Changing a rule needs the owner's OK. Rules marked *(proposed)* were written in Dec 2026 and stand until the owner changes them.

---

## 01 · Principles

1. **The client is loud; Untitled is quiet.** On campaigns the client's message is the hero. Our logo is small and our voice is calm.
2. **One yellow per view.** Brand yellow marks only the most important thing: the main button, the one key number, or the active tab. Two yellow buttons on one screen is a bug.
3. **Money is sacred.** Amounts, totals, incentives and scores use Space Grotesk and Indian grouping, and are always the loudest number in their card.
4. **Phone first.** Main actions sit in the bottom third. Tap targets are at least 44 px. Nothing needs a precise tap.
5. **Status uses tokens, never new colours.** Green = good, amber = attention, red = urgent, blue = info, purple = AI and voice. Always pair the colour with a word or icon.
6. **Gujarati is first-class.** Use Hind Vadodara for body text and Anek Gujarati for headlines. In the app, add an English line under the Gujarati.

## 02 · Two companies

Every printed or sent document belongs to exactly one company.

| Company | Works for | Letterhead | Quote refs |
|---|---|---|---|
| **Untitled Advertising** | Government: Auto hood, GSRTC LED | Government letterhead (`public/letterheads/government.png`) | `UA/AUTO/2026-27/NNNN`, `UA/GSRTC/2026-27/NNNN` |
| **Untitled Adflux Pvt. Ltd.** | Private: LED, hoardings, mall, cinema, digital, other media | Private letterhead (`public/letterheads/private.png`) | `UA-2026-NNNN` |

- **Never mix the two companies.** No Government name, GSTIN or bank details on a Private document, or the other way round.
- **Never type company details from memory.** In the app they come from the `companies` record; on paper, use the letterhead file as it is.
**Company details** (copied from the `companies` record on 5 Dec 2026; the record stays the source, so update it there first):

| | Untitled Advertising | Untitled Adflux Pvt. Ltd. |
|---|---|---|
| Legal name | Untitled Advertising | Untitled Adflux Private Limited |
| Short name | Untitled Advertising | Untitled Adflux Pvt. Ltd. |
| Gujarati name | અનટાઇટલ્ડ એડવર્ટાઇઝિંગ | (not set) |
| Address | 203, Sidcup Tower, Beside Marble Arch, Racecourse, Vadodara, Gujarat | same |
| PIN | 390016 in the record (letterhead says 390 007) | 390007 |
| Phone | 94282 73686 · 94091 52255 (letterhead) | 94282 73686 · 94091 52255 · office 0265-2343686 (letterhead) |
| Email | untitledadvertising@gmail.com | untitledadflux@gmail.com |
| Website | untitledad.in | untitledad.in (letterhead; not set in the record) |
| GSTIN | 24CNXPS9413D1ZI | 24AADCU7213R1ZX |
| PAN | CNXPS9413D | AADCU7213R |
| Bank | Axis Bank, Vadodara | HDFC Bank, Karelibaug |

Bank account numbers, IFSC and UPI are printed only on quotes and invoices, straight from the record. They don't belong in decks, social posts or this guide.

- In speech and on social media, the short name is **Untitled**. Capitals (UNTITLED) belong to the logo only, never to running text.

## 03 · Logo

The logo has two parts: the **mark** (a solid circle with a cut-out "ua" monogram) and the **wordmark** (UNTITLED in the brand's own geometric capitals). Always use the official files. Never redraw, retype or rebuild them.

| Version | File | Use for |
|---|---|---|
| Horizontal lockup (mark, rule, wordmark) | taken from the letterheads; one per company | Letterheads, quotes, proposals, email signatures, deck covers |
| Stacked (mark above wordmark) | `public/led/logo.svg` | Social posts, hoarding corners, vehicles, auto-hood panels, ID cards |
| Wordmark alone | `public/led/logo-word.svg` | Narrow strips: LED ticker, footer bands |
| Mark alone / app icon | `public/led/logo-mark.svg`, `public/favicon.svg` | App icon, WhatsApp picture, favicon, stickers, photo watermark |
| Logo with service line | `public/deck/logo.png` | Deck covers and company profile only, on dark backgrounds |

**Colours the logo may take** (one at a time):
- **Black #111111** on white or light backgrounds. This is the letterhead version.
- **White** on navy, black, the teal hero colours, or a dark photo.
- **Yellow #FFE600** on navy or black only.

**Never** use yellow on white, gradients, outlines, shadows or glow, or a two-colour logo.

**Clear space** *(proposed)*: keep at least half the mark's diameter empty on every side.

**Minimum size** *(proposed)*:

| Version | Screen | Print |
|---|---|---|
| Mark alone | 24 px | 8 mm |
| Stacked logo (width) | 64 px | 18 mm |
| Horizontal lockup (width) | 120 px | 30 mm |
| On a client's hoarding or LED | 1/15 to 1/10 of the width, in a corner | |

**Misuse — never:** stretch, rotate, retype the name in another font, add shadow, glow or outline, place it on a busy background, use yellow on white, put the mark inside another shape, or crop it.

**Missing files:** vector versions of the two horizontal lockups, and the font used for the letterhead lettering. Get both from the letterhead designer before printing a horizontal lockup bigger than A3.

## 04 · Colour

Yellow, navy and white are the brand. Every other colour has one job. Don't invent hues; if a design seems to need one, change the layout instead.

**Proportion** *(proposed)*: navy or white 60% · surfaces and text 30% · yellow 10% at most.

| Group | Name | Hex | Use |
|---|---|---|---|
| Brand | Brand yellow | `#FFE600` | Main action, the one key number, active tab. Text on it is always navy (13.9:1). Never `#facc15`. Never yellow text on white. |
| Brand | Deep navy | `#0f172a` | App background, dark decks and creatives, text on yellow |
| Brand | White | `#FFFFFF` | Paper: letterheads, quotes, PDFs |
| Brand | Logo black | `#111111` | Logo ink on white |
| Night (default) | Surface / 2 / 3 | `#1e293b` / `#334155` / `#475569` | Cards; nested areas and borders; inputs and strong borders |
| Night | Text / muted / subtle | `#f1f5f9` / `#94a3b8` / `#64748b` | Main text (13.3:1); labels (5.7:1); placeholders only (3.6:1, never for key info) |
| Status | Success / Warning / Danger / Info | `#10B981` / `#F59E0B` / `#EF4444` / `#3B82F6` | Won, paid / due soon / overdue, lost / new. Chip tint = the colour at 12–16% strength |
| Feature | AI and voice | `#A78BFA` | AI and voice features only |
| Hero | Teal | `#0d3d3a` → `#134e4a` → `#0f766e` | Only the one hero card per screen. Never on logos, buttons or print |
| Print | Ink / ink 2 / rule / band | `#0c1224` / `#4a5474` / `#e3e6ee` / `#f8f9fc` | Text, secondary text, table lines and header rows on paper |

## 05 · Typography

| Family | Job |
|---|---|
| **Space Grotesk** | Headings, money, scores, KPI numbers, reference numbers |
| **DM Sans** | Body text, labels, buttons, UI copy |
| **Anek Gujarati** | Gujarati headlines, creatives, hoardings |
| **Hind Vadodara** | Gujarati body text in the app and documents |

All four are free Google Fonts. Never substitute Inter, Roboto or Arial in brand material. JetBrains Mono is retired (June 2026); for numbers that line up in columns, use Space Grotesk with tabular figures.

| Style | Font / size / weight | Sample |
|---|---|---|
| Display | Space Grotesk 46 / 600 | ₹3,80,000 (the one hero number) |
| H1 page | Space Grotesk 26 / 600 | Leads |
| H2 section | Space Grotesk 18 / 600 | Today's route |
| Money | Space Grotesk 22 / 700, tabular | ₹12,21,300 |
| Reference | Space Grotesk 13 / 500, tabular | UA/AUTO/2026-27/0290 |
| Card title | DM Sans 13 / 600 | Pending hand-offs |
| Body | DM Sans 14 / 400, line-height 1.5 | Demo scheduled. |
| Eyebrow | DM Sans 12 / 600, capitals, 0.14em spacing | EXPECTED VALUE |
| Gujarati headline | Anek Gujarati 30 / 700 | તમારી બ્રાન્ડ, ગુજરાતના રસ્તા પર. |
| Gujarati body | Hind Vadodara 16 / 400, line-height 1.7 | આ ક્વોટ ૧૫ ડિસેમ્બર સુધી માન્ય છે. |

- Smallest text: **12 px** on screen, **8 pt** in print.
- Gujarati body text is at least 16 px.
- Never fake bold, stretch or letter-space Gujarati.
- The letterhead and logo lettering is artwork, not a font. Never retype it.
- **Note:** the app still loads Noto Sans Gujarati. Switching it to Hind Vadodara and Anek Gujarati is a separate change that needs owner approval and a sales-module guardian check.

## 06 · Numbers and formats

| Item | Write it as |
|---|---|
| Money | ₹12,21,300 · lakh and crore, never million or billion |
| Short money (app cards only) | ₹3.8L · ₹1.2Cr. Documents always show the full figure |
| Total in Words | On every quotation and invoice: "Twelve Lakh Twenty-One Thousand Three Hundred Rupees Only" |
| GST (in-state) | CGST 9% + SGST 9% · HSN/SAC 998397 |
| Date (text / forms) | 5 Dec 2026 · 05/12/2026 |
| Time | 4:30 PM |
| Financial year | 2026-27 (1 April to 31 March) |
| Phone | 98250 12345 (5 + 5) |

## 07 · Spacing, radius, depth

- **Spacing:** 4, 8, 12, 16, 24, 32.
  - Card padding 16; gap between cards 12–16.
  - Page margin 16 on phone, 24 on desktop; gap between sections 32.
- **Radius:** 6 (small chips, tooltips) · 10 (buttons, inputs, icon tiles) · 14 (cards, hero, modals) · 20 (sheets, phone panels) · 999 (pills, avatars, tabs). **Never 4 or 8 px.**
- **Depth:**
  - Flat with a border only: lists and tables.
  - Card: `0 6px 24px rgba(0,0,0,.35)`.
  - Pop-over / modal: `0 10px 30px rgba(0,0,0,.45)`.
- **Layer order** (low to high): top bar, bottom menu, drop-downs, side drawer, filters, modal, toast, confirm dialog. Never invent a new layer.

## 08 · Iconography

- **Lucide** (`lucide-react`) only, stroke 1.6, round caps and joins.
- **Sizes:** 14 inline · 16 nav and buttons · 18 tiles · 22 large numbers.
- **Icon tile:** square 32–40 px, radius 10, the status colour at 14% behind it, icon in full colour.
- The icon takes the colour of its text or tile; never set it separately.
- **No emoji, clip-art, Unicode symbols (✓ ★ ⚠ ▲) or second icon set.** The only exceptions are the approved WhatsApp day-report text and the app greeting.
- Icon-only buttons always have a text label for screen readers.

## 09 · Components

- **Buttons:**
  - Height 44 px, radius 10, sentence case, a verb.
  - Primary = yellow with navy text, one per screen. Secondary = outline. Tertiary = text only.
  - Destructive = red outline, and it always asks to confirm.
  - States: default, hover `#F0D800`, disabled (45% opacity + a reason shown), busy (spinner inside the button).
- **Stage chips:** exactly `New · Working · QuoteSent · Nurture · Won · Lost`, each with a leading dot and a plain word.
- **Status pills:** a tinted background plus a word ("Overdue 4h", never "BREACH").
- **Lead row:** two lines at most.
  - Line 1: name · company.
  - Line 2: stage · last contact · next step.
  - Value right-aligned in Space Grotesk; heat dot only on hot leads.
- **Avatar:** a photo, or initials in Space Grotesk on a soft colour; each person keeps the same colour everywhere.
- **Inputs:** visible label, help text under the field, error under the field with how to fix it.
- **Toast:** bottom centre, 4 s; errors include Retry.
- **Empty state:** icon tile + one line + one action.

## 10 · App building blocks

| Part | Size | Rule |
|---|---|---|
| Side menu (desktop) | 240 px | Icon + label; current page in yellow |
| Top bar | 60 px | Title left; search, notifications, avatar right; stays on top |
| Bottom menu (phone) | 62 px + safe area | At most 5 items, icon + label; the side menu becomes a drawer |
| Content width | max 1280 px | Page margin 16 on phone, 24 on desktop |
| Page order | top to bottom | Page header → hero → filters → main content → secondary cards |

- **Screen sizes:**
  - 375: small phone, one column.
  - 720: two columns of cards.
  - 1100: side menu appears.
  - 1440: content stops widening at 1280.
- **Page header:** breadcrumb on inner pages, title, one primary button. Tabs show a count. The period picker is one segmented control (Day / Month / Year). Active filters are removable chips with "Clear all".
- **Data table:**
  - Numbers right-aligned in Space Grotesk; text left-aligned.
  - 48 px rows; the header stays visible while scrolling.
  - A total row covers all rows, not only the visible ones.
  - Click a header to sort (shown with an arrow); at most 8 columns.
  - On phone the table becomes cards.
- **Which overlay to use:**
  - Bottom sheet: quick choices on phone.
  - Modal: short desktop form, max 560 px.
  - Confirm dialog: anything destructive; the button says the exact verb.
  - Side drawer: filters and long settings.
  - Toast: saved / sent / failed messages.
- **Activity timeline:** newest first. Each event has a tinted icon tile, what happened in bold, then when and who. Group by day.

## 11 · Forms and inputs

- **Field types:** text, money with ₹ and Indian grouping, mobile with +91, notes, drop-down (searchable above 8 items), date, time, segmented switch, checkbox, radio, on/off switch, file upload (PDF or photo, 10 MB), take photo (adds date, time and location), signature.
- Labels sit above the field and stay visible; never use the placeholder as the label. Required fields have a red `*`.
- Inputs are 44 px tall, radius 10. The right keyboard opens: number pad for amounts, dial pad for mobile.
- Check a field when the person leaves it, not while they type. The error sits under the field.
- Dates show as 6 Dec 2026. The picker opens on today and blocks past dates where the past isn't allowed.
- One column on phone, two on desktop. The main button sits at the bottom, full width on phone.
- **Never** disable Save without showing what is missing.
- **Wizards** (quotes, proposals, onboarding): steps on top with ticks, Back and Next at the bottom, draft saved on every step.

## 12 · Menus by role (as in the app, Dec 2026)

| Role | Opens on | Phone menu | Desktop menu (main items) |
|---|---|---|---|
| Admin | Dashboard | Home · Approve · Quotes · People | Dashboard, Team Live, Team Evening, Leads, Quotes, Clients, Approvals, Master, People, Finance, HR, Renewals, Campaigns, Operations |
| Co-owner | Dashboard | As admin | Government work only |
| Sales | Today | Today · Follow-ups · Leads · Quotes | Today, Follow-ups, Leads, Quotes, WhatsApp, Clients, My Work, Dashboard, My Performance, My Calls, Renewals, My Offer |
| Telecaller | Calling queue | Today · Follow-ups · Leads · Quotes | Dashboard, Today, Follow-ups, Leads, Quotes, WhatsApp, Renewals, Clients, My Work, My Performance, My Calls, My Offer |
| HR | HR Home | HR Home · Recruit · Leaves · TA Claims · Work | HR Home, Recruit, Onboarding, Hiring, Leaves, TA Claims, Team, Sales attendance, Team Work, My Work |
| Operations | Operations | Home · Performance · Calls · Offer | Operations, Log issue, Tickets, My Performance, My Work |
| Accounts | Payroll | — | Payroll, Finance, My Work, My profile |

- Menu names use the same words everywhere.
- Never show a menu item the person can't open; a shared link shows "No access".

## 13 · Screen templates

| Template | Used for | Layout |
|---|---|---|
| List | Leads, Quotes, Clients, Approvals | Header → hero → tabs and filters → rows |
| Detail | Lead, quote, person | Hero with status and main action; info on the left, timeline on the right |
| Form / wizard | Create quote, add lead, offer letter | Steps on top, one column, Save at the bottom |
| Dashboard | Admin and manager home | KPI tiles → charts → action lists |
| Phone task page | Today, calling queue | Hero with today's target, next action, list, bottom menu |
| Approval queue | Leaves, claims, quotes | Each row: who, what, effect on money, Approve / Reject with reason |

Every screen also needs these states:

| State | What it looks like |
|---|---|
| Loading | Grey shapes where the content will be, not a full-page spinner |
| Empty | Icon tile + why it's empty + one action |
| Error | Red banner with what failed + Retry |
| Offline | Thin amber bar: "No internet. Changes will save when you're back online." |
| No access | Lock icon, "This page is for admins", button back to home |

## 14 · Hero and data

- **One hero card per screen,** at the top. It uses the teal gradient with a soft yellow glow, an eyebrow label, the number in yellow Space Grotesk, and one comparison line.
- **Progress rings:** green when complete, yellow while in progress, red when far behind.
- **KPI tiles:** an eyebrow, the value with its target ("17/20"), a thin progress bar.

## 15 · Charts (drawn in-house as SVG)

| Question | Chart |
|---|---|
| How is it changing over time? | Line |
| Target vs done? | % of target columns with 100% and 75% reference lines |
| Which is biggest? | Ranked horizontal bars |
| How many drop out at each step? | Funnel (horizontal bars, biggest drop marked) |
| What is the split? | 100% stacked bar (donut only with 5 parts or fewer) |
| Where is it? | Map with pins |
| Quick trend inside a card | Sparkline (no axes) |

**Line chart**
- Lead with the answer: the total and its change ("₹4.24 Cr · up 16% vs last year") above the chart.
- This year: 3 px yellow line with a soft yellow fade under it. Last year: thin grey line. Target: dashed line with its value in a pill at the right end.
- The Y axis starts near the lowest value (not always at zero); 4–5 faint gridlines (`rgba(148,163,184,.14)`).
- Dots only on the latest month (with a glow) and the best month (labelled). Hover or tap shows the dot, a guide line and exact values.
- At most 3 lines. No 3D, no smoothed curves.

**Target vs done**
- Each month is shown as a % of its own target, so a short month compares fairly. The count ("83 of 130") sits under each bar, the % inside it.
- Grey = normal month, red = below 50%, yellow = current month.
- Reference lines: solid 100% (target) and dashed 75% (full variable pay).

**General**
- Series colour order: yellow (you / this period) → blue → teal → purple → grey (target, last period, others). Use status colours only when the chart is about good / attention / bad.
- Axis text 12 px; every chart says its period and has "See the numbers" (a table).
- **Loading:** grey shapes. **Empty:** a sentence + what to do. **Error:** a red line + Retry.
- Map pins: photo or initials inside a ring (green = seen under 5 min, amber = under 30, red = older). Route = one yellow line.
- Charts animate once (lines draw, bars grow, 600 ms); this switches off for reduced motion.

## 16 · Voice and Gujarati

The voice is precise, quiet and grown-up: a confident media partner, not a salesman.

| Write | Not |
|---|---|
| Quote sent. Valid till 15 Dec. | Great news! Your amazing quote is on its way!! |
| Overdue 4h | SLA BREACH |
| Send quote | SUBMIT |
| Couldn't save. Try again. | Error 500: request failed. |

| Where | Tone | Example |
|---|---|---|
| App labels | Short, plain, sentence case | Record payment · Call back tomorrow |
| Government letters | Formal | We are pleased to submit our proposal… Yours faithfully, |
| Private quotes | Courteous, factual | Please find our quotation for 10 LED screens, valid till 15 Dec 2026. |
| WhatsApp to clients | Short, polite, first name | Namaste Mehta ji, please find the quote for 10 LED screens here. |
| Social posts | Confident, one idea | Your brand on 120 screens across Gujarat. |

- No exclamation marks on documents.
- Show the Gujarati original with an English line under it. AI-read fields are shown for the rep to confirm, never saved on their own.
- Gujarati creatives use Gujarati script (not Gujarati typed in English letters), checked by a Gujarati speaker. Never machine-translate a client headline.

## 17 · Words and messages

**Glossary**

| Say | Means | Don't say |
|---|---|---|
| Lead | A possible client we are talking to | Prospect, enquiry |
| Follow-up | The next call or meeting booked with a lead | Reminder, callback |
| Quote | Our price offer to a private client | Estimate |
| Proposal | Our offer to a government department | Quote (for government) |
| Won / Lost | The client said yes / no | Closed, converted, dead |
| Score | % of the daily target done | KPI, performance index |
| Variable pay | The part of salary that depends on score | Bonus |
| Incentive | Extra pay earned on sales above the threshold | Commission |
| Travel (TA) / Claim | Km pay and approved expenses | Conveyance |
| Check in / Check out | Start and end of the work day in the app | Punch, login |

**Ready-made lines**

| Moment | Line |
|---|---|
| Saved | "Saved." |
| Sent | "Quote sent to Dr. Mehta." |
| Network error | "Couldn't save. Check your internet and try again." |
| Confirm delete | "Delete this lead? Its calls and follow-ups go too. This can't be undone." |
| Missing field | "Add the client's mobile number to send on WhatsApp." |
| No leads | "No leads yet. Add your first lead or import from Excel." |
| No follow-ups | "Nothing due today. New ones appear when you log a call." |
| No approvals | "All caught up. Nothing waiting for you." |
| No access | "This page is for admins. Ask your manager if you need it." |
| Update ready | "A new version is ready. Tap to update (10 sec)." |

**Push notifications**
- Title: what happened, 40 characters or fewer.
- Body: who and what's next, 90 or fewer.
- Tapping opens the exact page.
- *(proposed)* No notifications between 9 PM and 8 AM except the person's own alarms; never more than one for the same thing.

**WhatsApp to a client**
- Order: greeting with "ji", one line saying what is attached, the branded link (`app.untitledad.in/pdf/…`), then name · company.
- No emoji, no long paragraphs.

## 18 · Night and Day

| Token | Night (default) | Day |
|---|---|---|
| Background | `#0f172a` | `#f4f5f8` |
| Surface | `#1e293b` | `#ffffff` |
| Border | `#334155` | `#e3e6ee` |
| Text | `#f1f5f9` | `#0f172a` |
| Muted text | `#94a3b8` | `#64748b` |
| Brand yellow | `#FFE600` | `#FFE600` (fills only) |

Colours come only from the tokens so they flip with the theme. Never write a colour code directly in a screen.

## 19 · Print and documents

- Use the letterhead of the company the document belongs to. The logo sits top right and the details are centred in the footer; never move or retype them.
- A4 portrait, 20 mm side margins, white paper.
  - Text `#0c1224`, secondary `#4a5474`, rules `#e3e6ee`.
  - Body DM Sans 10 pt; headings Space Grotesk 14–18 pt; amounts right-aligned in Space Grotesk.
- **Quotation layout, top to bottom:**
  - Title, reference, date and validity.
  - "To" block.
  - Line-item table with fixed column widths; a row never splits across pages.
  - CGST and SGST.
  - Total (yellow row with navy text), then Total in Words.
  - Bank details from the company record, then the signatory's name and designation.
- Yellow at most once per page. Never print the dark theme. Never edit a sent PDF; make a new version with a new date.
- **Email signature:** name, designation, company exactly as on the letterhead, one phone number, website; lockup 120–160 px wide; no quotes, banners or emoji.

## 20 · Marketing and outdoor

| Format | Size | Rule |
|---|---|---|
| Deck slide | 16:9 | Navy or white, one idea and one yellow element per slide |
| Social square / portrait | 1080 × 1080 · 1080 × 1350 | Headline of 8 words or fewer; logo in a corner |
| Status / reel | 1080 × 1920 | Keep text out of the top and bottom 250 px |
| Space-available hoarding | Site size | Navy, yellow headline, phone number at least 1/8 of the height *(proposed)* |
| LED slot | Screen size | White or yellow on navy; no text under 1/20 of the height |
| Government auto-hood / GSRTC | Department spec | Department artwork; our logo only where allowed |

- Photos are our real sites, screens and vehicles in daylight, each naming the city and location. Proof-of-display photos are never retouched.
- No stock photos of people pointing at billboards, no gradients, no colours outside navy, yellow and white.

## 21 · Stationery and field *(proposed)*

- **Visiting card, 90 × 55 mm, 350 gsm matt:**
  - Front: navy with the white stacked logo, nothing else.
  - Back: white, company lockup, name in Space Grotesk, role, one phone, email, website, and a thin yellow line at the bottom.
- **ID card, 54 × 86 mm:** yellow top band with the mark, photo, name, role, company, and the employee number in a navy strip at the bottom.
- **Own vacant site board:** navy, yellow "Advertise here", white phone number, stacked logo bottom right.
- **Vehicle side:** navy panel, white wordmark, one line of services.
- Check the yellow against `#FFE600` on the printer's proof before the full run.

## 22 · Accessibility

- Text contrast at least 4.5:1; large text and icons at least 3:1. Check both themes.
- Tap targets at least 44 × 44 px, with 8 px between them.
- Visible focus ring on every control: 2 px, 2 px offset.
- Every field has a visible label; errors sit under the field and say how to fix it.
- Never show a state with colour alone; never use placeholder text as the only label; never block a tap while something animates.

## 23 · Motion and animation

| Token | Value | Use |
|---|---|---|
| fast | 120 ms | Press, hover, chip select, checkbox |
| base | 200 ms | Toast in, drop-down, tab change, card appear |
| slow | 300 ms | Bottom sheet, modal, drawer, page change |
| count | 600 ms | Hero number counting up, rings and bars filling |
| ease-out | `cubic-bezier(.2,.8,.2,1)` | Anything arriving |
| ease-in | `cubic-bezier(.4,0,1,1)` | Anything leaving; exits take about 2/3 of the entry time |
| stagger | 40 ms per item | List rows appearing, 6 rows at most |

| Moment | Motion |
|---|---|
| Save, send, record payment | Button press → spinner inside the button → tick or toast |
| Call outcome, filters, pickers | Bottom sheet up from below (phone), pop-over (desktop) |
| Opening a screen | Hero counts up, rings fill, list staggers in, once |
| New lead or follow-up arrives live | Row fades in at the top with a soft yellow flash (1 s) |
| Task done, lead won | Tick draws; row slides out in 200 ms |
| App opens | Logo mark fades and settles from 92% in 300 ms, then the wordmark fades in. The only time the logo moves |

- Animate only position, scale and fade; never width, height or layout.
- A tap never waits for an animation, and every animation can be interrupted.
- When the phone asks for reduced motion, show the end state at once.
- **Never:** bouncing, spinning logos, confetti, parallax, endless loops on work screens, or animated money in tables, PDFs or documents.

## 24 · Build checklist

**Every app screen**
- [ ] Exactly one yellow primary action
- [ ] Hero card with the one key number
- [ ] Money and numbers in Space Grotesk, Indian grouping
- [ ] Colours only from tokens; works in Night and Day
- [ ] Status shown with a word or icon, not colour alone
- [ ] Lucide icons, stroke 1.6, in tinted tiles
- [ ] Tap targets 44 px; main action reachable by thumb
- [ ] Empty, loading, error, offline and no-access states designed
- [ ] Text 12 px or more; contrast checked
- [ ] Gujarati has an English line under it
- [ ] Motion uses the tokens and stops for reduced motion

**Every document and creative**
- [ ] Right company: Government or Private
- [ ] Official letterhead or logo file, not redrawn
- [ ] Logo clear space and minimum size kept
- [ ] Company details from the record, not typed
- [ ] Full amounts, Total in Words, GST split
- [ ] One yellow element at most
- [ ] No emoji, no exclamation marks on documents
- [ ] Gujarati checked by a Gujarati speaker
- [ ] Real photos, city and location named
- [ ] Fonts: Space Grotesk, DM Sans, Anek Gujarati, Hind Vadodara

## 25 · Logo files

| File | Format | Inks | Where |
|---|---|---|---|
| Stacked logo · wordmark · mark | SVG | Black, white, yellow | Design-system artifact → Logos; originals in `public/led/` |
| Horizontal lockup, each company | PNG (cut from letterhead) | Black, white | Design-system artifact → Company lockups |
| Letterheads, both companies | PNG, A4 200 dpi | Black on white | `public/letterheads/` |
| App icon · mark pattern · logo with service line | SVG / PNG | White on navy | `public/favicon.svg`, `public/deck/` |

## Still to come (owner input needed)

- **Brand story:** mission, promise to clients, values.
- **Print colours:** CMYK / Pantone values for brand yellow and navy, from the printer or the original logo designer.
- **Vector files:** the two horizontal lockups, and the letterhead lettering font.
- **Templates:** rate card and proposal cover page.
