# "Interested" in the approved telecaller design (telecaller_minimal.html)

Source file for every citation below: `_design_reference/telecaller_minimal.html` (707 lines). Citations are written as [L{n}](file) = line number in that file. Method: grep for Interested / intr / 'int' / t-int / o-in / hot / S.int / GRP, then full read of every page function (L466-707) and the tag/outcome CSS (L125-145, L340-356).

## 1. Where "Interested" appears, screen by screen

### Takeaway
The word "Interested" is visible in only 4 places: the after-call outcome box (button + sub-screen title), the Leads page (filter chip + green tag on 2 sample rows), the My Calls page (call-history label), and the left-hand guide text. On the other 10 screens the word does not appear; the green "int" colour shows up on a few unrelated items (Today's quote-waiting tag, WhatsApp avatars, a "Won" quote tag, a "Done" task tag).

### Cited Findings

**Outcome box (opens after the red end-call button)**
- `main()` sheet title "How did it go?" with three buttons + one link. The third button is class `opt o-in`, icon `I.ok`, bold "Interested", small grey line "Choose the next step", with a right chevron. Tapping runs `intr()`. — [L679-683](telecaller_minimal.html)
- The other options, for context: "Not answered" (sub-line "Try {t} of 3. We call again tomorrow." or "3rd try. Lead rests for a month."), "Not interested" (sub-line "Lead closes"), and the link "Busy, call me later". Only "Interested" has a chevron and a coloured border. — [L680-683](telecaller_minimal.html); `.o-in{border-color:rgba(16,185,129,.35)}` — [L351](telecaller_minimal.html)
- `intr()` sub-screen: "Back" button (returns to `main()`), the lead's avatar + name + "{phone} · call ended", heading "Interested. What next?", then 3 options — [L685-690](telecaller_minimal.html):
  1. "Send a quote" / "Form opens with the lead filled in" (yellow-tint file icon, chevron) -> `fin('Quote opened for '+name, 1)`; toast "Quote opened for {name}".
  2. "Send details on WhatsApp" / "Rate card and photos" (green-tint WhatsApp icon, no chevron) -> `fin('WhatsApp details sent to '+name, 1)`; toast "WhatsApp details sent to {name}".
  3. "Call back at a time" / "Pick when" (blue-tint clock icon, chevron) -> `times('int')`.
- `times('int')` sub-screen: Back returns to `intr()`; heading "When to call back?" (vs "Busy. When to call?" for the busy path); 4 quick buttons "In 2 hours 4:41 PM", "This evening 5:00 PM", "Tomorrow 11:00 AM", "Monday 11:00 AM"; label "Or pick a time" + a date-time input (default 2026-12-10T16:30); yellow button "Save call-back". Each saves with toast "Call-back booked: {when}, {time}" or "Call-back booked", flagged interested=1. — [L691-697](telecaller_minimal.html)
- `fin(msg, interested)`: counts a pick-up, adds 1 to `S.int` if interested, adds 1 to `S.quotes` if the message starts with "Quote", removes the lead from the queue, closes the sheet, shows the toast, returns to Today. — [L701-702](telecaller_minimal.html)
- All three Interested branches are marked interested=1; the busy call-back path is interested=0 (`const i=k==='int'?1:0`). — [L692](telecaller_minimal.html)

**Today (`today()`)**
- The word "Interested" is NOT shown. The queue has a hidden group `int` labelled 'Interested' in `GRP`, but Today only uses the group's colour class (`GRP[n.g][1]`), never its label (`GRP[x][0]` is never read). — [L466](telecaller_minimal.html), [L527](telecaller_minimal.html)
- Queue order is call-back promised, new lead, interested, try again (`ORDER=['cb','new','int','old']`). — [L467](telecaller_minimal.html), [L477](telecaller_minimal.html) (sort in `queue()`)
- Only one sample lead is in group `int`: J D Mehta, Mehta Clinic, stage QuoteSent, heat hot, reason "Quote waiting since today", note "Wants 3 months, will confirm with partner", open quote UA-2026-0992 Rs 17,700 Sent. When he reaches the top card the tag reads "Quote waiting since today" in green (`t-int`), with a green avatar. — [L474](telecaller_minimal.html), [L527-528](telecaller_minimal.html)

**Leads (`leads()`)**
- Filter chips: "All 3,845", "New 1", "Interested 18", "Follow-up 127", "Quote sent 12", "Nurture 122", "Won 26", "Lost 3,558". Tapping "Interested" sets `leadF='Interested'` and shows only rows whose label is exactly "Interested". — [L556](telecaller_minimal.html), [L553](telecaller_minimal.html)
- Sample rows with the green "Interested" tag (`t-int`): "Chintan Agro Services" (Today, hot dot) and "ennoweraenterprise" (Yesterday, warm dot). So the chip says 18 but only 2 sample rows show. — [L549](telecaller_minimal.html)
- Avatar colour map: `LG={New:'new',Interested:'int','Quote sent':'int','Follow-up':'cb'}` -> "Interested" AND "Quote sent" rows both get the green avatar, but "Quote sent" rows get a violet `t-vi` tag. — [L550](telecaller_minimal.html)
- Tapping any lead row runs `openLead()` -> the single sample Lead page (it does not open the tapped lead). — [L558](telecaller_minimal.html), [L654](telecaller_minimal.html)
- Each row also has a heat dot (`h-hot` rose, `h-warm` amber, `h-cold` blue) before the name. — [L143](telecaller_minimal.html), [L558](telecaller_minimal.html)

**My Calls (`calls()`)**
- Today tab first row: "2:36 PM · J D Mehta · 3m 12s · Interested" (data includes class `t-int`, but the row renders the word as plain grey sub-text, not a coloured tag). Other labels: "Not answered", "Call back", "Tap only, not dialled", "Not interested". Rows are not tappable. — [L630](telecaller_minimal.html), [L633](telecaller_minimal.html)

**Guide panel (left of the phone, not in the app)**
- "Pick **Not answered**, **Not interested** or **Interested**." — [L377](telecaller_minimal.html)
- Under "New": "Skip button, Interested filter" — [L398](telecaller_minimal.html)
- "Hot leads, full queue: **Leads** page" (hot leads moved off Today). — [L391](telecaller_minimal.html)

**Green `int` colour used without the word "Interested"**
- WhatsApp chats: every chat avatar uses `iniBox(name,'int')` (green). — [L578](telecaller_minimal.html)
- Quotes: "Won" tag uses `t-int` (green) for UA-2026-0953 Dinkal. — [L559](telecaller_minimal.html)
- My Work: "Done" task tag uses `t-int`. — [L586](telecaller_minimal.html)

## 2. What tapping each one does

### Takeaway
Only the outcome-box button leads anywhere: Interested -> "Interested. What next?" -> quote / WhatsApp / call-back time. The Leads chip only filters the list; tags and the call-history label are not tappable.

### Cited Findings
- Outcome "Interested" -> `intr()` sub-screen with "Send a quote", "Send details on WhatsApp", "Call back at a time". — [L682](telecaller_minimal.html), [L685-690](telecaller_minimal.html)
- "Call back at a time" -> "When to call back?" time grid + "Save call-back". — [L689](telecaller_minimal.html), [L691-697](telecaller_minimal.html)
- In the prototype every final choice only shows a toast and returns to Today; "Send a quote" does not actually open a quote form (toast "Quote opened for {name}"). — [L687](telecaller_minimal.html), [L703](telecaller_minimal.html)
- Leads "Interested 18" chip -> re-renders the list filtered to label "Interested"; empty-state text if nothing matches: "No leads here" / "Try another filter." — [L553](telecaller_minimal.html), [L558](telecaller_minimal.html)

## 3. How the design defines an "Interested" lead, and counts

### Takeaway
The design never states a rule for what makes a lead "Interested". It treats "Interested" as its own lead label next to New / Follow-up / Quote sent / Nurture / Won / Lost, with a sample count of 18. There is no "Follow-up stage + hot" rule anywhere in the file.

### Cited Findings
- Leads chip count "Interested 18", alongside "Follow-up 127" and "Quote sent 12" — the chips are written as if Interested were a separate stage. — [L556](telecaller_minimal.html)
- The data model in `SEED` has `stage` values New / Working / QuoteSent / Nurture and a separate `heat` (hot/warm/cold); "Interested" is not a stage value there, it is only a queue group `g:'int'`. — [L471-476](telecaller_minimal.html), [L469](telecaller_minimal.html) (`STAGE` map has no Interested)
- The one `g:'int'` queue lead (J D Mehta) is stage QuoteSent + heat hot — i.e. in the Today queue "interested" group means a lead waiting on a quote, not a Follow-up lead. — [L474](telecaller_minimal.html)
- The two "Interested" Leads rows are hot and warm, so the label is not tied to heat=hot. — [L549](telecaller_minimal.html)
- The Dashboard "Lead pipeline" panel lists New 1 / Follow-up 127 / Quote sent 12 / Nurture 122 / Won 26 — no Interested row. — [L570](telecaller_minimal.html)
- `S.int` starts at 2 and goes up by 1 on every Interested outcome, but it is never displayed on any screen. — [L478](telecaller_minimal.html), [L701](telecaller_minimal.html)

## 4. Colour / class

### Takeaway
Interested = green throughout: tag class `t-int`, outcome button class `o-in`, avatar tone `int`, all from the same green (rgba(16,185,129) background at tint opacity, text `--green-t`).

### Cited Findings
- `.t-int{background:rgba(16,185,129,var(--tint));color:var(--green-t)}` — [L132](telecaller_minimal.html)
- `.o-in .oi{background:rgba(16,185,129,var(--tint));color:var(--green-t)}` and `.o-in{border-color:rgba(16,185,129,.35)}` — [L350-351](telecaller_minimal.html)
- Avatar tone `int:['rgba(16,185,129,.16)','var(--green-t)']` — [L468](telecaller_minimal.html)
- `--green-t` = #34d399 (night) / #047857 (day); `--tint` .14 night / .12 day. — [L25-26](telecaller_minimal.html), [L32-33](telecaller_minimal.html)
- Other tags for comparison: `t-cb` amber (Follow-up / Call back), `t-new` blue, `t-old` grey (Nurture / Not answered), `t-ni` red (Lost / Not interested), `t-vi` violet (Quote sent). — [L130-135](telecaller_minimal.html)

## 5. Where "Interested" is absent

### Takeaway
Absent from Today (label), Follow-ups, Quotes, Dashboard (tiles + pipeline), WhatsApp, Renewals, My Work, My Pay, My Leave, Me, and the Lead page.

### Cited Findings
- Follow-ups rows show only time, name and a note ("ma", "cna", "Need B2B", "Call after Diwali", ...); no status tag at all. — [L540-546](telecaller_minimal.html)
- Quotes chips are All 536 / Sent 13 / Won 23 / Lost 500; tags Sent/Won/Lost only. — [L559-566](telecaller_minimal.html)
- Dashboard tiles: Callbacks due, Connected, Worked, In queue, Quote chase, Pay chase — no Interested tile; pipeline has no Interested row. — [L517](telecaller_minimal.html), [L567-571](telecaller_minimal.html)
- Lead page (sample narendra_vaghela@yahoo): sub-title "Follow-up · Warm"; history "Stage changed · New to Follow-up"; no Interested anywhere. The "More" sheet has no Interested / mark-as-interested action. — [L655-667](telecaller_minimal.html)
- Today shows the group only via colour; the word never renders (see section 1). — [L527](telecaller_minimal.html)

### Inferences
- Because "Interested 18" sits as a chip next to stages, a builder could read it as a new lead stage. The frozen live contract allows only New | Working | QuoteSent | Won | Lost | Nurture (project CLAUDE.md §28), so the live app would have to compute "Interested" from other fields, not add a stage. The design gives no rule for that computation.
- In the design, an Interested outcome always ends in one of: a quote, a WhatsApp send, or a timed call-back. There is no "Interested, no next step" path.
- The Leads chip count (18) and Dashboard pipeline (no Interested row) don't reconcile in the sample data: chips sum Follow-up 127 + Interested 18 separately while pipeline only shows Follow-up 127.

### Gaps
- No definition in the file of which leads count as "Interested" (no filter rule, no stage/heat/outcome mapping). The "Follow-up stage leads that are hot" idea from the brief is not in the design file.
- The source of the sample number 18 is not stated (the guide says numbers are from Rima's live pages on 9 Dec "unless marked sample", L372, but no note says where 18 came from).
- What an Interested outcome writes to the database is not shown (prototype only toasts).
