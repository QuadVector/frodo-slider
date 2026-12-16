/** Slide angle in degrees. A single slide spans one half-turn. */
export const HALF_TURN = 180;

/** Conversion factor from degrees to radians. */
export const RAD = Math.PI / HALF_TURN;
/** A full turn in radians. */
export const TAU = Math.PI * 2;

/** Constrain a value to the inclusive interval from min to max. */
export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

/** Wrap signed indices into the range from zero to size minus one. */
export function mod(value: number, size: number): number {
	return ((value % size) + size) % size;
}
