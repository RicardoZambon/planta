# Plan: exchange with ControlHome

This is a plan only. Nothing here is built.

ControlHome stores floors in centimetres, with the origin at the top left and `y` down. Planta uses the same system. No conversion of units is needed.

- **From Planta to ControlHome.** Each floor gives a level, a width, a height, and its plan picture with offset and centimetres per pixel. Each room gives its name and its inside outline as a simple polygon. Subtract the smallest `x` and `y` of the floor, so that the origin fits. A room with a wall standing free inside it needs its outline without that wall.
- **From ControlHome to Planta.** A room there is a polygon without walls. Edges of two rooms that run side by side, closer than one wall thickness, become one shared wall. The other edges become outer walls. The thickness is a guess, so the person must confirm it.
- **Devices.** A device placed on the ControlHome map could become a point in Planta, and the search could show both. This needs a stable id on each side.

A small JSON file is enough for the first version. Neither app then depends on the other.
