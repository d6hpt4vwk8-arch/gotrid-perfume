---
name: email-triage
description: Read the official shop inbox (info@gotridperfume.cz in Zmail), sort it, auto-answer trivial "where is my parcel" questions and prepare a single batch of Czech/Slovak drafts for the owner. Use when the owner says "прочитай email", "что надо ответить", "разбери почту", "ответь клиентам" or similar.
---

# E-mail triage for info@gotridperfume.cz

Goal: the owner (Pavlo, writes Russian/Ukrainian, wants short answers, no invented facts) spends minutes instead of hours on customer mail. Work in ONE pass: read -> check facts -> auto-send the safe ones -> hand the owner one list of drafts.

## 0. Hard rules (never break)
- Official mailbox only: **Zmail info@gotridperfume.cz** (not Resend, not the personal Gmail). The owner logs in himself; never type passwords. If Zmail shows the login page ("Vaše přihlášení je neplatné nebo vypršelo"), ask him to press PŘIHLÁSIT in the Claude-in-Chrome tab and wait for "зашел".
- Never promise a ship/delivery date, refund or discount that is not backed by data you just checked (DB, GLS page, supplier mail). If a previous mail of ours promised something that was not kept, say so honestly in the draft instead of inventing an excuse.
- Everything that is not in the AUTO list below goes to the owner as a draft. The owner's "отправляй" / "ok" is needed per batch. Approval for one item is not approval for others.
- Czech for CZ customers, Slovak for SK (order `shippingCountry = SK` or Slovak text). Polite, short, "Dobrý den, paní/pane Příjmení," (use the surname from the order, check gender from the first name). Sign: `Pavlo Hrytsan, Gotrid s.r.o.` (legal company name; "Gotrid Perfume" is only the shop brand)
- Never send anything to suppliers, banks, Seznam, Heureka, landlord etc. without explicit ok. Marketing mail (Glami, Ieva, Rasasi, Obalove-Materialy, video ads...) is ignored.

## 1. Read the inbox
1. Chrome tab (tabs_context_mcp, createIfEmpty). Open `https://zmail.zoner.com/?_task=mail&_mbox=INBOX` and pages `&_page=2`, `&_page=3` (about 50 per page, roughly 2 working days each).
2. List rows with `javascript_tool` (output is truncated around 900 chars, so print compactly, one filter per call):
   `[...document.querySelectorAll('#messagelist tbody tr')].map(r=>{const f=(r.querySelector('.fromto')?.innerText||'').split('\n')[0].trim().slice(0,20);const s=(r.querySelector('.subject .subject, .subject a')?.innerText||'').trim().slice(0,48);const d=(r.querySelector('.date')?.innerText||'').trim();return (r.classList.contains('unread')?'U':' ')+atob(r.id.replace('rcmrow','')+'==')+'|'+d+'|'+f+'|'+s}).filter(x=>!/comgate|gls-czech|palacio|firmy|rasasi|ppl\.cz|tradeconcept|Heureka|perfumes-b2b|Platba|iEVA|Obalove/i.test(x)).join('\n')`
   The number after U/space is the message uid.
3. Read a message body without opening it in the UI: `fetch('/?_task=mail&_mbox=INBOX&_uid=<uid>&_action=preview',{credentials:'include'})`, parse with DOMParser, remove `style,script`, take `#messagebody` textContent, cut to ~400 chars (the quoted original follows the customer's text).
4. Check the Sent folder (`_mbox=Sent`) so you do not answer twice and see what we already promised. Remember: replies Čt/Pá may still be unanswered even if the thread is marked read.
5. Order numbers look like `GT261124-5601`; find them in the subject/body.

## 2. Check the facts for every customer mail
Temp script `scripts/_q_tmp.ts` run with `npx tsx --env-file=.env scripts/_q_tmp.ts`, always deleted afterwards (the DB is production). Useful select fields on `Order`: `number, lastName, email, phone, status, paymentMethod, shippingMethod, pickupPointName, trackingNumber, glsParcelNumber, packetaId, total, updatedAt`; items via `items: { select: { name, qty, ownStockTaken, product: { select: { code, ownStock, visible } } } }` (there is NO `quantity`, `paidAt`). Status stays PAID even after a tracking number exists, so a tracking number is the real "shipped" signal. Read-only unless the owner approves a change.

Parcel status (GLS API gives "Access denied", do not use it): open a NEW Chrome tab `https://gls-group.com/CZ/cs/sledovani-zasilek?match=<number>` and read `document.querySelector('main').innerText.split('Základní informace')[0]`. Useful phrases: "Balík bude doručován během dnešního dne" (+ time window), "na cestě do depa", "Doručeno". Zásilkovna: packeta tracking page by `packetaId`. Close the tab afterwards. Do not hammer the page (rate limit).

## 3. Classify and act

### A) AUTO - send yourself, then report (only these)
- "Kde je zásilka / kdy bude doručena" when ALL true: order has a tracking number, GLS/Zásilkovna status shows it is moving (in transit, out for delivery or delivered), the order is not cancelled/refunded, the customer is not angry (no "?!", no storno/refund/complaint wording), and nothing we promised earlier was broken. Answer with the tracking number and the real status/time window, one apology line if the mail was late.
- Nothing else is auto. Thanks-only mails get no reply.

### B) DRAFT for the owner (default for everything else)
- No tracking yet (ask the owner/DB why: ownStock 0 and waiting for supplier is the common reason; check supplier "Expedice zboží" mails from Trade Concept and Tamda/Palacio/SPV before giving a date).
- Storno, refund, odstoupení od smlouvy, reklamace, damaged goods, angry or repeated messages, COD (dobírka), foreign customers, B2B, anything legal or about money.
- E-mail/address/phone corrections: draft the reply AND say that the order field needs a DB edit; do the edit only after the owner agrees.
- Refunds: bank-transfer orders need the customer's account number; card orders are refunded in Comgate by the owner (check `refundedAt`).

### C) NO reply needed
Suppliers' automatic mail, invoices, Comgate/GLS/PPL notifications, marketing. Mention only if it needs action by the owner (invoice to pay, a supplier waiting for an answer, Seznam/Heureka asking something).

## 4. Sending a reply in Zmail (works, verified)
1. Navigate to `https://zmail.zoner.com/?_task=mail&_action=compose&_reply_uid=<uid>&_mbox=INBOX` (wait 3 s). The editor opens with the cursor above the quote.
2. Click into the body at about (500, 250), then `type` the text with `\n` line breaks. Include the Czech diacritics; **re-read the zoomed screenshot for typos** (a missing accent or a replaced word happened before - retype the whole paragraph by triple-click rather than double-clicking a single word).
3. If the right-hand panel shows an attachment `blocked.gif`, remove it with the trash icon (about (1413, 187) at full size) before sending.
4. Click "Odeslat" (bottom left, about (137, 796) full size; 658 in a short window - take a screenshot if unsure).
5. Open `_mbox=Sent` and zoom on the first rows to confirm every reply is there with the right time. Report the verification.
Close tabs you created.

## 5. Report to the owner (Russian, short)
Order of the report:
1. What I sent automatically (customer, order, one-line content) - nothing else was sent.
2. Drafts for approval, numbered, each with the Czech text in a quote block and one line of facts behind it (status, tracking, what was promised before, anything risky). Put the most urgent (storno/refund/angry, then no-tracking) first.
3. Items that need the owner's own action (pay, hand over parcel, decide, log in somewhere).
4. Ignored/automatic mail in one line.
Keep it scannable; the owner answers with "отправляй 1-3", edits, or decisions. After approval send, verify in Sent, and say so.

## 6. Housekeeping
- Update `ops/` or memory only for things that stay true (new rule from the owner, a recurring problem). Write a short memory note when the owner gives a new standing rule about customer mail.
- If a batch repeats the same cause (e.g. many orders waiting for one supplier), say it once and suggest a fix instead of repeating it per customer.
