# Changelog

All notable changes to BSMH Pattern Studio. Versions follow [semver](https://semver.org); `1.0.0` will be the delivered build.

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
