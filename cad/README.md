# CAD reader

Takes one DXF or STEP file and returns the part type, the measurements a price is built from, and 2D and 3D previews. The request and response are defined in [`contracts/cad-reader`](../contracts/cad-reader/README.md).

## Run it

Needs [uv](https://docs.astral.sh/uv/).

```sh
cd cad
CAD_READER_SECRET=dev uv run uvicorn cad_reader.app:app --port 8000
uv run pytest
uv run ruff check .
```

`Dockerfile` builds the same service for any container host. It needs no database or storage credentials.

It needs `libGL` and `libexpat` on the machine, because OpenCascade links to them. Plain serverless Python runtimes often leave those out, so a container is the safe choice.

| Variable             | Meaning                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `CAD_READER_SECRET`  | Required. Every request except `/health` is refused without it.                                         |
| `CAD_READER_WORKERS` | Files measured at once. Defaults to 2. Each can use up to 4 GB of memory, so set it to fit the machine. |

## How it decides

A part is only measured when independent checks agree. Otherwise it comes back as `unsupported`, which the store turns into a custom quote.

| Kind              | What it looks for                                          | Checks                                                                                                                                       |
| ----------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Flat or bent STEP | Two skins a constant distance apart, joined by square cuts | Volume equals area times thickness; cuts go right through; both skins have the same number of outlines; the part unfolds without overlapping |
| Tube STEP         | Matching outside and inside walls, round or rectangular    | Exactly two cuts go all the way around; every other cut goes through the wall; volume matches the walls                                      |
| DXF               | One closed outline with closed holes                       | No gaps, crossings, second part or border                                                                                                    |

| File                             | What it does                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.py`                         | HTTP, downloads, uploads and time limits                                                                                                                       |
| `worker.py`                      | Measures one file in a separate process, so a file that crashes or hangs can't take the server down. The measurements are saved before the 3D preview is built |
| `step.py`, `sheet.py`, `tube.py` | STEP files                                                                                                                                                     |
| `dxf.py`                         | DXF files                                                                                                                                                      |
| `solid.py`                       | Reads faces and edges from OpenCascade                                                                                                                         |
| `plane.py`, `mesh.py`            | Hole shapes, SVG and GLB                                                                                                                                       |

## Defaults to know about

- **Flat size of bent parts** puts the neutral line in the middle of the sheet (K-factor 0.5). It is for pricing and sheet limits. MachineTop's own bend deduction applies to the production flat pattern.
- **Bends on the same line** count as one bend, even when a cutout splits them. Its length and distances only cover the places that really bend.
- **Bend lines in a DXF** must be on a layer with `bend` or `fold` in its name. Fusion, Inventor and SolidWorks exports usually do this.
- **A rectangle around one shape** in a DXF is read as a plate with a cutout, with a warning, unless the shape is just a small hole or slot. If the drawing also has notes or dimensions, it is treated as a border and goes to a custom quote.
- **Left out of a DXF:** hidden layers, filled areas, and layers for centre lines, dimensions and annotations. If any of it lies on the metal, it may be a cutout or a bend, so the file goes to a custom quote with a note on where to look. Beside the part, it only gives a warning. 3D objects always go to a custom quote, even on a hidden layer.
- **Gaps in a DXF outline** up to 0.005 in are closed. Larger ones go to a custom quote.
- **Engraving layers** (`etch`, `engrave`, `scribe`, `mark`) go to a custom quote, so marks are never cut by mistake.
- **Square bar** up to 2 in thick is read as flat plate of that thickness. The store checks whether that thickness is in stock.
- **Rings:** a ring no longer than its wall is thick, or up to 1 in long and shorter than half its diameter, is flat plate. Anything longer is tube.
- **Tube cut length** follows the outside surface and includes both end cuts.

## Goes to a custom quote for now

Sharp inside bends with no radius, countersinks, chamfers, pockets, threads, dimples and louvers, angle iron and open channels with sharp corners, tapered or oval tube, round bar, assemblies, files with several parts, and STEP files with more than 1,000 faces, such as a sheet with a thousand holes.
