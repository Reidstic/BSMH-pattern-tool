# BSMH Pattern Studio

A browser tool for building on-brand pattern crops for the Bon Secours Mercy Health **Associate Brand** (guidelines §3.7 Pattern Elements). Built by Matchstic.

It reproduces the brand team's Illustrator workflow exactly, in code:

1. **Clipping mask:** the canvas shrunk by half the gap on every side
2. **Divide:** every pattern shape is cut by the mask
3. **Offset path:** every piece is pulled in by half the gap
4. **Round corners:** every corner, inside and outside, is rounded by half the gap

The result has equal gaps between shapes, an outer margin equal to the gap, and no stray points.

## Status

`0.x` versions are work in progress. `1.0.0` is the build delivered to the client. See [CHANGELOG.md](CHANGELOG.md).

The tool is organised in tabs: **Pattern**, **Color**, **Photo**, **Text** and **Export**, with Motion to follow. Pattern, Color, Photo, Text and Export work. Motion is still to come.

## Using it

The tabs follow the workflow: **Format → Pattern → Color → Photo → Text → Export** (Alt + 1–6).

- **Format:** what you're making. **Made for** picks Digital (pixels, PNG or SVG) or Print (inches and points, CMYK PDF); **Canvas** sets the size and rounded corners on canvas. The preview shows just the canvas and its size here. The studio opens on this tab.
- **Canvas:** the final size of the area the pattern fills, in **pixels** (Digital) or **inches** (Print), chosen under **Made for**. Each unit has its own presets, and any custom size works, for example a 4 × 5 in window inside a letter flyer. In inch mode gaps are whole points. Switching units converts at 300 ppi and keeps the crop. The studio always previews in RGB. **Rounded corners on canvas** (off by default) round the canvas with radius 1.5 × gap, concentric with the corners of the shapes beside it; the corners are transparent in PNG and SVG and unprinted in the PDF.
- **Pattern:** choose one of the seven foundational patterns (01–07) or three newer ones: 08 Octagon & Square, 09 Orange Peel and 10 Crosses. Keys 1–9 and 0 pick a pattern.
- **Gap:** the space between shapes and the outer margin, in whole pixels. Outside corners round to half the gap; inside corners (crosses, chevrons, shapes wrapping a frame) round to 1.5 × gap so they're concentric with the corner nested into them. Limits scale with the zone's short edge: 6–40px at 1080px (`GAP_MIN_1080` / `GAP_MAX_1080` in `js/geometry.js`). The gap is never more than half the smallest shape's width. The value you set is remembered and used whenever it fits.
- **Pattern size:** 100% is the size each pattern starts at in an HD zone, and it scales with the zone's short edge. Scroll on the preview to resize around the cursor.
- **Rotation:** a dial that snaps to the allowed angles. Those are multiples of 90°, plus the angles that line up with the pattern's own lines. Angles that would look identical because the pattern is symmetric are left out.
- **Alignment:** drag the preview. Pattern lines and corners snap onto the crop edges as you drag (hold Shift to lock the direction instead).
  - **Direction pad:** the four arrows move the pattern so the line or corner nearest that edge lines up with it. The centre button centres the pattern's main shape.
  - **Fit top & bottom** and **Fit left & right** resize slightly so the lines nearest those two edges meet them.
  - **Fit to shapes** fills the zone with one or two shapes you click.
  - **Center on shape** centres the crop on a shape you click.
  - **Align nearest edges** lines up as many edges as it can from the nearest lines, moving and, if that helps, resizing slightly (never stretching).
- The status bar shows which edges (T B L R) line up with the pattern, and warns about tiny edge pieces (outlined in orange on the preview) and oversized gaps.
- The page URL stores the current settings, so a link reopens the same crop.
- Click a photo, a text or logo frame, or a headline's shape on another tab to jump straight to editing it.

## Color

There are four styles from the guidelines (§3.7), plus one new style:
1. White on Gray 300
2. Primary tints (BS Blue, MH Blue or Green) on white
3. Accent monochrome on white
4. Accent harmony on white
5. **Palette mix** (Advanced; new, not yet in the guidelines): three colors from across the brand, all three tints. The palettes are Cool (BS Blue, Aqua, Chartreuse), Warm (Yellow, Orange, Violet), Fresh (Green, Chartreuse, Yellow) and Calm (MH Blue, Aqua, Navy, with no Navy 100). Neighbours always change tint, but a color can sit next to itself in another tint.

**Randomize** follows the tint and color rules in `js/color.js`. Click shapes to pick colors by hand; hand-picked colors survive Randomize. Rule breaks are outlined on the preview. Orange dashes mark a warning: 100 tints touching, a color next to itself in Harmony, or a repeated 100 in Harmony. Yellow dots mark a caution: lighter (200 or 300) tints touching.

- **Stretch to 4th edge:** when exactly three edges line up, stretches the pattern along the open axis (up to 10%, anchored at the opposite edge) so the nearest line meets the 4th edge. Moving, resizing or rotating removes the stretch.

## Photo

- Press **Add photo to shapes**, click a shape (click more touching shapes to spread one photo across them), then **Choose image…**. You can also drop an image file straight onto a shape.
- Or press **Draw photo frame** and drag a rectangle, like a text frame: it snaps to pattern lines, cuts the pattern, gets the same rounded corners, and holds one photo. Drag its handles to resize it, drag the round grip above it to move it, or use **Redraw frame**. Frames (text, logo and photo) can touch but not overlap. One photo can only cover shapes that touch each other.
- The photo always fills its shapes completely. Drag to move it, scroll or use the slider to zoom (100–400%). It can never be moved far enough to leave a gap.
- **Focus points (up to 3):** click the most important parts of the photo, like faces. The photo is moved so every point sits as comfortably as possible inside the shapes (Re-frame does it again after manual moves), and the tool warns when a point falls in a gap, outside the shapes, or close to a shape's edge.
- The selected photo shows its effective resolution: in ppi. In Print it reads in dpi at print size (aim for 300, at least 150). In Digital it's on the usual 72 ppi screen basis: a photo at its real size is 72 ppi, and a 2× PNG needs 144.
- **Resolution warnings:** Digital warns below 72 ppi (the photo enlarged past its real size); Print warns below 150 dpi at print size (aim for 300).
- Shapes holding a photo are left out of the color rules and Randomize. They keep a color underneath, which comes back if the photo is deleted.
- No photo treatments (black and white, duotone, tints): photos are used as they are.
- Photos are saved in this browser (IndexedDB), not in the page link. Switching to another pattern leaves them in the list, unplaced.
- Small cut pieces are outlined in orange while you place frames, as on the Text tab. Each photo in **Photos in this design** has its own delete button. Keys: P adds a photo to shapes, B draws a photo frame.
- Export: PNG and SVG embed the photos cropped to their shapes; the print PDF embeds them in RGB with an sRGB profile, at up to 300 ppi, for the printer to convert to CMYK.

## Text

Text follows the guidelines' type hierarchy (§3.3) and text accessibility page (§3.4). Sizes are in points in both modes (1 pt = 1 px in Digital). All text is drawn as outlines from the BSMH Sans font data, so exports look identical everywhere and no fonts are needed to open them.

**Headline in a shape**
- Press **Add text to a shape** (H), then click a shape and type. Shapes that already hold text can be clicked anytime. BSMH Sans Headline ExtraBold only, left or center aligned, with the block centred in the shape.
- The size you set is a maximum: the headline wraps and scales down to fit with padding, never below 14 pt (Print) or 24 px (Digital). Shapes too small for that can't be chosen.
- Accessibility: white shapes take BS Blue or MH Blue; 100-tint shapes take white. Shapes in 200 or 300 tints can't hold text; the panel offers to switch the shape to an allowed 100 tint (as a hand pick, so Randomize leaves it).
- Shapes holding a photo can't hold text.

**Brand headlines:** the ten headlines from the guidelines are in a picker above the headline fields (in shapes and in the text frame); you can still type anything.

**Text frame (one per design)**
- Draw it on the canvas; edges snap to pattern lines, vertices, the margin and the other frame (Alt places freely). Move it or resize it by its handles.
- It's added before the divide step, so it cuts the pattern and gets the same gap and rounded corners as every shape. Where a shape wraps around a frame corner, that inside corner is rounded concentric with the frame's corner (radius = half the gap + the gap).
- Tiny edge pieces are outlined in orange on the Text tab too, so you can see them while placing a frame.
- Fill: white (default) or a 100 tint allowed by the color style. White frames can have a Gray 200 outline, stroked inside the edge.
- Label, headline, lead and body, each optional. One text size sets the headline; the others keep fixed ratios (label 0.22, lead 0.4, body 0.2) and fixed spacing, and padding scales with the text. Text shrinks to fit the frame.
- Alignment: top left, middle left, or centred.
- Colors on white: label Black/Green/Cyan, headline BS/MH Blue, lead Black/Cyan, body Black/Gray 100. On a 100-tint fill everything is white.
- Leading and tracking are fixed at the middle of the guideline ranges: label 100%/+40, headline 90%/−5, lead 105%/−5, body 140%/+5.
- Optional logo (BSMH, Bon Secours or Mercy Health; horizontal, stacked or symbol; width in pt). Top left: the logo sits at the bottom left of the frame. Middle left / centred: it sits under the text with extra room, left aligned or centred. Full-color logo on white, white logo on a color fill.

**Logo frame (optional, one per design):** a second frame with just a logo, always centred. Same fill and outline options. Frames can touch but not overlap.

**Logo and headline color:** MH Blue goes only with the Mercy Health logo; BS Blue with BSMH and Bon Secours. Picking a logo sets the text frame's headline blue to match, and a warning (with "Match all") flags any headline using the other blue, or logos from two different brands.

Logo artwork comes from the brand Figma file ("Brandmark" frame) and lives in js/logos.js.

Text and both frames are saved in the page link.

## Export

Pixel zones export:
- **PNG:** 1× or 2×.
- **SVG:** vector, RGB.
- **Transparent background** (PNG and SVG): leaves out the background color. The Export tab previews it as a checkerboard.

Inch zones export:
- **PDF for print:** vector, brand CMYK values, at the zone's exact size. Marked as a CMYK document (CMYK blending space and a US Web Coated SWOP output intent) so Illustrator and Acrobat open it in CMYK. No bleed: shapes always sit inside the edge by half the gap.

## Undo and shortcuts

Undo and redo (header buttons, ⌘Z / ⇧⌘Z, or Ctrl+Z / Ctrl+Y) cover every change. The **i** button in the header opens **About, shortcuts & settings** (the **?** key opens it on Shortcuts).

**Advanced features** (Settings tab, saved in this browser) shows options still waiting for brand approval; today that's the Palette mix color style. Designs that already use one keep showing it with the setting off. To hide another feature later, add it to `ADVANCED` in `js/app.js` and check `advShown(id)` where it's shown. Shift + drag locks the move to 0°, 45° or 90°.

## Running locally

It is a static site with no build step. Serve the folder with any static server, for example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block ES modules on `file://`.

## Deploying

GitHub Pages serves the `main` branch root (Settings → Pages → Deploy from a branch → `main` / root). Every push to `main` updates the live tool.

## Versioning

[Semantic versioning](https://semver.org), with each big step as a milestone:

- **0.1.x** Pattern
- **0.2.x** Color
- **0.3.x** Photo
- **0.4.x** Text (type sizes in points in both units), plus photo frames, rounded canvas, transparent export and the About & settings dialog
- **0.5.x** Format tab (and the changes after it)
- **0.6.x** Export (planned)
- **0.7.x** Motion (planned)
- **0.8.x+** polish and client feedback
- **1.0.0** the delivered build

Every change within a milestone is a patch bump (0.1.8 → 0.1.9). Moving to a new milestone (0.5 → 0.6) is agreed with the designer first. Each change gets:

- a version bump in `js/version.js` (shown in the tool's header)
- an entry in `CHANGELOG.md`
- optionally, a GitHub release with a matching tag, created on GitHub from `main` (for example, at the end of each milestone)

## How the patterns are built

`reference/` holds the brand team's original pattern SVGs (01–07). `tools/build_patterns.py` reads them, finds each pattern's repeating unit, and writes cleaned, exact geometry to `tools/patterns.json`. `tools/make_js.py` then turns that into `js/patterns.js`. Patterns repeat in every direction:

- **02, 05, 06, 07** are true lattices and repeat in both directions.
- **01 and 03** are horizontal bands. They repeat sideways and stack vertically band on band.
- **04 (woven)** keeps its centre row and repeats the woven chevron rows outward above and below.

The engine cuts shapes at the canvas edge and around frames, joins the pieces back together and insets them by half the gap (an exact mitered offset built from convex pieces), then rounds the corners. Coordinates are snapped to a 1/4096 px grid first so traced points that differ only by noise line up. `node tools/fuzz-frames.mjs [seed] [count]` checks thousands of random layouts for lost shapes.

Patterns 08–10 are generated in `js/patterns-extra.js`, so there are no reference SVGs for them. Orange Peel (09) is made of circular arcs. It gives the engine an exact inset outline (`insetPolys`), so the gaps stay even along the curves.

```
python3 tools/build_patterns.py && python3 tools/symmetry.py && python3 tools/make_js.py
```

## Files

```
index.html          app shell
css/app.css         styles (BSMH Sans via @font-face)
js/app.js           UI and interaction
js/geometry.js      clip → divide → offset → round engine, snapping helpers
js/patterns.js      generated pattern geometry
js/color.js         brand palette (hex + CMYK), color rules, randomizer
js/export.js        SVG / PNG / CMYK PDF export
js/photos.js        photo storage, placement, checks and export crops
js/srgb.js          sRGB ICC profile (public domain) for photos in the PDF
js/text.js          type styles, measuring, wrapping, fitting and outlines
js/logos.js         BSMH / BS / MH logo paths (horizontal, stacked, symbol)
js/fontdata.js      generated BSMH Sans outlines, advances and kerning (tools/build_fonts.py)
js/version.js       current version
fonts/              BSMH Sans webfonts (client-licensed)
reference/          original pattern SVGs from the brand team
tools/              pattern extraction scripts
```

## Scripting

`window.PatternStudio` exposes `get()`, `set({...})`, `svg()`, `info()`, `alignEdges()`, `alignEdge('T'|'B'|'L'|'R')`, `fitHeight()`, `fitWidth()`, `undo()`, `redo()`, `stretchToEdges()`, `rotations()`, `pickShapes(ids)`, `fitShapes('x'|'y')` and `shapesInFrame()` for testing and automation.
