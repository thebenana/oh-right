# Oh Right!

Jot a messy line about someone. It files itself under the right person, sorts it (plan, like, dislike, gift, gift idea, fact), and brings it back when there's something to ask about.

> Sarah going to Portugal in May, hates cilantro, gave her the blue scarf for xmas

It uses plain rules, with no AI, no subscription and no outside libraries. It works offline.

## Your notes never belong in this repo

| Repo | Visibility | Holds |
|---|---|---|
| `oh-right` | Public | The app only |
| `oh-right-data` | **Private** | `data.json`, your people, notes and reminders |

The app checks that the data repo is private each time it syncs, and refuses if it isn't.

## Set up

### 1. Turn on the app's web address
In this repo: **Settings > Pages**. Under **Branch** choose `main` and `/ (root)`, then **Save**. After a minute or two the app is at `https://YOURNAME.github.io/oh-right/`.

### 2. Put it on your iPhone
Open that address in Safari, tap **Share**, then **Add to Home Screen**. From then on, open it from the icon. **Do the steps below inside the Home Screen app**, because it keeps its data separate from Safari. Needs iOS 16.4 or later.

### 3. Make an access key
1. On GitHub, open **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. Set an expiration date. You'll need a new key when it runs out.
3. Under **Repository access**, choose **Only select repositories** and pick only `oh-right-data`.
4. Under **Permissions**, set **Contents** to **Read and write**.
5. Copy the key. In the app, open **Settings**, enter `YOURNAME/oh-right-data` and the key, then tap **Connect**.

### 4. Import contacts
In Contacts, tap **Lists**, press and hold a list, tap **Export**, and save it to Files. In the app, open **Settings > Choose contacts file**. Only names, nicknames, birthdays and work are kept.

### 5. Turn on notifications (optional)
You get one notification each morning, with follow-ups that just came due and your reminders for that day. Days with neither stay quiet. It's free: a small daily job in your private repo sends it.
1. Open the app **from its Home Screen icon**, go to **Settings > Notifications**, tap **Turn on notifications**, then **Allow**.
2. Tap **Add the daily job on GitHub**. The file is already filled in, so just tap **Commit changes**. If GitHub opens an empty file, use **Copy the job file instead**, name the file `.github/workflows/notify.yml`, and paste.
3. To send yourself a test, open the private repo on GitHub, then **Actions > Follow-up notifications > Run workflow**.

### 6. Set the timer
GitHub's own schedule can start the job many hours late, so it's only the backup. A free timer at [cron-job.org](https://cron-job.org) starts it on time. The timer's key can start jobs in the private repo, but can't open your notes.
1. On GitHub, [make a second fine-grained key](https://github.com/settings/personal-access-tokens/new). Under **Only select repositories**, pick only `oh-right-data`. Under **Permissions**, set **Actions** to **Read and write**, and add nothing else. Don't reuse the app's key.
2. At cron-job.org, make a free account and create a cronjob:
   - **URL:** `https://api.github.com/repos/YOURNAME/oh-right-data/actions/workflows/notify.yml/dispatches`
   - **Schedule:** every day at 9:00, with your own time zone
   - **Request method:** POST
   - **Headers:** `Authorization` = `Bearer ` followed by the key, `Accept` = `application/vnd.github+json`, and `Content-Type` = `application/json`
   - **Request body:** `{"ref":"main","inputs":{"daily":"true"}}`
3. Turn on its option to notify you when a run fails, and use its test run. A new run should show under **Actions** in the private repo within a minute.

Change the time at cron-job.org. Nothing is sent between 9 PM and 7 AM. When the key expires, make a new one and replace it there.

## Tips
- Start a note with `!` to force a follow-up.
- A follow-up comes back the day after its date, or after two weeks if there is no date.
- Tap any chip under a note to change the person, the type or the follow-up.
- For "Mom", edit the person and add it under **What you call them**.
- Dates like `5/12` are read month first.

## Personal reminders
Add things like stretching or taking meds under **Reminders**, and pick the days for each. They show on the first screen on those days, and come in the daily notification if it's on. Anything checked off before the notification goes out is left off it.

## Good to know
- The access key is stored on your device. Anyone with your unlocked phone could read your notes. If you lose the phone, delete the key on GitHub.
- Other sites you publish at `YOURNAME.github.io` share browser storage with this one, so only publish pages you trust there.
- Deleted notes stay in the private repo's history.
- If the same note is edited on two devices before they sync, the newer edit wins.

- Notifications can show names, notes and reminders on your lock screen. To hide them, open iPhone **Settings > Notifications > Oh Right! > Show Previews**.
- The daily job only knows about notes and reminders that have synced.
- If notifications stop, open the app. It repairs the connection by itself. GitHub emails you when the job fails. Don't rely on this alone for medication you can't miss.
- `push.json` and `sent.json` in the private repo belong to notifications. `push.json` holds a key, so keep it private.

## Working on the code
```
npm start   # http://localhost:8080
npm test    # needs Node 20 or later
```
`js/parse.js` holds the sorting rules and `js/dates.js` reads dates. `js/todos.js` holds the reminder days. `notify/` is what the daily job runs, straight from `main`. Change `VERSION` in `sw.js` whenever you change a file, or phones will keep the old copy.
