# HR pages: design (hr_simple.html) vs live app, 13 Dec 2026

Checked on screen at phone width (412 px), design and live side by side, signed in as Riya, view only.

## Looks wrong (design is clearly different)

1. Boxes inside an extra box (Approvals "Done today / December so far", Me, Monday side cards). Cause: the app's old popup style `.md` (legacy-compat.css) leaks onto the HR page's `.md` column, giving it a grey background, a border, a max height of 810 px and its own scroll bar. The office pages already undo this (office-new.css line 303); HR does not.
2. Bottom menu: design is a plain bar with "Hiring Approvals Monday People Roles Me" in normal letters. Live is the app's floating pill with CAPITAL letters and "APPROV..." cut off.
3. Person file: "Change" (photo) and "Fix date" (joined) are boxed buttons that wrap to a new line; "Turn off" sits lower than "On". Design: one line per row, blue text link on the right, all on the same line.
4. Hiring tabs: live shows a grey scroll bar under the tabs; design shows a thin underline.
5. People "Team Work / Team Evening" buttons: Team Work has a tiny icon, Team Evening has none. Design: same-size icon on both.
6. Hiring: extra line "Sunday 13 December · 16 people need you" under Add candidate. Not in the design.

## Numbers that are wrong on screen

7. People "Not in yet 17" on a Sunday (an off day). Should say nothing is expected today.
8. People "On probation 0": probation dates are not filled for anyone, so the tile and the "probation ends" reminder never show. Design works it out from the joining date (+6 months).
9. Monday meeting shows "Monday 7 December" on Sunday 13 Dec. Design shows the coming Monday (14 Dec).
10. Hiring > Joining shows Devang Patel twice (two candidate rows for one person).

## Small wording differences

11. Monday "Not thanked" chips use full names in capitals (DIXITA UMEDBHAI GOHEL); design uses first names.
12. Person file letters say "Offer letter"; design says "Joining letter".
13. Approvals "December so far" note still reads like the old rule; design text is older still (12 days after 9 months). Live Roles page is correct.

## Same as the design (checked)

Hiring hero, number tiles, Open / Not selected / Open jobs lists, Training steps popup; Approvals hero + tabs + note; Monday both tabs; People hero, tiles, tabs, Needs you, Everyone rows; person file sections and order; Roles; Me sections.

## Not checked

Popups that save (offer, call result, leave, change pay) were opened only where safe; no button that writes was tapped.
