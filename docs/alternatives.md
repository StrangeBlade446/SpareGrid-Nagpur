# Alternative offers and nearby repairs

**Pitch** — “When the requested part is missing, the maintenance team can compare supplier proposals, check nearby stock and contact workshops from one request. Every lead shows why it appeared. The engineer makes the fit decision.”

## One-minute demonstration

1. In a buyer profile, request four Conveyor bearings, code 6205-2RS, in MIHAN. Choose Bearings. Open My requests → Manage request. Scroll to the bottom to see the workshop fallback. Use the source links to check the workshop's specialty.
2. In a second profile, list six units of 6205-ZZ in Bearings. This tests a similar code. The two part numbers are not assumed interchangeable.
3. In the same supplier profile, open Request board → Offer this part. Change Offer type to Propose an alternative. Enter a demonstration code, the differences and checks, price, pickup time and message. Send the offer.
4. Refresh the buyer's activity and open Manage request. The request remains unchanged. The new section shows the vendor proposal and live listings below the original specification. View quote jumps to the private reply. Additional suppliers can send independent offers.
5. Check the proposal with a qualified person against the machine documentation before acceptance. The final confirmation repeats the alternate code. Accepting reserves the request as before. It does not decrement separate stock or certify suitability.

## Technical design

- React and TypeScript render the supplier controls and requester panels in src/Forms.tsx and src/Options.tsx. The new styles live in src/options.css. The default offer remains the original part.
- POST /api/exchange uses the existing reply action. Optional offer.alternative contains part (2–90 characters) and difference (5–300 characters). Zod checks both in src/service.ts. SQLite stores them in the existing reply JSON. Older replies need no migration. Only the owner and replying supplier can read the proposal. One reply per vendor workspace per request still applies.
- src/options.ts computes leads from current open marketplace stock. It excludes practice listings, private Stockroom records, owned stock and reserved or closed posts. It checks proposed codes, code prefixes in the same category and normalized names where the codes do not show conflicting numeric families. Partial lots show the shortfall. Full lots precede partial lots, then the existing area matrix sorts by estimated distance.
- Direct matches stay in the original match panel. If there are no related listings or vendor alternatives, the alternative panel stays hidden. Suggestions reflect the loaded feed and do not query an engineering interchange catalogue.
- Nearby repair options appears at the bottom of open requests. For buyers it expands when there is no full stock match or original-part quote. It remains accessible when offers exist. Workshops are filtered by category and ordered by the request area, independent of the viewer’s selected area.
- The directory is bundled with the application. No Maps key, GPS or new npm dependency is needed. External search links send only the business or generic service and area to Google Maps when opened. The app does not book repairs. Workshop capacity, fees, response times and suitability are unconfirmed. For categories without a directory match, use the area search.

## Public directory sources

These are service leads, including related equipment specialists. Check the links and telephone numbers before a rollout. Edit the shops list in src/options.ts to update coverage.

- [Shahji Industries](https://www.shahjiindustries.com/Products-Services.html) — motor and mechanical work, including bearing housings. [Contact](https://shahjiindustries.com/Contact-Us.html)
- [Sunil Electricals](https://sunilelectricals.github.io/-sunil-electricals-website/) — motors and pumps.
- [Shree Jagdamba Hydropneumatic](https://www.jhydro.in/hydraulic-pneumatic-cylinder-repairs-services.php) — cylinder and valve service.
- [Samarth Electrocare](https://samarthelectrocare.com/test-repair-centre-division/) — industrial electronics and drives.
- [Reena Mechanicals](https://www.reenamechanicals.co.in/) — conveyor systems and spares, included as a referral lead.

## Release checks

Run npm test and npm run build. The 104 tests include six new tests in tests/options.test.mjs for candidate selection, excluded stock, ordering, proposed codes, repair geography and private reply acceptance. Earlier guides document the preceding releases. For browser rehearsal use separate profiles and test contacts. Avoid calling real businesses during a demo.
