# BSMH Pattern Studio

A browser tool for building on-brand pattern crops for the Bon Secours Mercy Health **Associate Brand** (guidelines §3.7 Pattern Elements). Built by Matchstic.

It reproduces the brand team's Illustrator workflow exactly, in code:

1. **Clipping mask:** the pattern zone shrunk by half the gap on every side
2. **Divide:** every pattern shape is cut by the mask
3. **Offset path:** every piece is pulled in by half the gap
4. **Round corners:** every corner, inside and outside, is rounded by half the gap

The result has equal gaps between shapes, an outer margin equal to the gap, and no stray points.

## Status

`0.x` versions are work in progress. `1.0.0` is the build delivered to the client. See [CHANGELOG.md](CHANGELOG.md).

Current scope (0.1.0): render the seven foundational patterns correctly. That covers zone size, gap, pattern size, rotation, positioning with edge snapping, and preview styles. Colour, photography, text, animation and export come next.

## Using it

- **Pattern:** choose one of the seven foundational patterns.
- **Pattern zone:** the final size of the area the pattern fills, in pixels. For print, use pixel dimensions at the output resolution (for example 2550 × 3300 for letter at 300 dpi).
- **Gap:** the space between shapes and the outer margin. Corner rounding is always half the gap.
- **Pattern size:** 100% is a comfortable, chunky default for each pattern. Scroll on the preview to resize around the cursor.
- **Rotation:** 0°, 90°, 180° and 270° for every pattern, plus the angles that line up with each pattern's own lines.
- **Position:** drag the preview. With **Snap** on, pattern lines and corners click onto the crop edges. **Align edges** nudges to the nearest lines. **Fit top & bottom** and **Fit left & right** adjust the size slightly so lines meet both opposite edges.
- The status bar shows which edges (T B L R) currently line up with the pattern.
- The page URL stores the current settings, so a link reopens the same crop.

## Running locally

It is a static site with no build step. Serve the folder with any static server, for example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block ES modules on `file://`.

## Deploying

GitHub Pages serves the `main` branch root (Settings → Pages → Deploy from a branch → `main` / root). Every push to `main` updates the live tool.

## Versioning

[Semantic versioning](https://semver.org). Each change gets:

- a version bump in `js/version.js` (shown in the tool's header)
- an entry in `CHANGELOG.md`
- a git tag (`v0.1.0`, …) and a GitHub release

Minor (`0.2.0`) for new features, patch (`0.2.1`) for fixes.

## How the patterns are built

`reference/` holds the brand team's original pattern SVGs (01–07). `tools/build_patterns.py` reads them, finds each pattern's repeating unit, and writes cleaned, exact geometry to `tools/patterns.json`. `tools/make_js.py` then turns that into `js/patterns.js`. Patterns repeat in every direction:

- **02, 05, 06, 07** are true lattices and repeat in both directions.
- **01 and 03** are horizontal bands. They repeat sideways and stack vertically band on band.
- **04 (woven)** keeps its centre row and repeats the woven chevron rows outward above and below.

```
python3 tools/build_patterns.py && python3 tools/make_js.py
```

## Files

```
index.html          app shell
css/app.css         styles (BSMH Sans via @font-face)
js/app.js           UI and interaction
js/geometry.js      clip → divide → offset → round engine, snapping helpers
js/patterns.js      generated pattern geometry
js/version.js       current version
fonts/              BSMH Sans webfonts (client-licensed)
reference/          original pattern SVGs from the brand team
tools/              pattern extraction scripts
```

## Scripting

`window.PatternStudio` exposes `get()`, `set({...})`, `svg()`, `alignEdges()`, `fitHeight()` and `fitWidth()` for testing and automation.
