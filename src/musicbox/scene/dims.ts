// Shared world dimensions for the scene. The drum's axis is X, centred on the
// origin; see mapping.ts for the angle convention.

export const DRUM_RADIUS = 1.55
/** Axial span of the pitch lanes. The brass cylinder runs a little past it. */
export const LANE_LENGTH = 6.2
export const DRUM_LENGTH = LANE_LENGTH + 0.34

/** Pluck point, radians behind the crown. */
export const COMB_ANGLE = 0.42
/** Where pins are swapped out on the hidden underside. */
export const SEAM_ANGLE = Math.PI * 0.82

export const TOWER_MIN_H = 0.15
export const TOWER_MAX_H = 0.5
export const ROOF_MAX_H = 0.16

/** Each tooth's hook reaches down to this height above the drum surface. */
export const HOOK_CLEARANCE = 0.085
/** Tooth tips ride above the tallest roof. */
export const TIP_HEIGHT = TOWER_MAX_H + ROOF_MAX_H + 0.08
export const TOOTH_LENGTH = 1.3

/** Top of the case the drum sits in. */
export const BED_TOP = -DRUM_RADIUS - 0.42
