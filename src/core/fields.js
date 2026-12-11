// Fields Balta Trace can draw. Images and calibration come from Elastic (WPILib 2026, MIT),
// which took them from the Chief Delphi top-down renders. Corners are fractions of the image
// size, so the downscaled copies in src/ui/assets/fields line up the same way.
// Field coordinates are WPILib's: meters, origin at the blue-alliance wall, bottom-left.

const frac = (tl, br, imgW, imgH) => ({ tl: [tl[0] / imgW, tl[1] / imgH], br: [br[0] / imgW, br[1] / imgH] });

export const FIELDS = [
  { id: '2026-rebuilt', name: '2026 REBUILT', autoSeconds: 20, w: 16.535, h: 8.069, image: 'assets/fields/2026-rebuilt.jpg', corners: frac([524, 94], [3378, 1490], 3901, 1583) },
  { id: '2026-rebuilt-no-fuel', name: '2026 REBUILT (no fuel)', autoSeconds: 20, w: 16.535, h: 8.069, image: 'assets/fields/2026-rebuilt-no-fuel.jpg', corners: frac([524, 94], [3378, 1490], 3901, 1583) },
  { id: '2025-reefscape', name: '2025 REEFSCAPE', autoSeconds: 15, w: 17.548, h: 8.052, image: 'assets/fields/2025-reefscape.jpg', corners: frac([421, 91], [3352, 1437], 3773, 1528) },
  { id: '2024-crescendo', name: '2024 CRESCENDO', autoSeconds: 15, w: 16.542, h: 8.211, image: 'assets/fields/2024-crescendo.jpg', corners: frac([513, 78], [3327, 1475], 3840, 1554) },
  { id: 'plain', name: 'Plain grid', autoSeconds: 15, w: 16.541, h: 8.069, image: null, corners: null },
];

export const DEFAULT_FIELD = '2026-rebuilt';

export function getField(id) {
  return FIELDS.find((f) => f.id === id) || FIELDS.find((f) => f.id === DEFAULT_FIELD);
}

// Where to draw the whole image (canvas px) so its field corners match the view's field rectangle.
export function imageRect(field, v, imgW, imgH) {
  const { tl, br } = field.corners;
  const w = (field.w * v.scale) / (br[0] - tl[0]);
  const h = (field.h * v.scale) / (br[1] - tl[1]);
  return { x: v.ox - tl[0] * w, y: v.oy - tl[1] * h, w, h };
}
