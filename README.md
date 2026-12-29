# People Keeper

Jot a messy line about someone. It files itself under the right person, sorts it (plan, like, dislike, gift, gift idea, fact), and brings it back when there's something to ask about.

> Sarah going to Portugal in May, hates cilantro, gave her the blue scarf for xmas

It uses plain rules, with no AI, no subscription and no outside libraries. It works offline.

## Your notes never belong in this repo

| Repo | Visibility | Holds |
|---|---|---|
| `people-keeper` | Public | The app only |
| `people-keeper-data` | **Private** | `data.json`, your people and notes |

The app checks that the data repo is private each time it syncs, and refuses if it isn't.

## Set up

### 1. Turn on the app's web address
In this repo: **Settings > Pages**. Under **Branch** choose `main` and `/ (root)`, then **Save**. After a minute or two the app is at `https://YOURNAME.github.io/people-keeper/`.

### 2. Put it on your iPhone
Open that address in Safari, tap **Share**, then **Add to Home Screen**. From then on, open it from the icon. **Do the steps below inside the Home Screen app**, because it keeps its data separate from Safari. Needs iOS 16.4 or later.

### 3. Make an access key
1. On GitHub, open **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. Set an expiration date. You'll need a new key when it runs out.
3. Under **Repository access**, choose **Only select repositories** and pick only `people-keeper-data`.
4. Under **Permissions**, set **Contents** to **Read and write**.
5. Copy the key. In the app, open **Settings**, enter `YOURNAME/people-keeper-data` and the key, then tap **Connect**.

### 4. Import contacts
In Contacts, tap **Lists**, press and hold a list, tap **Export**, and save it to Files. In the app, open **Settings > Choose contacts file**. Only names, nicknames, birthdays and work are kept.

## Tips
- Start a note with `!` to force a follow-up.
- A follow-up comes back the day after its date, or after two weeks if there is no date.
- Tap any chip under a note to change the person, the type or the follow-up.
- For "Mom", edit the person and add it under **What you call them**.
- Dates like `5/12` are read month first.

## Good to know
- The access key is stored on your device. Anyone with your unlocked phone could read your notes. If you lose the phone, delete the key on GitHub.
- Other sites you publish at `YOURNAME.github.io` share browser storage with this one, so only publish pages you trust there.
- Deleted notes stay in the private repo's history.
- If the same note is edited on two devices before they sync, the newer edit wins.

## Working on the code
```
npm start   # http://localhost:8080
npm test    # needs Node 20 or later
```
`js/parse.js` holds the sorting rules and `js/dates.js` reads dates. Change `VERSION` in `sw.js` whenever you change a file, or phones will keep the old copy.
