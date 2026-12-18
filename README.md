# Cashbook: how to use it

Cashbook is your personal cash and finance manager. It tracks cash in hand and your bank accounts, plans a monthly budget, compares it with what actually happened, and produces proper reports. It works offline. Your data stays on your device unless you switch on cloud sync, which keeps your PC and phone on the same books.

It follows the "Option D" layout from the design: a teal sidebar, dark or light theme, the dashboard, and the budget, variance and report screens.

## Opening it
Double-click **index.html** in this folder. It opens in your web browser.

- Always use the **same browser** (for example Chrome or Edge). Your data is saved inside that browser.
- Double-click **Add desktop shortcut.cmd** to put a Cashbook shortcut, with its icon, on your desktop.

## First steps
1. On the welcome screen, enter your cash in hand today and each bank account with today's balance, then click **Start**. To look around first, click **Try it with sample data**. When you're ready for real data, go to **Settings › Delete all my data**.
2. Press **+ New entry** (or the **N** key) for every expense, income or transfer. An ATM withdrawal is a transfer from a bank to Cash in hand.
3. Use **Journal Entries** only for corrections, written in debits and credits.
4. Add, rename or hide categories and accounts in **Masters**. Credit cards and loans go under "Credit cards & loans".

## What each screen does
| Screen | What it's for |
| --- | --- |
| Dashboard | This month's income, expenses, surplus, cash and bank balances, a 6-month chart, the P&L and the month-close checklist |
| Income / Expenses / Transfers | Every entry by month, with a search box and a total per category |
| Journal Entries | Adjustments; debits must equal credits |
| Cash in Hand | The cash book with a running balance, plus **Count cash** by notes and coins. A difference can be posted to "Cash over / short" |
| Bank Accounts | Each bank's statement view. **Reconcile with statement**: tick the items on your bank statement and enter its balance. When the difference is 0, click Finish |
| Budget › Plan budget | 12 months × every category. Copy last year's actuals or budget, spread a yearly amount, or increase everything by a percentage. Months that differ from the usual amount are highlighted |
| Budget › Budget vs Actual | Variance by month or year to date, with A (adverse) and F (favourable) and a short summary of where you went off plan |
| Reports | P&L, Balance Sheet (net worth), Trial Balance, Cash Book, Bank Transactions, Bank Reconciliation Statement, Income, Expenses by Category, Month-by-Month, Budget vs Actual. **Save as PDF** and **Print** use the browser's print dialog (choose "Save as PDF"). **Download Excel** saves a CSV that opens in Excel |
| Settings | Cloud sync, backup and restore, export all entries, closed months, theme |

## Closing a month
When a month is over: reconcile each bank to the month-end statement, count the cash, and tick "Review journal entries". The dashboard's **Close** button then locks that month, so reconciled figures can't change by accident. You can reopen a month in **Settings**.

## Backups
Use **Settings › Download backup** regularly, and keep the file in Google Drive or OneDrive. Do this even with cloud sync on: a backup is a copy you control. **Restore from backup** loads one back.

## Cloud sync: the same books on your PC and phone
With cloud sync on, sign in with the same email and password on the PC and the phone. Both then show the same books:

- An entry saved on one device appears on the other within seconds. The sidebar shows **Synced · PC & phone**.
- Offline, you keep working. Changes upload when the connection is back, and the sidebar says **Offline · will sync later** until then.
- Only what changed is uploaded: each entry, account, cash count, budget year and reconciliation is its own small record.
- If both devices change the same entry, the later change wins.
- The theme and "last backup" stay separate on each device.

Sync is off until you do the one-time setup below. Until then everything stays on the device.

### Signing in on a device
- **The first device:** Settings › Cloud sync › **Sign in or create account** › **Create account**. Your books are uploaded.
- **The phone (or another device):** open Cashbook and choose **Sign in to get my books from the cloud** on the welcome screen. If that device already has books of its own, Cashbook asks which copy to keep: **Use the cloud copy here** (usual), or **Replace the cloud with this device's books**.
- **Sign out** (Settings) keeps the books on that device, but they stop syncing. With sync on, **Delete all my data** only deletes this device's copy and signs it out; the cloud copy stays.
- With sync on, **Restore from backup** and **Replace with sample data** change the books on every device. Cashbook warns you before doing either.

### One-time setup (about 10 minutes, free)
Cloud sync uses Google Firebase, which is free at this size (the free plan allows 50,000 reads and 20,000 writes a day). Do this once on the PC:

1. Go to **console.firebase.google.com**, sign in with your Google account, and click **Create a project**. Name it, for example, `cashbook`. Google Analytics isn't needed.
2. **Build › Authentication › Get started › Email/Password** › switch on **Email/Password** › Save.
3. **Build › Firestore Database › Create database**. Pick the location nearest to you (for Sri Lanka, `asia-south1 (Mumbai)`), and start in **production mode**.
4. In Firestore, open the **Rules** tab. Replace everything there with the contents of **firestore.rules** from this folder, then click **Publish**. These rules let each account read and write only its own books.
5. Click the gear icon › **Project settings** › **Your apps** › the web icon `</>`. Register an app called `Cashbook` (no Firebase Hosting needed). Copy the `firebaseConfig = { ... }` block it shows.
6. Open **firebase-config.js** in Notepad. Replace `window.FIREBASE_CONFIG = null;` with `window.FIREBASE_CONFIG = { ...the values you copied... };` and save.
7. If you host Cashbook on GitHub Pages for your phone, add that address in **Authentication › Settings › Authorized domains** (for example `yourname.github.io`).

Then open Cashbook and go to Settings › Cloud sync.

### Installing the app (phone and PC)
Install link: **https://ujithskbj-source.github.io/cashbook/install.html**

Open it on the device and tap **Install Cashbook**:
- **Android (Chrome):** Cashbook is added to the home screen and the app list.
- **Windows (Edge or Chrome):** it gets its own window and a Start menu entry, and you can pin it to the taskbar.
- **iPhone:** the page shows the Safari steps (Share › **Add to Home Screen**).

Inside the app, an **Install** button also appears in the phone top bar and the PC sidebar whenever the browser can install it.

### Android APK file
Direct download: **https://ujithskbj-source.github.io/cashbook/download/Cashbook.apk** (2 MB, Android 7 or newer)

You can keep this file or share it. Open it on the phone, allow **Install unknown apps** if Android asks, and tap **Install**. The APK opens the hosted app and updates itself with it, so you install the file only once.

The APK was built with PWABuilder (Microsoft's open-source tool). The `android/` folder holds the full package: the APK, the `.aab` file for the Google Play Store, and the **signing key**. It stays in this Google Drive folder and isn't uploaded to GitHub. Keep `android/package/signing.keystore` and `signing-key-info.txt` safe. Any future update of the APK, or a Play Store listing, must be signed with the same key, or phones will refuse to update it.

The app is hosted on GitHub Pages from this folder. Pushing a change publishes it, and installed copies update themselves the next time they open online. Include `firebase-config.js` once it has your settings: those values aren't secret, because the security rules protect the data.

Once sync is on, use the hosted address on the PC as well. If you open `index.html` by double-clicking and sign-in or sync doesn't work there, that's the browser restricting local files; the hosted address avoids it.

## Files
- `index.html` is the page.
- `styles.css` holds the styling.
- `app.js` is the data and accounting engine.
- `views.js` has the dashboard, lists and entry forms.
- `accounts.js` has cash, banks, masters and settings.
- `budget.js`, `reports.js` and `boot.js` cover the budget, the reports and start-up.
- `cloud.js` is the cloud sync.
- `firebase-config.js` holds your Firebase settings, and `firestore.rules` the security rules to paste into Firebase.
- `vendor/` is the Firebase library, the same one Stockbook uses.
- `sw.js` and `manifest.webmanifest` handle offline use and installing on the phone, alongside the icons.
