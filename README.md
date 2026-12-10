# Reprography Center Record App

Federal College of Education, Iwo. Records every printing and photocopy job (with waste paper), gives a summary for any day or date range, and downloads the full table and the summary as Excel/CSV and PDF.

Stack: React (Vite) + Tailwind CSS, Supabase (database), GitHub, Vercel.

## What it does

- **PIN pad** before anything loads. Default PIN `0000`, a change is forced on first login (0000 is not allowed again). 5 wrong tries lock the pad for 5 minutes. Auto-locks after 10 minutes idle. Lock button in the header.
- **Printing** and **Photocopy** tabs, recorded and summarised separately.
- Price fills in automatically and live. It can be overridden for a reduced price. Nothing labelled "Adjusted" is shown in the records table or in the downloads; a reduced price just shows the standard price faintly struck through under the final price. The audit trail in `/admin` still tracks it.
- **Payment mode (Cash or Transfer)** on every entry. It can be corrected later when editing, shows in Records, and the Summary, home strip and downloads split the money into Cash and Transfer.
- **Enter by pages or by price.** The entry form has a **By pages / By copies** and **By price** switch. In By price mode the cashier types the amount paid and the app shows how many pages or copies that is (printing N250 = 3 pages, photocopy N100 = 3 copies). If the amount falls between two prices (printing N200 buys 2 pages = N150), it shows how much is left over. It always gives the most the money can buy, works with whatever rates are set, and saves the entry as pages/copies with the amount paid as the final price. Under one page or copy it will not save.
- Optional **waste (sheets)** and **note** on every entry.
- **Records**: filter by day or range, Edit and Delete (delete asks to confirm), "Edited" label with time.
- **Summary**: jobs, pages/copies and amount for printing and photocopy, total waste, grand total.
- **Downloads**: Full table and Summary table, each as Excel/CSV and PDF. PDFs carry the school logo, college name, section name and date range in the header (the logo is used in PDFs only, `src/assets/fce-iwo-logo.png`).
- **Rates** are shown (read-only) at the top of the entry forms. Only the admin can change them, in the Admin area (it also needs the admin PIN). New rates apply to new entries only.
- **Today so far** running total on the home screen.
- **Named staff.** In the admin area, add each staff member with a name and a temporary 4-digit PIN (not 0000, and not one already in use). They log in with their own PIN, see "Welcome, name", choose their own PIN on first login, and their name stays in the header. Every entry records who logged it (shown as "By" in Records and "Logged by" in the CSV/PDF; the Summary adds a by-staff split when more than one person worked). Admin can rename, reset a PIN (new temporary PIN) or remove a person (their PIN stops working, their past entries keep the name) and restore them.
- **Expenses.** An **Expenses** tab records money spent (amount, what it was for, paid from cash or transfer, and the date it was made). Expenses are taken off the available balance. They can be deleted until they are handed over. In the full-table downloads (Excel/CSV and PDF) the expenses come in their own table straight after the records, listed by the date each expense was made, with total expenses and the balance after expenses. The summary downloads add the same two lines.
- **Available balance and handover.** The home screen shows the **available balance** (money collected minus expenses, for everything not yet handed over), split into cash and transfer. **Hand over** asks which days (default: everything so far), shows what will be handed over, and clears those days from the balance. Nothing is deleted: records and reports still list everything, but handed-over entries and expenses are marked and locked from editing. Only the admin can **Undo handover** (Admin area > Handovers). Handovers are also in the audit trail and in backups.
- **Both (printing and photocopy together).** For a customer who does both, the **Both** option takes the printing and photocopy amounts at once, each with its price in front of it and the total below, then saves them as two normal entries (all or nothing) that show in their own Printing and Photocopy records.
- **Paid in advance (pending jobs).** For customers who pay before the job is done, tick **Paid in advance, job not done yet** on any entry form and enter the customer's (or representative's) name. The money is held aside in the **Pending** tab and is NOT in the balance, Today, Summary, handover or reports. When the job is done, **Mark as done** turns it into normal Printing/Photocopy entries (dated that day, with optional waste) and the money joins the balance. An entry saved as done by mistake can be moved back to pending from its Edit window (**Move to Pending**): it leaves the records and balance and is held again, keeping the day it was paid. Staff or the admin can cancel a pending job when the customer takes the money back (a reason is required and the audit trail keeps who did it). A cancelled job never creates an entry, so it never appears in any record, summary or export; only jobs still pending show, as the separate held line. The home screen and Summary show the held amount on a separate line. Pending jobs are included in backups.
- **Install as an app.** Works as a PWA: an **Install** button (Android and desktop Chrome/Edge) or a short "Share, Add to Home Screen" guide (iPhone Safari). Opens full-screen from the home screen. Records are always read live; only the app shell is kept for offline opening.
- **Admin shortcut**: on the staff PIN pad, tap the printer icon 5 times within 3 seconds to jump to the admin PIN pad (same idea as flo). You can also type `/admin` after the site address.
- **Admin area** at `/admin` with its own PIN (also forced to change): reset the staff PIN, change the admin PIN, edit rates, audit trail (every edit/delete), export/restore backups, and automatic daily backups.

Pricing (stored in the database, never hard-coded):

| Printing | | Photocopy | |
|---|---|---|---|
| 1 page | N100 | 1 copy | N50 |
| 2 pages | N150 | 3 copies | N100 |
| 3 pages | N250 | 7 copies | N250 |

## How the PINs stay out of GitHub

PINs are never in the front-end code or the repo. They live in Supabase as bcrypt hashes. The browser only ever sends the typed PIN to a database function (`login`), which checks it on the server, enforces the 5-try lockout, and returns a short-lived session token. The public Supabase "anon" key cannot read or write any table directly (Row Level Security is on with no policies). Everything goes through the functions in `supabase/schema.sql`.

## Setup (about 15 minutes, all free tier)

### 1. Supabase
1. Create a free project at supabase.com.
2. Open **SQL Editor > New query**, paste the whole of `supabase/schema.sql`, click **Run**. (Safe to run again; it never resets PINs or deletes records.)
3. Open **Project Settings > API** and copy the **Project URL** and the **anon public** key.

### 2. GitHub
```bash
git init
git add .
git commit -m "Reprography Center Record App"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/reprography-center.git
git push -u origin main
```
`.env` is git-ignored. Only `.env.example` (empty) is in the repo.

### 3. Vercel
1. vercel.com > **Add New > Project** > import the GitHub repo. Framework preset: **Vite** (auto-detected).
2. Add two **Environment Variables**:
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon public key
3. **Deploy**.

### 4. First use
1. Open the site, enter `0000`, then choose a new 4-digit staff PIN.
2. Open `/admin`, enter `0000`, then choose a new admin PIN.

Do step 4 right after deploying so nobody else can claim the default PINs.

## Run locally

```bash
npm install
cp .env.example .env     # fill in the two values
npm run dev
npm test                 # pricing tables + database rules
```

## Tests

`npm test` runs 75 tests:
- Every row of the pricing tables in the brief (printing 1-5 pages, photocopy 1-7 copies), plus rates not being hard-coded.
- The real `supabase/schema.sql` on an in-memory Postgres: login, forced PIN change, 0000 refusal, 5-try lockout, hashed PINs, server-side pricing, override/Adjusted, edit and delete with audit rows, rate changes needing the admin PIN, staff PIN reset, export/restore, daily backup, and that the anon role cannot read tables.

## Upgrading an existing database

Already ran an earlier `schema.sql`? Paste the new `supabase/schema.sql` into the SQL Editor and Run it again. It keeps all records and PINs and is safe to run more than once. It adds the payment column (old records become Cash) and the staff table: your current staff PIN becomes a staff member called **Staff** (same PIN, no forced change), which you can rename in the admin area. Old entries show "-" under By.

## Notes

- Dates and times use the device clock (Africa/Lagos for the college). Daily backups use Lagos time.
- PDFs show money as `NGN 1,250` because the standard PDF fonts have no naira sign. The app and CSV show amounts in the same plain way inside the file, with the currency in the column title.
- Lost admin PIN: in Supabase SQL Editor run
  `update settings set admin_pin_hash = extensions.crypt('0000', extensions.gen_salt('bf')), admin_pin_changed = false where id = 1;`
- Supabase free projects pause after about a week with no activity. Opening the app every day keeps it awake; if it ever pauses, click **Restore** in the Supabase dashboard (no data is lost).
