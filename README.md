# Cashbook: how to use it

Cashbook is your personal cash and finance manager. It tracks cash in hand and your bank accounts, plans a monthly budget, compares it with what actually happened, and produces proper reports. It works offline. With cloud sync on, your PC and phone show the same books, live, behind your own login.

It follows the "Option D" layout from the design: a teal sidebar, dark or light theme, the dashboard, and the budget, variance and report screens.

## Opening it
- **PC:** double-click the **Cashbook** shortcut on your desktop. It opens the online Cashbook (**https://ujithskbj-source.github.io/cashbook/**) in its own Microsoft Edge window. To recreate the shortcut, double-click **Add desktop shortcut.cmd** in this folder.
- **Phone:** the installed app or the APK (see "Installing the app" below).
- Opening **index.html** straight from this folder now only shows a "Cashbook has moved online" page. That copy can't sync. If you entered data there earlier, the page has a **Download my data** button; add the file in the online app with **Settings › Restore from backup › Add to my books**.

## Logging in
Cashbook asks for your **username and password** every time it opens. It also asks after it has been in the background for 5 minutes (change this in **Settings › Login & security**) and after a long time with no use. **Lock** in the sidebar locks it straight away.

- **With cloud sync on**, your login is your cloud account: your email as the username, and your password. It is the same on the PC and the phone, and your books follow it. The first time, choose **First time? Create account**; on every other device, just log in.
- **Without cloud sync**, Cashbook asks you to create a username and password for that device.
- **Fingerprint:** on a phone with a fingerprint reader, after you log in, Cashbook offers **Unlock with your fingerprint**. Turn it on and the phone asks for your fingerprint each time; the password still works. On a Windows PC the same option uses **Windows Hello** (face, fingerprint or PIN). Switch it on or off in **Settings › Login & security**.
- **Forgot password?** With cloud sync, the login screen emails you a reset link. Without cloud sync a password can't be recovered: the screen offers to erase Cashbook on that device so you can start again and restore a backup.
- The password itself is never stored, only a salted hash of it. The lock keeps other people out of the app; it doesn't encrypt the copy saved on the device, so keep the phone's own screen lock on as well.

## First steps
1. On the welcome screen, enter your cash in hand today and each bank account with today's balance, then click **Start**. To look around first, click **Try it with sample data**. When you're ready for real data, go to **Settings › Delete all my data**.
2. Press **+ New entry** (or the **N** key) for every expense, income or transfer. An ATM withdrawal is a transfer from a bank to Cash in hand.
3. Use **Journal Entries** only for corrections, written in debits and credits.
4. Set up your accounts and categories in **Masters**, with main accounts and sub accounts (below).

## Main accounts and sub accounts
Any account or category can have sub accounts of the same type. Examples: **Utilities › Electricity** and **Utilities › Water**; **Food & groceries › Supermarket**; **Commercial Bank › Savings**.

- In **Masters**, click **+ Sub** next to an account to add a sub account under it, or open any account and choose its **Main account**. Choose "None" to make it a main account again.
- In entry forms, a main account that has sub accounts is a heading: pick one of its sub accounts. Entries made before you added the sub accounts stay on the main account, shown as "(general)".
- The dashboard, reports and budget show each main account with its total, and its sub accounts indented underneath. Totals never count anything twice.
- Budgets are planned per sub account; the main account's row adds them up.

## Deleting
- **Entries:** the bin icon at the end of each row in Income, Expenses, Transfers and Journal Entries, or **Delete** inside an entry.
- **Accounts and categories:** open it in Masters › **Delete**. If it has entries, you choose another account of the same type to move them to, together with its opening balance, budget and cash counts, so nothing is lost. Its sub accounts move up a level.
- **Cash counts:** the bin icon in the Cash counts list. If the count posted an over/short entry, you can delete that too.
- **A whole year's budget:** Budget › Plan › **Clear the budget**.
- After every delete, an **Undo** button appears at the bottom for about 9 seconds.
- Entries in a closed month can't be deleted until you reopen the month in Settings.

## What each screen does
| Screen | What it's for |
| --- | --- |
| Dashboard | This month's income, expenses, surplus, cash and bank balances, a 6-month chart, the P&L and the month-close checklist |
| Income / Expenses / Transfers | Every entry by month, with a search box, a total per category and a delete button per entry |
| Journal Entries | Adjustments; debits must equal credits |
| Cash in Hand | The cash book with a running balance, plus **Count cash** by notes and coins. A difference can be posted to "Cash over / short" |
| Bank Accounts | Each bank's statement view. **Reconcile with statement**: tick the items on your bank statement and enter its balance. When the difference is 0, click Finish |
| Budget › Plan budget | 12 months × every category, grouped under main accounts. Copy last year's actuals or budget, spread a yearly amount, or increase everything by a percentage. Months that differ from the usual amount are highlighted |
| Budget › Budget vs Actual | Variance by month or year to date, with A (adverse) and F (favourable) and a short summary of where you went off plan |
| Reports | P&L, Balance Sheet (net worth), Trial Balance, Cash Book, Bank Transactions, Bank Reconciliation Statement, Income, Expenses by Category, Month-by-Month, Budget vs Actual. **Save as PDF** and **Print** use the browser's print dialog (choose "Save as PDF"). **Download Excel** saves a CSV that opens in Excel |
| Masters | Main accounts and sub accounts, opening balances, hiding and deleting |
| Settings | Login & security, cloud sync, Google Drive backups, backup files and restore, closed months, theme |

## Closing a month
When a month is over: reconcile each bank to the month-end statement, count the cash, and tick "Review journal entries". The dashboard's **Close** button then locks that month, so reconciled figures can't change by accident. You can reopen a month in **Settings**.

## Google Drive backups, every 2 minutes
On the PC, Cashbook backs itself up into your Google Drive folder. Set it up once:

1. Open Cashbook on the PC and click **Choose folder** on the dashboard (or **Settings › Google Drive backups › Choose backup folder**).
2. Pick **H: › My Drive › Cashbook Backups** (the folder is already there), then allow Cashbook to save changes to it.

From then on, while Cashbook is open on the PC, it checks every 2 minutes and saves a full backup whenever anything changed. It also saves when you switch to another window. Google Drive uploads the files to the cloud:

- `Cashbook-backup-latest.json` is always the newest copy.
- `Cashbook-backup-YYYY-MM-DD.json` holds each day's final state; the last 60 days are kept.

After the PC restarts, Edge may ask once to allow the folder again. Choose **Allow on every visit**. If backups pause, the sidebar shows **Drive backup paused · Resume**.

On the phone, every change goes to your cloud account the moment you save it. **Settings › Save a backup to Google Drive now** sends a backup file to the Drive app through the share sheet.

To bring a backup back: **Settings › Restore from backup**, pick the file, then:
- **Add to my books** keeps everything you have and adds what's only in the file.
- **Replace my books** makes your books exactly the file.

## Cloud sync: the same books on your PC and phone, live
With cloud sync on, log in with the same username (email) and password on the PC and the phone. Both then show the same books:

- An entry saved on one device appears on the other within a second or two, with a short "Updated from your other device" note. The status shows **Synced** in the phone's top bar and **Synced · PC & phone** in the PC sidebar.
- Offline, you keep working. Changes are kept on the device and upload when the connection is back, and the status says **Offline** until then. A change the cloud hasn't confirmed is sent again the next time Cashbook starts, so nothing is lost.
- Only what changed is uploaded: each entry, account, cash count, budget year and reconciliation is its own small record.
- If both devices change the same entry, the later change wins.
- The first time a device that already has books logs in, Cashbook asks what to do. **Merge both (recommended)** keeps every entry from both. **Other choices…** lets you keep only one copy.
- **Log out** (Settings › Login & security) keeps the books on that device and in the cloud.

### One-time setup (done)
Cloud sync is set up in the Firebase project **Cashbook** (`cashbook-79cae`, database in asia-south1 Mumbai, free Spark plan) in your Google account. Manage it at **console.firebase.google.com**. The steps below are kept for reference, for example to set it up again in another project.

Cloud sync uses Google Firebase, which is free at this size (50,000 reads and 20,000 writes a day). The steps:

1. Go to **console.firebase.google.com**, sign in with your Google account, and click **Create a project**. Name it, for example, `cashbook`. Google Analytics isn't needed.
2. **Build › Authentication › Get started › Email/Password**: switch on **Email/Password**, then Save.
3. **Build › Firestore Database › Create database**. Pick the location nearest to you (for Sri Lanka, `asia-south1 (Mumbai)`), and start in **production mode**.
4. In Firestore, open the **Rules** tab. Replace everything there with the contents of **firestore.rules** from this folder, then click **Publish**. These rules let each account read and write only its own books.
5. Click the gear icon › **Project settings** › **Your apps** › the web icon `</>`. Register an app called `Cashbook` (no Firebase Hosting needed), and copy the `firebaseConfig = { ... }` block it shows.
6. Open **firebase-config.js** in Notepad. Replace `window.FIREBASE_CONFIG = null;` with `window.FIREBASE_CONFIG = { ...the values you copied... };` and save.
7. Add `ujithskbj-source.github.io` in **Authentication › Settings › Authorized domains**.
8. Publish the change (it's on GitHub Pages, see below). Then open Cashbook and choose **First time? Create account**.
9. Once your account exists, switch off new sign-ups: **Authentication › Settings › User actions**, untick **Enable create (sign-up)**. Then nobody else can create an account in your Cashbook.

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

## Files
- `index.html` is the page, and `styles.css` holds the styling.
- `app.js` is the data and accounting engine, including main and sub accounts and Undo.
- `views.js` has the dashboard, lists and entry forms.
- `accounts.js` has cash, banks, masters and settings.
- `budget.js`, `reports.js` and `boot.js` cover the budget, the reports and start-up.
- `lock.js` is the login, the app lock and fingerprint unlock.
- `cloud.js` is the cloud sync, and `backup.js` the 2-minute Google Drive backups.
- `firebase-config.js` holds your Firebase settings, and `firestore.rules` the security rules to paste into Firebase.
- `vendor/` is the Firebase library, the same one Stockbook uses.
- `sw.js` and `manifest.webmanifest` handle offline use and installing on the phone, alongside the icons.
