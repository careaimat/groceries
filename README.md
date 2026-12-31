# Groceries

What to cook, what is left, and what to buy.

A static page with no build step. The kitchen lives in the owner's own Google Sheet, and each device keeps the last known copy. No personal data or keys are in this repository; the numbers in `design/` and `test/` are made up.

- `screen.js` what the four screens show, `view.js` puts it on the page, `core.js` the rules for what is left, `store.js` saves and syncs, `app.js` connects Google and Telegram
- `backend/SETUP.md` how to connect a sheet and what goes in it
- `design/prototype.dc.html` the approved design
- `node --test test/all.test.mjs` runs the checks
