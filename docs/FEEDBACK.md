# Player feedback (Google Form)

The footer link "Send feedback" (feedback.js) opens a Google Form in a new tab. No backend: Google hosts the form, stores responses and handles spam/abuse.

- **Form:** "Tic Tac Twist — Feedback", owned by the nascentsoftware Google account (same account as the GA property).
  - Edit: https://docs.google.com/forms/d/1VdzZ4uHmPYb3IFlNzFalTIMInsgmlCm5kW3taEkclFM/edit
  - Public (responder) link: https://docs.google.com/forms/d/e/1FAIpQLSc7UyDAQUVouuKTKwGShx_HjNCu8UntztpzYXlJoXDI0aKcyg/viewform
- **Questions:** Your name (optional, `entry.469740034`), Country (optional, `entry.1968555547`), Your feedback on the game (required, `entry.1250895553`).
- **Country pre-fill:** feedback.js maps the browser time zone to a country (table generated from IANA zone.tab, plus legacy names like Asia/Calcutta), falls back to the language region, and adds `?usp=pp_url&entry.1968555547=<Country>`. The player can edit it. Nothing else (game version, theme) is collected.
- **Settings:** responders = anyone with the link; no sign-in, no email collection, no "limit to 1 response". Confirmation: "Thanks for your feedback! We read every message…"; "submit another response" link off.
- **Notifications:** Responses tab → ⋮ → "Get email notifications for new responses" is on; emails go to the form owner's Gmail. Responses are kept in the form (Responses tab); "Link to Sheets" not set up.
- **Theme:** colour #1F3A5F (game navy), header font Fraunces, question/text font DM Sans, header image `docs/feedback-banner.png` (1568×392, made from the game's paper theme).
- If the form is ever recreated, update `FORM_URL` and `COUNTRY_ENTRY` in feedback.js (entry IDs are in the form page's `FB_PUBLIC_LOAD_DATA_`).
