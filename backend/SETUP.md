# Connect Groceries to your Google Sheet

About 5 minutes, once.

## 1. The sheet
1. Open the Google Sheet named `Groceries` (or create a blank one).
2. Open **Extensions > Apps Script**. Delete what is there, paste all of `backend/Code.gs`, and save.
3. Choose **setupGroceries** in the toolbar and press **Run**. Google asks for permission to this one spreadsheet. Allow it.
   The sheet now has six more tabs: Foods, Meals, Log, Orders, Reviews and Preferences.
4. Open **Project Settings** (the gear), then **Script Properties**. Add `APP_PASSPHRASE` with a passphrase of 8 characters or more.
5. **Deploy > New deployment > Web app**. Execute as **Me**, access **Anyone**. Press Deploy and copy the address ending in `/exec`.
   "Anyone" is safe: every request must prove it is you.

## 2. The site
Open `https://<your-name>.github.io/groceries/?api=<the /exec address>` and type your passphrase.

## 3. Telegram (optional)
1. In @BotFather send `/newbot` and copy the token.
2. In Script Properties add `TELEGRAM_BOT_TOKEN` and `ALLOWED_TELEGRAM_USER_ID` (your numeric id).
3. In @BotFather: `/mybots` > your bot > **Bot Settings > Menu Button**, and give it the same address as in part 2.

## What goes in the sheet
One row per food, meal or suggestion. Ids are short words without spaces (`chicken`). Days are `2026-12-31`.

- **Foods**: `qty` is the amount on `counted_on`, in `unit` (`g`, `ml`, `pcs`, `pots`...). `per_day` is what is usually eaten apart from meals; leave it empty if unknown. `pack` is what one purchase adds. `good_until` is the last good day, `keeps_days` how long a new pack keeps. `role` is `snack` for regular snacks. `regular` is `no` for things not to buy again. `look` picks the surface, one of the names in `food/`; empty means it goes by the name.
- **Meals**: `needs` is `chicken 400, buckwheat 100`, using food ids and their units. `place` is the order.
- **Orders**: text pasted in the app. Once its items are in Foods and Log, fill `sorted_at`.
- **Reviews**: `type` is `health`, `fix` or `habit`; `month` is `2027-01`. `data` and `effect` are JSON:
  - health: `{"score":85,"coverage":82,"low":[["Calcium",61,"milk"]],"rest":[["Fibre",88,"buckwheat"]]}`
  - habit: `{"bars":[{"k":"Lasts","v":"5 days","kind":"eggs","count":10},{"k":"Binned","v":"300 g","kind":"binned","look":"tomatoes","width":30,"bad":true}]}`; other kinds are `bite` and `pour`
  - effect: `{"food":"eggs","set":{"pack":20,"price":1750},"was":{"pack":10,"price":900}}`
- **Preferences**: `shop_day` is the weekday you shop.
- **Log**: everything bought, used, eaten or binned. Only ever add to it. To delete a food or meal, fill `deleted_at`.

## Changing the backend later
Paste the new code, then **Deploy > Manage deployments > pencil > New version > Deploy**. The address stays the same.
"New deployment" would give a new address.

## Backups
The sheet has Google's version history, and **Download a copy** in the app saves everything as a file. To put a file back into an empty sheet, create `data/cloud.json` with `{ "apiUrl": "<the /exec address>", "apiToken": "<API_TOKEN from Script Properties>" }` (it is never uploaded) and run `node cloud/groceries-cloud.mjs restore <file>`.
