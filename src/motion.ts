import { HALF_TURN, clamp } from './math';

/**
 * A turn in degrees and milliseconds. Sampling updates the time and angular velocities of the last frame.
 */
export interface Motion {
	readonly target: number;
	readonly start: number;
	readonly ms: number;
	readonly from: number;
	readonly delta: number;
	readonly tilt: number;
	readonly tiltDelta: number;
	readonly initialSpeed: number;
	readonly initialTiltSpeed: number;
	time: number;
	speed: number;
	tiltSpeed: number;
}

/**
 * Plan a turn from the last sampled position, preserving velocity when retargeted.
 * @param target Destination in half-turns.
 * @param angle Current rotation in degrees.
 * @param tilt Current free-axis tilt in degrees.
 * @param duration Duration of one turn in milliseconds.
 * @param now Current animation clock time.
 * @param previous Active path, or null when starting from rest.
 * @returns A path with a shared origin for angle and velocity.
 */
export function createMotion(
	target: number,
	angle: number,
	tilt: number,
	duration: number,
	now: number,
	previous: Motion | null
): Motion {
	const start = previous?.time ?? now;
	const speed = previous?.speed ?? 0;
	const tiltSpeed = previous?.tiltSpeed ?? 0;
	const delta = target * HALF_TURN - angle;
	// Both faces look alike. Level the ring along the shorter arc.
	const tiltDelta = Math.round(tilt / HALF_TURN) * HALF_TURN - tilt;
	const distance = Math.max(Math.abs(delta), Math.abs(tiltDelta));
	let ms = duration * Math.sqrt(distance / HALF_TURN);

	// Allow braking time even when the new destination matches the current angle.
	if (speed && !distance) ms = duration * 0.2;

	// Limit duration to avoid overshoot when the cubic tangent exceeds three times the travel.
	if (speed * delta > 0) ms = Math.min(ms, (2.8 * delta) / speed);
	if (tiltSpeed * tiltDelta > 0) ms = Math.min(ms, (2.8 * tiltDelta) / tiltSpeed);

	return {
		target,
		start,
		ms,
		from: angle,
		delta,
		tilt,
		tiltDelta,
		initialSpeed: speed,
		initialTiltSpeed: tiltSpeed,
		time: start,
		speed,
		tiltSpeed,
	};
}

/**
 * Interpolate the pose and cache velocities for subsequent commands.
 * @param path Active motion segment.
 * @param time Frame timestamp in milliseconds.
 * @returns Rotation, tilt and completion state.
 */
export function sampleMotion(path: Motion, time: number) {
	path.time = Math.max(path.time, time);
	const { start, ms, from, delta, tilt, tiltDelta, initialSpeed, initialTiltSpeed } = path;
	const t = ms ? clamp((path.time - start) / ms, 0, 1) : 1;

	// Cubic Hermite interpolation preserves the initial velocity and reaches zero speed at the end.
	const progress = t * t * (3 - 2 * t);
	const carry = ms * t * (1 - t) ** 2;

	// Differentiate with respect to time to get degrees per millisecond.
	const progressRate = ms ? (6 * t * (1 - t)) / ms : 0;
	const carryRate = (1 - t) * (1 - 3 * t);
	path.speed = delta * progressRate + initialSpeed * carryRate;
	path.tiltSpeed = tiltDelta * progressRate + initialTiltSpeed * carryRate;

	// Use the exact endpoint to avoid accumulating floating-point drift.
	if (t === 1) return { angle: path.target * HALF_TURN, tilt: 0, done: true };

	return {
		angle: from + delta * progress + initialSpeed * carry,
		tilt: tilt + tiltDelta * progress + initialTiltSpeed * carry,
		done: false,
	};
}
