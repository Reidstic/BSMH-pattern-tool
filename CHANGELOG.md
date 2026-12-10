# Changelog

All notable changes to BSMH Pattern Studio. Versions follow [semver](https://semver.org); `1.0.0` will be the delivered build.

**Version plan.** Each tab is a milestone (the minor number). Every change while building a milestone is a patch release.

| Version | Milestone |
|---|---|
| 0.1.x | Pattern tab: geometry, crop, gap, size, rotation, alignment |
| 0.2.x | Color tab |
| 0.3.x | Photo tab |
| 0.4.x | Text tab |
| 0.5.x | Export tab |
| 0.6.x | Motion tab |
| 0.7.x+ | Polish, client feedback, hand-off prep |
| 1.0.0 | Delivered build |

Versions up to 0.1.8 were first published as 0.2.0–0.5.0 and renumbered to fit this plan before any releases were tagged.

## [0.5.3] – 2026-12-10

### Added
- **Click to edit from any tab.** Clicking a photo, a text or logo frame, or a
  shape with a headline jumps to the tab that edits it, with that item
  selected: from Pattern and Export (a click; dragging still moves the
  pattern), Photo ↔ Text, and from Color for photos and frames (headline
  shapes stay colorable there).
- **Transparent background preview:** on the Export tab, with Transparent
  background on, the canvas background shows as a checkerboard.

### Changed
- Export hint points to the Format tab for print PDFs.

## [0.5.2] – 2026-12-10

### Changed
- **Rounded corners on canvas** is now off by default. Links store it only when
  it's on (`rc=1`).

## [0.5.1] – 2026-12-10

### Changed
- **Format tab shows only the canvas:** its shape (rounded corners if on), its
  size and ratio, and Digital or Print. The pattern comes back on the other tabs.
- The checkbox now reads **Rounded corners on canvas**.
- Pattern 03 no longer offers 40° and 140° rotations (0°, 50°, 90°, 130° remain).
  Links saved at a removed angle open at the nearest allowed one. Other patterns
  can exclude angles the same way (`excludeRotations` in `js/app.js`).

### Fixed
- **Cursors:** the grab hand now shows only on the Pattern tab, where dragging
  moves the pattern. Elsewhere: a pointer over shapes you can click (Color, Add
  photo, Add text), move over photos, crosshairs while drawing frames or setting
  focus points, and the normal arrow otherwise.

## [0.5.0] – 2026-12-10

Starts the 0.5 milestone with the Format tab. (Released as 0.4.13; renumbered. The 0.5.1–0.5.3 commits are labelled 0.4.14–0.4.16 in the git history.)

### Added
- **Format tab**, first in the row: **Made for** (Digital or Print, moved from
  the header, now with a short description of each) and **Canvas**. The studio
  opens on it. Alt + 1–6 switch tabs in the new order.

### Fixed
- **Inside corners flickered back to the small radius** while resizing or
  adding frames. The inset left extra points a fraction of a pixel off straight
  edges; rounding treated them as corners and squeezed the radius of the inside
  corner next to them. Those points are now removed, and corners are found on
  the same cleaned outline that's rounded. `tools/check-corners.mjs` checks
  this across random layouts.

## [0.4.12] – 2026-12-09

### Added
- **Rounded canvas corners** (Canvas section, on by default): radius 1.5 × gap,
  concentric with the shape corners beside them. Transparent in PNG and SVG,
  unprinted in the PDF. Saved in the link.
- **Transparent background** export option for PNG and SVG.
- **About, shortcuts & settings** dialog (the header's i button, replacing the
  keyboard button): a short intro, the shortcuts, credits and version, and
  **Advanced features**, which hides Palette mix until it's turned on. Designs
  that use an advanced feature keep showing it.
- Photo tab: tiny-shape warnings (outlines and status bar) like the Text tab;
  a move grip on selected photo frames; a delete button on each photo in the
  list; keys P (add photo to shapes) and B (draw photo frame).

### Changed
- Canvas now comes before Pattern on the Pattern tab.
- Every inside corner is rounded concentric with the corner nested into it
  (radius h + g): crosses (10), the chevrons in 04, and shapes wrapping a frame.

### Fixed
- **Shapes or parts of shapes could disappear.** The convex split used by the
  gap inset accepted triangles with a vertex on their new edge (common in
  grid patterns like the crosses), so a piece could cover the outside and the
  inset came out wrong; when no split was found, part of the shape was dropped.
  The inset is now an exact mitered offset; coordinates are snapped to a fine
  grid before cutting and touching frame edges are unified, so hairline
  mismatches no longer leave pieces that can't rejoin. The 0.4.11 sliver filter
  is gone (it could split a shape where two frames touch). 6,500 random layouts
  (sizes, rotations, stretch, snapped and free frames) lose nothing.
- An outside corner diagonal to a frame corner was rounded like an inside corner.

## [0.4.11] – 2026-12-07

### Fixed
- **Shapes could disappear next to a frame.** Two causes, both in the engine:
  a frame edge a rounding error off a pattern line left a zero-width sliver
  that merged back in as a spike, and a frame cutting through a cross (10)
  could leave two arms touching at one corner. Either made the gap inset drop
  the whole shape. Slivers are now skipped and touching outlines are split.
  Verified with 1,200 random frame layouts across all 10 patterns
  (`tools/fuzz-frames.mjs`); designs without frames are unchanged.

## [0.4.10] – 2026-12-07

### Added
- **Photo frames.** On the Photo tab, **Draw photo frame** lets you drag a
  rectangle that cuts the pattern like a text frame (snapping, rounded corners,
  concentric wrap corners), then choose an image for it. A framed photo zooms,
  pans, takes focus points and exports like any other photo. Resize it with its
  handles or use **Redraw frame**. Frames stay put when you switch patterns.
  Text, logo and photo frames can't overlap.

### Changed
- "Add photo" is now **Add photo to shapes**, stacked with Draw photo frame.
- Headline hint no longer suggests lighter shapes can't be clicked.
- Banner Cancel buttons are back to plain white; red stays on the panel.

## [0.4.9] – 2026-12-07

### Changed
- Cancel buttons (on the panel and in the canvas banners) use the brand Red
  tints: Red 300 fill, Red 200 border, dark red text; Red 100 border on hover.

## [0.4.8] – 2026-12-07

### Changed
- **Canvas-step buttons all work the same way:** Add photo, Set focus point,
  Add text to a shape, Draw text frame and Draw logo frame are light at rest.
  While the step runs, the button reads **Cancel** (light blue) and the
  instructions show as plain text under the buttons.
- Adding a photo has its own **Choose image…** button, which turns on once a
  shape is picked.

### Fixed
- The canvas banner for Add text to a shape described the logo frame.

## [0.4.7] – 2026-12-07

### Changed
- "Pattern zone" is now called **Canvas** throughout the interface.

### Fixed
- Shapes highlight on hover again after pressing Add text to a shape.

## [0.4.6] – 2026-12-07

### Changed
- **Photo tab works like the Text tab:** press Add photo, click a shape (click
  more touching shapes to spread one photo across them), then choose an image.
  Shift is no longer needed. Empty shapes only react after pressing Add photo.
  The instructions moved into the section's "?".
- Gap range (e.g. "6–40 px at this zone size") is always shown under the slider.
- Alignment "?" covers every control: arrows, Center, both Fit buttons, Fit to
  shapes, Center on shape, Align nearest edges and Stretch to 4th edge.
- More space between the header logo and "Pattern Studio".

## [0.4.5] – 2026-12-07

### Changed
- **Section descriptions moved into "?" pop-ups** beside each heading (Pattern
  zone, Gap, Pattern size, Rotation, Alignment, Color style, Add a photo, Zoom,
  Focus points, Add text). Click to open; click outside or press Esc to close.
  Live status text (gap limits being hit, selections, fit warnings, export
  details) stays on the panel.

## [0.4.4] – 2026-12-07

### Changed
- **Tint warnings have two levels.** When 100 tints touch, it's still an orange
  warning. When lighter tints (200/300) touch, it's now a yellow caution: a
  thinner dotted outline and a softer status pill. The rules that trigger them
  haven't changed.
- **Text tab starts with three buttons:** Add text to a shape (H), Draw text
  frame (B), Draw logo frame (L). You only add text to an empty shape after
  pressing the first button; shapes that already hold text can be clicked
  anytime.
- More space under the header logo.

## [0.4.3] – 2026-12-07

### Added
- **Three new patterns:** 08 Octagon & Square, 09 Orange Peel and 10 Crosses.
  The pattern grid now has 5 columns, and keys 1–9 and 0 pick patterns.
- **Palette mix**, a fifth color style: Cool, Warm, Fresh and Calm palettes,
  each with three brand colors in all three tints. Switching palettes keeps
  every shape's tint. The palette is saved in links and undo history.

### Changed
- The header uses the horizontal BSMH logo.
- Randomize also tries filling the most constrained shape first, which cuts
  tint conflicts in every style (e.g. pattern 02 primary: ~19 → ~3).
- Curved patterns get exact gap insets, merge cleanly around text frames, and
  only snap to real corners (not points along a curve).

## [0.4.2] – 2026-12-07

### Added
- **Stretch to 4th edge** is back, with a new method. It's available when
  exactly three edges line up (e.g. after Align nearest edges): it stretches
  along the open axis, anchored at the opposite edge, so the nearest line
  (inside or outside) meets the 4th edge. Limit 10%; the button shows the
  amount. Moving, resizing or rotating removes it.
- BSMH logo in the panel header.

### Changed
- Shorter hints in the Alignment section and on the Text tab; the rotation
  hint is the same for every pattern.
- Logo choices are grouped as Brand and Type.

### Fixed
- The tab bar no longer scrolls vertically; it scrolls sideways (without a
  visible scrollbar) if tabs overflow.

## [0.4.1] – 2026-12-04

### Added
- Brand headlines picker (the ten headlines from the guidelines) for
  headlines in shapes and in the text frame.
- Logos: BSMH, Bon Secours and Mercy Health in horizontal, stacked and symbol
  versions (vector, from the brand Figma file), with adjustable width.
  Full-color on white, white on color fills.
- Logo in the text frame: bottom left for top-left alignment; under the text
  with extra room for middle left (left aligned) and centred (centred).
- Logo frame: an optional second frame holding just a logo, always centred.
  Frames snap to each other and can't overlap.
- Logo / headline color check: MH Blue only with Mercy Health, BS Blue with
  BSMH and Bon Secours. Picking a logo matches the text frame's headline;
  mismatches and mixed brands are flagged, with a "Match all" fix.
- Concentric corners: where a shape wraps around a frame corner, its inside
  corner is rounded concentric with the frame's corner.
- Tiny-shape warnings on the Text tab, to watch while placing frames.

### Changed
- The text box is now called the text frame. Its outline is stroked inside
  the edge.

## [0.4.0] – 2026-12-04

### Added
- **Text tab.**
- Headlines in shapes: click a shape and type. Wraps and scales down to fit
  (minimum 14 pt Print / 24 px Digital), centred in the shape, left or center
  aligned. Colors follow the accessibility page (BS/MH Blue on white shapes,
  white on 100 tints). 200/300-tint shapes can't hold text; the panel offers
  to switch them to an allowed 100 tint. Shapes too small for text can't be
  chosen.
- Text box (one per design): drawn on the canvas with snapping to pattern
  lines, moved and resized with handles. It cuts the pattern before the
  divide step, so it gets the gap and rounded corners. White fill by default,
  or a 100 tint allowed by the color style; optional Gray 200 outline.
- Text box content: label, headline, lead and body (each optional), one size
  control with fixed ratios and spacing, shrink to fit, and top-left /
  middle-left / centred alignment. Per-style colors from the guidelines.
- All text is drawn as outlines from BSMH Sans font data (generated by
  tools/build_fonts.py), identical in the editor, SVG, PNG and PDF, with
  kerning. Text and the box are saved in the page link and in undo history.
- Export tab warns about text that won't be exported.

### Fixed
- Switching Digital/Print converts the text box and text sizes too.

## [0.3.3] – 2026-12-04

### Changed
- Print mode shows photo resolution and its warning in dpi (Digital keeps ppi).

## [0.3.2] – 2026-12-04

### Changed
- Effective resolution always shows in ppi. Digital uses the usual 72 ppi
  screen basis: a photo at its real size is 72 ppi, scaled to half size it's
  144 ppi (what a 2× PNG needs).

## [0.3.1] – 2026-12-04

### Added
- Up to 3 focus points per photo. Adding one re-frames the photo so the
  worst-placed point gets the most room; Re-frame repeats it after a manual
  move. Points are numbered when there's more than one, and each is checked.
- The selected photo shows its effective resolution (ppi at print size, or
  image pixels per pixel with what that means for 1× and 2× PNGs).

### Changed
- Pixels / inches is now a global **Digital / Print** switch in the header.
- "Add photo" is grayed out, and says "Select shapes to add a photo", until
  shapes are selected.

## [0.3.0] – 2026-12-04

### Added
- **Photo tab.** Select one shape, or several touching shapes, and add a photo
  (button or drop a file onto a shape). The photo fills its shapes completely,
  clipped to the finished rounded shapes.
- Drag to move a photo and scroll or use the slider to zoom (100–400%); it can
  never leave a gap in its shapes. Photos follow the pattern when it moves.
- Focus point: click the important part of the photo. The photo is framed
  around it, with warnings when it falls in a gap, outside the shapes, or near
  a shape edge.
- Resolution warnings (enlarged past 100% in pixel zones; under 150 ppi in
  inch zones), shown in the panel, status bar, photo list and Export tab, with
  an "Outline photos that need a look" switch.
- Change shapes, Replace image, Delete photo (undoable), and a list of photos
  in the design.
- Photos are stored in this browser (IndexedDB); the photo list survives a
  reload. Switching pattern leaves photos unplaced in the list.
- Exports include photos: PNG and SVG cropped to the shapes; print PDF with the
  photo in RGB plus an sRGB profile, up to 300 ppi.

### Changed
- Shapes holding a photo are left out of the color rules, the tint mix and
  Randomize; they keep a hidden color that returns if the photo is deleted.

## [0.2.4] – 2026-12-04

### Changed
- Status bar: thin dividers between groups, and the tint mix reads as
  "Tints ■ 100 21% ■ 200 36% ■ 300 43%" with bold percentages and more
  spacing.

## [0.2.3] – 2026-12-04

### Added
- Pattern zone units: Pixels or Inches. Inch mode has print presets (Letter,
  Letter landscape, Half letter, Tabloid, Postcard, Card, Business card,
  Poster, Large poster, Retractable banner) plus any custom size.
- In inch mode the engine works in points: gaps and their limits are whole
  points (6–40 px at 1080 becomes about 3–23 pt on a letter page).
- Switching units converts the zone at 300 ppi and keeps the crop. Switching
  back without changes restores the exact zone and gap.

### Changed
- Export follows the units: pixel zones export PNG or SVG; inch zones export
  the CMYK print PDF at the exact size. The ppi setting is gone.
- The Letter-at-300-ppi pixel preset moved to the inch presets.

## [0.2.2] – 2026-12-04

### Added
- Color tab: "Outline shapes that break a color rule" checkbox (on by default,
  remembered in this browser). The status bar still counts rule breaks.

### Fixed
- Links that included colors failed to load (startup error since 0.2.0).

## [0.2.1] – 2026-12-04

### Changed
- Hover outlines follow the finished shape (offset and rounded) instead of the
  original polygon, in every mode. Picked shapes in Fit to shapes / Center on
  shape are outlined the same way.
- Harmony: each color's 100 tint is used once per design. A repeat is a last
  resort, weighted the same as neighbours sharing a tint. Repeats are outlined
  in orange and counted in the status bar.
- Randomize's clean-up pass searches longer and can recolor a neighbour to
  resolve a conflict.
- Print PDF resolution is now a dropdown of common ppi values (72, 100, 150,
  200, 300, 600). "dpi" wording changed to "ppi".

### Fixed
- Print PDF opened as an RGB document in some apps, converting the CMYK
  values. The page now declares a CMYK blending space and a CMYK output intent
  (US Web Coated SWOP, CGATS TR 001).
- Selected format/resolution buttons kept white text on a light background
  when hovered.

## [0.2.0] – 2026-12-04

Colour milestone, plus a first version of Export.

### Added
- **Color tab** with the four color styles from the guidelines:
  1. **White on Gray 300**
  2. **Primary tints on white**, in BS Blue, MH Blue or Green
  3. **Accent · monochrome**, in one of the seven accent colors
  4. **Accent · harmony**, using all accent colors
- **Randomize colors** (or R): tries many colorings and keeps the one that best follows the rules.
  - 100 tints sparingly, with 200 and 300 tints in near-equal parts and 300 slightly favored.
  - Strong tints kept off the largest shapes.
  - Neighbours avoid sharing a tint.
  - Harmony only: neighbours also avoid sharing a color, there's no Navy 100, Red 100 appears rarely and only on small shapes, and Yellow 300 and Orange 300 are favored for big shapes.
- **Pick colors by hand:** click a shape (Shift-click for several) and choose any color the style allows.
  - Keys 1–3 set the selected shapes' tint.
  - Hand-picked colors survive Randomize. **Back to auto** and **Clear all picks** undo them.
- Rule checks on the Color tab:
  - Neighbours sharing a tint, or a color in harmony patterns, are outlined in orange and counted in the status bar.
  - The status bar shows the tint mix.
- Colors stay with their shapes when the pattern is moved, resized or rotated. Shapes that come into view get colors that fit their neighbours. Changing the pattern starts the colors over.
- **Export tab:**
  - **PNG** at 1× or 2×.
  - **SVG** (vector, screen colors).
  - **PDF for print:** vector, with the brand CMYK values from the guidelines. The page size comes from the zone's pixel size and a ppi setting (default 300).
- Colors, style and hand-picked colors are saved in the page link and covered by undo/redo.

### Changed
- Tiny-shape warning: an edge piece now has to be small in absolute terms too (under about 4.5% of the zone's short edge) as well as much thinner than a typical whole shape. Big pieces next to very big shapes no longer count.
- On the Color, Photo, Text and Export tabs the pattern stays put: dragging and scrolling only move it on the Pattern tab. Pattern-only shortcuts work only on the Pattern tab.

## [0.1.13] – 2026-12-03

### Changed
- **Gap limits scale with the zone:** 6–40px for a 1080px short edge, in proportion for other sizes. For example, 5000 × 5000 allows 28–185px and 1200 × 400 allows 2–15px. The gap is also never more than half the width of the pattern's smallest shape. This replaces the 8%-of-shape-size rule from 0.1.12.
  - The slider runs from the minimum to the maximum. Typing a value outside the range explains the limits.
  - The gap you set is still remembered and applied whenever it fits.

### Fixed
- The status bar has a fixed height, so warnings appearing no longer resize the design area.

## [0.1.12] – 2026-12-03

### Changed
- **The gap is now capped** so it can't swamp the shapes. The most it can be is 8% of a typical shape's size in the current pattern (and never more than half the width of the smallest shape).
  - The cap scales with the pattern, so larger patterns and larger zones (print pieces) allow wider gaps. At 100% size, a 1080px-tall zone allows 10–24px depending on the pattern, and a 5000 × 5000 zone allows 46–112px.
  - The gap slider tops out at the cap.
  - The gap you set is remembered. If a smaller pattern caps it, the gap section explains why, and the gap grows back to your setting when the pattern gets big enough again.
  - The minimum gap is now 1px.
- Removed the "gap too large" warning from the status bar, since that can no longer happen.

## [0.1.11] – 2026-12-03

### Changed
- **Arrow keys** now do what the direction pad does: they line the nearest pattern line up with that edge. The ⌥/Alt + arrow shortcut has been removed.

## [0.1.10] – 2026-12-03

### Changed
- **Arrow keys** no longer nudge by pixels. Each press moves the pattern in that direction to the next spot where a pattern line or corner meets an edge. ⌥/Alt + arrow still lines the nearest line up with that edge, like the direction pad.

## [0.1.9] – 2026-12-03

### Added
- **Fit to shapes** and **Center on shape** outline the shape under the pointer before you click, and the pointer changes to a hand.

## [0.1.8] – 2026-12-03

### Added
- **Center on shape** (button, or ⇧C): click any shape and the crop centres on it, without resizing.

### Changed
- The uncut pattern beyond the zone always shows on the Pattern tab and is hidden on the other tabs. The setting and the G shortcut are gone.
- Edge snapping while dragging is always on. The setting and the N shortcut are gone. Hold Shift to drag freely in a locked direction.

## [0.1.7] – 2026-12-03

### Changed
- **Align nearest edges** can now resize slightly (up to about 15%) when that gets more edges to line up. It works from the lines already nearest each edge, so the crop keeps its look, and it never stretches. It usually gets three edges. All four only happens when the pattern's proportions allow it.

### Fixed
- **Shift + drag:** the direction locks once you've moved a few pixels and stays locked until you let go of Shift.

## [0.1.6] – 2026-12-03

### Changed
- The header (title, version, undo/redo, shortcuts and tabs) stays at the top while the panel scrolls.
- Undo, redo and the shortcuts button now sit below the version.
- Pattern swatches are simpler: a few large shapes, lined up with the swatch edges, so there are no small pieces around the edges.
- The shortcut guide is laid out in two even columns, so the section headings line up.

### Fixed
- The swatch outline (hover and selected) could look thicker along the top edge, notably in Safari. The outline is now drawn outside the swatch artwork so it's even on all sides.

## [0.1.5] – 2026-12-03

### Added
- **Undo / redo** buttons and ⌘Z / Ctrl+Z, ⇧⌘Z / Ctrl+Y. Every change is recorded. Quick runs of changes (a slider drag, scrolling, one button that moves and resizes) count as a single step. Up to 200 steps are kept.
- **Shift + drag** locks the move to 0°, 45° or 90°, like Adobe apps. Edge snapping pauses while Shift is held.
- **Keyboard shortcuts:**
  - Tabs: ⌥/Alt + 1–5.
  - Pattern: 1–7 picks a pattern, R / ⇧R steps through the rotations, = and − resize, [ and ] change the gap.
  - Alignment: ⌥/Alt + arrows align an edge, C centres, A aligns the nearest edges, F / ⇧F fit, S starts Fit to shapes.
  - Toggles: N turns snapping on or off, G shows or hides the pattern beyond the zone.
  - Nudging: the arrow keys now work wherever focus is, not only on the preview.
- **Keyboard shortcut guide:** the keyboard button in the header, or press ?.

## [0.1.4] – 2026-12-03

### Added
- **Alignment** section (replaces Position) with a direction pad:
  - The four arrows move the pattern so the line or corner nearest that edge lines up with it.
  - The centre button centres the pattern's main shape.
- **Align nearest edges** is now labelled and explained: it lines up the closest edge on each axis, without resizing.
- Messages show as a floating notice over the preview. Before, they briefly replaced the status bar and were easy to miss.

### Changed
- Banners (Fit to shapes, stretch warning) now float over the preview instead of shrinking the design area.
- Pattern thumbnails: the selected outline stays blue on hover, and the hover outline uses BS Blue 200. Buttons use BS Blue 200/300 on hover. Warnings use the Orange accent tints.

### Removed
- The **Stretch to all edges** button. Older links with a stretch still open, show the stretch banner, and can remove it.

## [0.1.3] – 2026-12-03

### Fixed
- Chevron corners (pattern 04) weren't rounded when the chevron wasn't cut by the crop. Corners are no longer blocked by near-duplicate points.
- A shape could disappear when the crop edge ran exactly through one of its corners (seen after **Stretch to all edges**). Shapes that touch at a single point are now kept as separate pieces.

### Changed
- **Stretch to all edges** keeps your crop. It moves the lines already nearest each edge onto that edge, sharing the change between a tiny resize and the smallest possible stretch on each axis, rather than jumping to a different set of lines. If those lines would need more than 3% stretch on an axis, it says so instead.
- **Fit top & bottom** and **Fit left & right** also use the lines nearest the edges, so they no longer jump.
- Moving, resizing, rotating or changing the zone now removes the stretch.

## [0.1.2] – 2026-12-03

### Fixed
- Pattern 04: when the crop cut a chevron close to its inside corner, part of the shape could poke past the margin. V-shaped (concave) shapes are now offset by splitting them along the inside corner, offsetting each convex part, and joining them back together. This also handles a shape that pinches off into two pieces.

## [0.1.1] – 2026-12-03

### Added
- Tabs for the steps of the workflow: Pattern, Color, Photo, Text and Export. Only Pattern works so far.
- A rotation dial in place of the angle buttons. It snaps to the allowed angles.
- **Fit to shapes:** click one or two shapes, then fill the zone with them top to bottom or left to right.
- **Stretch to all edges:** stretches the pattern by up to 3% so lines meet all four edges. A banner shows how much it's stretched and has a button to remove the stretch. Changing the rotation or the pattern also removes it.
- A warning for tiny shapes at the edges, with those shapes outlined in orange on the preview.
- A warning when the gap is too large for the pattern size (more than half the width of the smallest shapes). The gap section shows the largest gap that works at the current size.

### Changed
- Pattern 01 now starts centred on a hexagon. Every pattern starts centred, with lines on two opposite edges, picking whichever fit leaves no tiny pieces.
- Pattern size 100% now means the starting size for each pattern in an HD zone. It scales with the zone's short edge.
- Rotations that look the same because the pattern is symmetric are no longer offered. For example, pattern 07 offers only 0° and 45°.
- The gap is always a whole number of pixels.
- "Reset position" is now **Center pattern**: it centres the pattern's main shape without changing the size.
- The preview always uses White on Gray 300. Colour moves to the Color tab.
- Removed the render-time readout from the status bar.

## [0.1.0] – 2026-12-03

First working build: pattern rendering only.

### Added
- All seven foundational patterns, rebuilt as exact repeating geometry from the brand team's SVGs. Every pattern now extends in every direction.
- A pattern engine that matches the Illustrator workflow: a clipping mask inset by half the gap, divide, offset by half the gap, and corners rounded by half the gap.
- Thin slivers left at the crop edges are removed automatically and counted in the status bar.
- Pattern zone presets (social, banner, email, letter) and custom sizes.
- Gap control. Corner rounding follows the gap automatically.
- Pattern size control (slider, number, or scroll on the preview).
- Rotation limited to each pattern's allowed angles.
- Drag-to-position with snapping of pattern lines and corners to the crop edges, plus **Align edges**, **Fit top & bottom** and **Fit left & right**.
- An edge-alignment indicator (T B L R) in the status bar.
- Preview styles: White on Gray 300, Gray on white, and outlines. The uncut pattern can be shown beyond the zone.
- Settings are stored in the URL, so a link reopens the same crop.
