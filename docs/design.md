# Planta: design

Planta is a map of a real home. It answers four questions.

1. "I want to drill here. What is behind this wall?"
2. "Where is my drill?"
3. "Does this wardrobe fit in that room?"
4. "What needs care soon, and where is its invoice?"

A feature that helps none of the four does not belong here.

## Data model

There is one model, `Home`. Every view reads it and changes it. Nothing is stored twice.

- **Units.** Everything is in centimetres. In the plan, `x` grows to the right and `y` grows down. Height `z` starts at the floor.
- **Floor** holds walls, openings, room names, furniture, routes, points and one plan image.
- **Wall** is a centre line with a thickness and a height. Walls join when their ends meet, or when an end touches another wall.
- **Room** is only a name with an anchor point. The outline and the area are computed from the walls.
- **Position in a wall** is `s` (distance along the wall), `z`, the side, and the depth from that side. It moves with the wall. The depth can be unknown.
- **Route** is a list of positions, in walls or free in the floor or the ceiling. It has a kind, a diameter and maybe a circuit.
- **Point** is a box, socket, switch, valve, drain or panel.
- **Source** says how a hidden element is known: measured, photo, project or guess.
- **Place** is a shelf, drawer or box. Its parent is a piece of furniture or another place.
- **Thing** is in a room, a piece of furniture or a place. It has quantity, tags, photos and loans.
- **Care** is the record of one element: purchase, warranty, papers, tasks and services. When the element goes away, the record stays.
- **Photos and PDFs** are stored apart from the model, by id.

## Screens

- **Plan**: draw walls, rooms, doors, furniture and routes.
- **3D**: the same model, from above or on foot. Walls can fade.
- **Wall**: one side of one wall, seen from the front. The drill check lives here.
- **Things**: search, browse, store, move and lend. This is the first screen on a phone.
- **Due**: late and coming tasks, warranties, and the care records.

A panel shows the selected element. It is at the side on a desktop and at the bottom on a phone.

## Decisions

- **The drill check is careful.** It ignores the depth when it chooses the warning level, because a depth is often wrong. It uses a margin for each source. It rounds distances down. It never says "safe".
- **The wall view and the drill check use the same function** to find what is in a wall. What the check knows is also visible.
- **A box without a recorded pipe or conduit gives a warning** above and below it.
- **Inside measures come first.** People measure from wall face to wall face. The room tool and the length fields use that measure.
- **Undo keeps snapshots.** The model is small, because photos are outside it.
- **Storage is behind one interface.** The app uses IndexedDB.
- **No network without your own server.** The page speaks only to the address that it came from, and only when a Planta server delivered it. A content policy blocks the rest.
- **The device joins copies, not the server.** The rules are then the same with and without a connection, and they have tests without a database. See [server.md](server.md).
- **Records in a wall stay where somebody measured them.** When a wall moves or gets longer, each pipe and box keeps its distance to the nearest corner. The app says how many records moved. The joint of two walls in one line is not a corner.
- **Dates are plain days.** They have no time zone. The next date of a task counts from the last service, not from the plan.
- **No false promise of reminders.** A closed page cannot notify. The app says so and gives a calendar file.
- **Marks tell which copy is newer.** Each device puts its own mark on a home with each change. A copy is newer only when it has all marks of the other one. Clocks of two devices are never compared.
- **Import never replaces in silence.** The person sees the differences. The replacement stops when the saved home changed after the comparison.
- **A new version waits.** The offline worker loads it, checks that page and worker belong together, and waits for the person. It touches only the files of the app, never the homes.
- **The drill check has property tests.** They invent homes and holes, move each pipe by the error of its record, and demand a warning whenever the hole meets it.

## Look

The drawing is the hero. The memorable element is the tape measure: every dimension is a yellow tape with black marks. The rest is quiet: tracing paper, dark green ink, one petrol green for actions. Each layer has its own line pattern and its own sign, so colour is never the only clue.

## Plan

1. Plan in 2D and saving.
2. 3D.
3. Furniture, places and search.
4. Routes, wall view and drill check.
5. Photos and plan image.
6. Polish, review and README.
7. Care records, attachments, moving between devices, and use without a connection.
8. Optional server with a shared home.
