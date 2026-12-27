# Planta

Planta is a map of your own home. It answers four questions.

1. **I want to drill here. What is behind this wall?**
2. **Where is my drill?**
3. **Does this wardrobe fit in that room?**
4. **What needs care soon, and where is its invoice?**

![Plan of the example home](docs/plan.jpg)

The app speaks Brazilian Portuguese and English.

## Open it

There are three ways.

- **On the web:** https://ricardozambon.github.io/planta/. After the first visit it also opens without a connection. The browser can install it as an app.
- **From a disk:** open `dist/index.html` in a browser. It is one file with everything inside. No installation and no server.
- **On your own server:** the household shares the same home, with a login. See [The shared home](docs/server.md) and [Planta on Umbrel](deploy/umbrel/README.md).

All are the same app, but each address has its own data.

The first screen offers an empty home, an example home, or a file that you exported before. The example home is invented.

## Your data

This part is about the web page and the single file. With your own server, a shared home is also there.

- Everything stays in your browser, on your device.
- There is no account and no telemetry. The page sends nothing. On the web it only loads its own files, and its content policy blocks every other site.
- The data belongs to the browser and to the address of the page. Another browser, another device or a moved file starts empty.
- Cleaning the browser data deletes the home. **Export often**: open the home menu and choose *Export to one file*. The file holds the photos and PDFs too.
- The exported file shows where you live and what you own. Keep it private.

## Computer and phone

Without your own server, the two copies do not update each other. A file carries the home from one to the other.

1. On the first device, open the home menu and choose *Export to one file*, or *Send the file* on a phone.
2. Send the file to yourself.
3. On the other device, open the home menu and choose *Open a file*.

If the home is already there, Planta says which copy is newer and lists the differences. It replaces nothing before you choose. When both copies changed, you can keep both. Planta does not merge files. Only the [shared home](docs/server.md) joins changes.

On an iPhone, the installed app and the browser have separate data. Export from the browser and open the file in the installed app.

## New versions

On the web, a new version waits until you accept it or close every tab. Planta saves your last change first. Your homes stay where they are, and homes from older versions still open.

## Start with your real home

1. Take a tape measure, or a scan of the plan. With a scan, choose *Choose picture* in the plan. Click two points with a known distance and write it.
2. Draw one room with the **Room** tool. Click a corner and write the inside size, for example `350 x 400`.
3. Add the next rooms against it. They share the wall. To correct a measure, click its yellow tag.
4. Add doors and windows.
5. Record what is inside the walls. Begin with the walls that you are likely to drill: bathroom, kitchen, laundry, and the wall of the electrical panel.
6. For each pipe, say how you know it: measured, photo, project or guess. Attach photos of the open wall if you have them.
7. Create the circuits of the electrical panel, so that the drill check can say which breaker to turn off.
8. Add the furniture. Divide it into shelves and drawers, and store your things.

## Drill check

![A wall from the front with the drill check](docs/wall.jpg)

Choose **Drill**, then the wall, on the side where you stand. Tap the point, or write its distance to the corners and the floor.

The answer lists what is recorded within 50 cm: how far, in which direction, how deep, and how the record is known. Distances go from the edge of the drill bit to the edge of the pipe, along the wall, and are rounded down.

Each record has a margin for error. A measured pipe can be 3 cm wrong, one seen in a photo 6 cm, one from the project 15 cm, and a guess 30 cm. These numbers are a choice of this app. They do not come from a norm.

**Planta only knows what somebody recorded. It never says that a point is safe.** Walls can hide pipes and wires that nobody wrote down. Use a detector, and turn off the breaker and the water.

The suggested heights for sockets, switches and valves are only common values. Change them freely. They do not follow a norm.

## Warranty and maintenance

Each appliance, piece of furniture, thing, pipe or room can have a record. It holds the date of purchase, the end of the warranty, papers as photo or PDF, tasks that repeat, and the services that were done.

The **Due** page lists what is late and what comes next. *Done today* writes the service in the history and moves the date.

**Planta cannot remind you while it is closed.** Download the dates as a calendar file (`.ics`) and open it on the phone. The calendar then rings at 9 in the morning. It does not know what you mark in Planta, so download the file again after a change.

## Space

Photos become smaller when you add them. PDF files stay as they are, up to 20 MB each. A home can hold 200 MB of files. The home menu shows the space in use, and Planta warns you at 120 MB. A removed file stays for a week, so that undo works.

## Things

Search shows the path, such as *Garage > Blue cabinet > Drawer 2*. *Show in 3D* flies there and opens the drawer. To move a thing, drag it onto a place, or tap the move sign and then the place. A thing can also be marked as lent.

## Keys

| Key | Action |
| --- | --- |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `Esc` | Leave a tool, clear the selection |
| `Del` | Remove the selection |
| `R` | Turn the selected furniture |
| Arrows | Move the selected furniture or the drill point by 1 cm, with `Shift` by 10 cm |
| Numbers | Write an exact size while drawing |

## Work on the code

You need Node 24. `npm run check` is the one command that must pass before a commit.

```
npm install
npm run dev        # http://localhost:5391
npm run check      # tests, type check and build
```

`src/core` holds the rules, without any interface code, and has the tests. `src/ui` holds the screens and `src/three` the 3D view. `server` holds the optional server. `npm run check` also writes `dist`. Commit it with the change.

To publish, copy all files of `dist` together. `sw.js` and `index.html` carry the same version and must not be mixed. Then the page works without a connection. With `index.html` alone the page still works, but only with a connection.

- [Design](docs/design.md)
- [The shared home](docs/server.md)
- [Planta on Umbrel](deploy/umbrel/README.md)
- [Plan: exchange with ControlHome](docs/controlhome.md)
