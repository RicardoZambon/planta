# Plan: Planta on a home server

This is a plan only. Nothing here is built.

## Goal

One home, used from every phone and computer in the house. The data stays on a machine in the house.

## What changes

The app talks to saved data through one interface, `HomeStorage`. Today `BrowserStorage` stands behind it. A `ServerStorage` would take its place. The screens and the rules stay the same.

| Interface | Server call |
| --- | --- |
| `list` | `GET /homes` |
| `load` | `GET /homes/{id}`, returns the home and its revision |
| `save` | `PUT /homes/{id}` with the revision that the app loaded |
| `remove` | `DELETE /homes/{id}` |
| `putPhoto`, `getPhoto` | `PUT` and `GET /homes/{id}/photos/{photo}` |
| `listPhotos`, `removePhotos` | `GET` and `DELETE /homes/{id}/photos` |
| `replace` | `POST /homes/{id}/import`, in one transaction |

## Server

- One small service that also serves `index.html`.
- SQLite for homes: id, name, revision, format version, saved time and the model as JSON.
- Photos as files in a folder, named by id.
- The server keeps the last 30 versions of each home, so that a mistake can be undone.
- The server checks imported data with the same rules as the app (`readHome`).

## Two people at the same time

`save` already sends a revision and already fails when somebody else saved first. Version 1 keeps that: the second person loads the new version. Version 2 could send single changes instead of the whole home.

## Without a connection

The phone keeps the last loaded copy in the browser storage, only for reading. Search works in the garage without a signal. Changes wait for the connection.

## Security

- Only on the home network, or through a VPN. Never open to the internet.
- HTTPS and a login. The data shows what the home holds and where.
- The content policy of the page must allow its own server, and nothing else.

## Moving there

Export the home to a file from the browser and import it on the server. The format is the same.

## Exchange with ControlHome

ControlHome stores floors in centimetres, with the origin at the top left and `y` down. Planta uses the same system. No conversion of units is needed.

- **From Planta to ControlHome.** Each floor gives a level, a width, a height, and its plan picture with offset and centimetres per pixel. Each room gives its name and its inside outline as a simple polygon. Subtract the smallest `x` and `y` of the floor, so that the origin fits. A room with a wall standing free inside it needs its outline without that wall.
- **From ControlHome to Planta.** A room there is a polygon without walls. Edges of two rooms that run side by side, closer than one wall thickness, become one shared wall. The other edges become outer walls. The thickness is a guess, so the person must confirm it.
- **Devices.** A device placed on the ControlHome map could become a point in Planta, and the search could show both. This needs a stable id on each side.

A small JSON file is enough for the first version. Neither app then depends on the other.

## Order

1. `ServerStorage` and the service, with tests that run the same cases against memory, browser and server.
2. Login and backups.
3. Reading without a connection.
4. Export of rooms to ControlHome.
