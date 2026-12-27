# The shared home

The server is optional. The page on the web and the single file work alone, without a server and without an account. Only a page that comes from a Planta server offers the shared home.

## Try it

```
npm run check
PLANTA_MEMORY=1 PLANTA_CODE=choose-a-code PLANTA_FILES=./data node dist-server/server.mjs
```

Open `http://localhost:8080`. With `PLANTA_MEMORY=1` everything is lost when the server stops. For a real one see [Planta on Umbrel](../deploy/umbrel/README.md).

| Variable | Meaning |
| --- | --- |
| `PLANTA_CODE` | Code for the first account and for a forgotten password. 8 letters or more |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | PostgreSQL. The defaults are `postgresql`, `5432`, `planta` and `planta` |
| `PLANTA_FILES` | Folder for photos and PDFs. The default is `/data/files` |
| `PORT` | The default is `8080` |

## How two copies are joined

Each device keeps its own copy and the last copy that it and the server both had. From these three it can tell who changed what.

- Only one side changed a thing: that change counts.
- Both changed the same thing: the version of the server stays in the home. The other one is kept in a list, with the name of its author. The app asks which one to keep.
- One side removed what the other changed: it stays, and the app asks.
- The list of open choices belongs to the home. Everybody sees it, and one answer is enough.

The device does the joining. The server only refuses a copy that was made from an old version. The device then joins again.

Nothing changes on the screen from outside while a person drags or types.

Each version has a random tag, and the server remembers the tags. When it does not know the tag of a device, it was set back to a backup, or the home was removed and shared again. The device then does not take missing things for removed things. The marks of the devices tell which copy is newer. When both are, everything of both stays, and the app asks about the differences.

A device writes its own copy first, and the common copy after it. If the page closes between the two, nothing counts as removed by mistake.

## The drill check

- Pipes of both versions count until somebody chooses.
- Choosing another version of a whole floor keeps the pipes that only this floor had. The app says how many. A pipe too many is better than one that is missing.
- The panel says when the copy was last compared with the server. After two minutes without an answer it warns that somebody else can have recorded a pipe since then.

## Accounts

- Each person has a name and a password. Every person sees and changes all homes of the server.
- The code of the server makes an account or replaces a forgotten password.
- A login lasts 180 days. A new password ends the logins of the other devices.
- The server stores only hashes of passwords and logins. It slows down guesses.
- A copy on a device is not encrypted. On a shared computer, sign out and delete the homes from the device.

## What the server keeps

- The last 50 versions of each home, and one version of each day for 60 days.
- A home that somebody removed, for 60 days.
- A photo or PDF for as long as a kept version uses it, and at least 60 days.
- At most 250 MB of files for each home, and 5 GB together. When it is full, the home itself still goes on.

## Tests

`npm run check` tests the joining and the server in memory. The same server tests run on a real, **empty** database:

```
PLANTA_TEST_DB=postgres://user:password@localhost:5432/test npx vitest run tests/server.test.ts
```
