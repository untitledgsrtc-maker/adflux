# "Interested" means three different things today

**Short answer:** the "Interested" button after a call works the same in the design and in the live app. The problems come after the save. Live shows the word "Interested" on two pages (Today and Leads), and each page decides who counts as Interested in its own way. My Calls never shows "Interested". It shows "Connected", and it shows "Connected" for "Not interested" calls too. The design never gave a rule for what makes a lead "Interested", so the builders made up two different rules. You need to set one rule. Then decide what My Calls should say.

Sources: the design file `_design_reference/telecaller_minimal.html`, the live `/tc/*` page code, and read-only database checks on Rima's data on 10 Dec 2026. The live pages were not clicked through in a browser. The on-screen text below comes from the code.

---

## 1. Page by page

| Page | Design | Live (Rima) | Same? |
|---|---|---|---|
| **After-call box** ("How did it go?") | Green "Interested" button → "Interested. What next?" → three choices: Send a quote, Send details on WhatsApp, Call back at a time. The call-back choice opens "When to call back?" with 4 quick times and a date picker. | Same screens, same words, same green. It also saves for real: Send a quote opens the quote form with the lead already filled in. WhatsApp opens the WhatsApp message box. Call back books a follow-up. Every choice marks the lead **hot** on its own. | **Yes** (live does more, as expected) |
| **Today** | The word "Interested" **never shows**. Interested leads are a hidden group, shown only by green colour. The one sample lead in that group is **waiting on a quote**, and its tag says "Quote waiting since today". | Shows a green **"Interested"** tag on the next-call card. Rule: any **hot** lead that is not brand new. Leads with a sent quote are **left off Today completely**. | **No** |
| **Leads** | Filter chip "Interested 18". Two sample rows have a green "Interested" tag. No rule is written down. | Filter chip "Interested" (21 for Rima). Green tag on rows. Rule: stage **Follow-up (Working) + hot**. A red "hot" dot sits beside the green tag. | **Mostly** (live has a rule, the design did not) |
| **Follow-ups** | No tags. Only time, name and a short note. | No tag. The note under the name reads "Interested · check the quote", "Interested · sent details on WhatsApp", or "After call · Interested". | **Close** (live adds the word through the note) |
| **My Calls** | First row: "J D Mehta · 3m 12s · **Interested**". | Shows **"Connected"**. The new after-call box never saves the value that would show "Interested". | **No** |
| **Lead page** | No "Interested" anywhere. | Opens the **old** lead page. No "Interested" there either. It has a Hot / Warm / Cold picker. Setting **Hot** by hand on a Follow-up lead puts it under "Interested" on Leads. | **Same** (but see the hand-set note) |
| **Quotes, WhatsApp, Renewals, Pay, Leave, Me** | No "Interested". (The green colour is reused for "Won" quotes and WhatsApp avatars.) | No "Interested". | **Yes** |
| **Dashboard, My Work** | No "Interested" tile or row. Its pipeline has no Interested line. | Not covered in the live notes. | **Not checked** |

---

## 2. The differences, most important first

**1. Today and Leads pick different people as "Interested".**
Leads counts a lead as Interested only if it is in Follow-up **and** hot. Today counts **any** hot lead. Example from Rima's data: 2 hot **Nurture** leads show "Interested" on Today and "Nurture" on Leads. Same lead, two labels. A telecaller will lose trust in both pages. The pages also look at different lists. Today only looks at leads where she is the telecaller, and stops at 80 leads. Leads also includes leads assigned to her. Rima has **286 hot leads in total**, but only **21** show as Interested on Leads and **23** reach Today.

**2. My Calls says "Connected" for both Interested and Not interested.**
After an Interested call **and** after a Not interested call, the app saves the same word: "connected". So My Calls cannot tell a good call from a lost one. The design showed "Interested" here. Also, Interested → "Call back at a time" shows "Connected", while "Busy, call me later" shows "Call back". She picks a time on the same screen both times, but My Calls shows two different words.

**3. Today shows a different kind of lead from the design.**
In the design, the Interested group on Today was a lead **waiting on a quote** ("Quote waiting since today"). Live takes all quote-sent leads **off Today** and uses "Interested" for hot leads instead. So the design's idea was "chase the quote you sent". Live's idea is "call the hot leads". Those are different jobs.

**4. "Interested" does not always mean the telecaller heard interest.**
Live gives a lead the "Interested" tag when it is **hot**. A lead becomes hot in two ways: she picks Interested after a call, or someone sets Hot by hand on the old lead page. Rima has saved Interested only **once in the last 30 days**, but **21** leads show as Interested. So most of those were marked hot some other way (by hand or from older history). This is an inference from the counts. We did not trace each lead.

**5. "Send details on WhatsApp" can skip the WhatsApp box without telling her.**
Sometimes, after a call, the app shows a "suggest reassigning this lead" box. When that box shows, the WhatsApp box does not open. But the follow-up note still says "sent details on WhatsApp". So the record can say details were sent when nothing was sent.

**6. The hot dot and the Interested tag use clashing colours on Leads.**
On a live Leads row, a **red** hot dot sits next to a **green** Interested tag. Interested and Won are also the same green. This is a small visual problem.

**7. Follow-ups shows "Interested" in the note, but the design shows no tag.**
This one is harmless, even helpful. No action needed unless you want the design kept exactly.

---

## 3. Decisions you need to make

**Decision A: one rule for "an Interested lead".** This is the important one. Pick one, and both Today and Leads will use it:

- **Option 1: Follow-up + hot** (today's Leads rule). It's the strictest, and the smallest change: only Today moves. Hot Nurture leads go back to "Try again" on Today.
- **Option 2: any open lead that is hot** (today's Today rule). Brings hot Nurture leads into the Leads chip. The Leads count goes up.
- **Option 3: she picked "Interested" on her last call.** This is the most honest option, because the label then means she heard interest. Leads marked Hot by hand would no longer count. Rima's count would drop a lot (she saved Interested only once in 30 days).

My pushback: options 1 and 2 both use "hot", and anyone can set hot by hand. If "Interested" is meant to measure telecaller work (for example, for scores or incentives later), only option 3 holds up. If it only means "call these first", option 1 is enough.

**Decision B: should My Calls say "Interested" instead of "Connected"?** I recommend **yes**. Right now "Connected" covers both good and lost calls, so the page hides the one thing she wants to see. Fixing it means saving a separate value for Interested calls. Decide too what an Interested → call-back shows: "Interested" (what she chose) or "Call back" (what happens next).

**Decision C: should quote-waiting leads be on Today?** The design put them there ("Quote waiting since today"). Live leaves them off. If yes, decide whether they appear under "Interested" or under their own name, such as "Quote waiting".

**Decision D: the WhatsApp skip.** Either always open the WhatsApp box after "Send details on WhatsApp", or change the follow-up note when the box was skipped. Right now the record can be wrong.

---

## Appendix: where each finding comes from

Design file: `_design_reference/telecaller_minimal.html`
- After-call box and Interested button: L679-683. "Interested. What next?": L685-690. Call-back times: L691-697. Save step: L701-702.
- Today groups and order: L466-467, L477. The one sample Interested lead (J D Mehta, quote waiting): L474. Today shows colour only, never the word: L527-528.
- Leads chips ("Interested 18"): L556. Sample Interested rows: L549. Filter: L553.
- My Calls "Interested" row: L630, L633.
- Follow-ups (no tags): L540-546. Lead page (no Interested): L655-667. Dashboard pipeline (no Interested): L570.
- Green colours: L132, L350-351, L468.

Live code (paths under `Untitled/adflux/`):
- After-call box: `src/components/tc/TcOutcomeSheet.jsx:110-166` (Interested button 122-126, sub-screen 132-148, times 151-166).
- Save step: `src/utils/tcSaveOutcome.js:23-41` (outcome), `:50-59` (call log becomes "connected" for both Interested and Not interested), `:67-70` (New → Follow-up), `:77-100` (follow-ups), `:84` ("After call · Interested" note).
- Auto-hot: `db/functions/lead_auto_heat_from_outcome.sql:24-49`.
- Quote / WhatsApp / reassign-box order: `src/hooks/useTcCallChain.jsx:131-149`.
- Leads rule and chips: `src/pages/v2/TcLeadsV2.jsx:7, 19-32, 51, 57-63, 107-114`.
- Today rule and list: `src/pages/v2/TcTodayV2.jsx:30-37, 89-95, 208-231, 303-305`.
- My Calls labels: `src/pages/v2/TcCallsV2.jsx:16-19, 81-83`.
- Follow-ups note line: `src/pages/v2/TcFollowUpsV2.jsx:75, 130`.
- Old lead page Hot / Warm / Cold picker: `src/pages/v2/LeadDetailV2.jsx:827, 1035-1045`.
- Colours: `src/styles/tc-new.css:24, 27, 158-160, 194-195`.

Live numbers (Rima, read-only checks, 10 Dec 2026): Leads Interested 21, Follow-up 108, hot leads reaching Today 23 (21 Follow-up + 2 Nurture), hot leads in total 286, leads in her Leads list 7,076. Saved Interested outcomes in the last 30 days: 1. My Calls outcomes in the last 30 days: Call back 2,665, Connected 690, No answer 172, Interested 0.

Not checked: Dashboard and My Work on live. Whether any of the 21 Leads-Interested rows are only "assigned to" her and so never reach Today. The live pages were not opened in a browser.
