import { clamp } from '../math';
import type { Settings } from '../options';
import type { ProfilePoint } from './mesh';

/**
 * Find highlights where the profile normal bisects the view and light directions.
 * @param ctx Target canvas context.
 * @param frame Column-major basis of the ring.
 * @param profile Cross-section samples and tangents.
 * @param options Current band geometry and finish.
 */
export function glints(
	ctx: CanvasRenderingContext2D,
	frame: readonly number[],
	profile: readonly ProfilePoint[],
	options: Settings
): void {
	const { rim, depth } = options;
	const axis = frame.slice(6);
	const scale = ctx.canvas.width * 0.48;
	ctx.save();
	ctx.globalCompositeOperation = 'lighter';
	ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
	ctx.scale(scale, -scale);
	for (const [a, b, c, power] of [
		[-0.69, 0.55, 0.49, 1],
		[0.34, -0.53, 0.81, 0.82],
		[0.83, -0.47, 0.37, 0.38],
	]) {
		const halfway = [a, b, c + Math.hypot(a, b, c)];
		const norm = Math.hypot(...halfway);
		const n = halfway.map(x => x / norm);
		const dot = axis[0] * n[0] + axis[1] * n[1] + axis[2] * n[2];
		const radial = n.map((x, i) => x - dot * axis[i]);
		const len = Math.hypot(...radial);
		if (len < 0.06) continue;
		const target = Math.atan2(Math.abs(dot), len);
		let prev = 0;
		for (let j = 1; j < profile.length; j++) {
			const [r, z, dr, dz] = profile[j];
			const angle = Math.atan2(-dr * rim, dz * depth);
			if (angle >= target) {
				// Interpolate between profile samples to position the glint smoothly.
				const weight = (target - prev) / (angle - prev);
				const radius = 1 - rim + rim * (weight * r + (1 - weight) * profile[j - 1][0]);
				const distance = Math.sign(dot) * depth * (weight * z + (1 - weight) * profile[j - 1][1]);
				const position = (i: 0 | 1 | 2) => (radius * radial[i]) / len + distance * axis[i];
				const energy = power * clamp((len - 0.06) * 6, 0, 1) * clamp(0.65 + position(2) * 0.75, 0.28, 1);
				ctx.save();
				ctx.translate(position(0), position(1));
				const glow = (rx: number, ry: number, angle: number, alpha: number, light: string) => {
					ctx.save();
					ctx.globalAlpha = energy * alpha;
					ctx.rotate(angle);
					ctx.scale(rx, ry);
					const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
					g.addColorStop(0, 'rgb(' + light + ')');
					g.addColorStop(0.24, 'rgba(' + light + ',.53)');
					g.addColorStop(1, 'rgba(' + light + ',0)');
					ctx.fillStyle = g;
					ctx.fillRect(-1, -1, 2, 2);
					ctx.restore();
				};
				const direction = Math.atan2(radial[1], radial[0]) + Math.PI / 2;
				glow(0.124, 0.105, direction, 0.44, '255,186,92');
				glow(0.078, 0.008, direction, 0.73, '255,233,193');
				glow(0.112, 0.0035, 0.18, 0.53, '255,186,92');
				glow(0.026, 0.023, 0, 0.98, '255,250,232');
				ctx.restore();
				break;
			}
			prev = angle;
		}
	}
	ctx.restore();
}
