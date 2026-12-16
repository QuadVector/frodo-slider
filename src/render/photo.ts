import { RAD, TAU } from '../math';
import type { Settings } from '../options';

/** Projected ring geometry shared by the photo mask and the metal surface. */
interface Projection {
	bearing: number;
	compression: number;
	offset: number;
	twist: number;
}

/** Trace the projected circle of radius r with horizontal offset x and compression c. */
export function ellipse(ctx: CanvasRenderingContext2D, x: number, r: number, c: number): void {
	ctx.beginPath();
	ctx.ellipse(x, 0, Math.max(c * r, 1e-6), r, 0, 0, TAU);
}

/** Center-crop the image to a square without changing its aspect ratio. */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, radius: number): void {
	const width = img.naturalWidth,
		height = img.naturalHeight;
	const size = Math.min(width, height);
	if (!size) return;
	ctx.drawImage(
		img,
		(width - size) / 2,
		(height - size) / 2,
		size,
		size,
		-radius,
		-radius,
		2 * radius,
		2 * radius
	);
}

/**
 * Project the ring axis for both rendering backends.
 * @param degrees Slide rotation in degrees.
 * @param tilt Independent tilt in degrees for free rotation.
 * @param axis Active gesture mode.
 * @returns Bearing and twist in radians, normalized face offset and projected axis ratio.
 */
export function orientation(degrees: number, tilt: number, axis: Settings['axis']): Projection {
	// Reduce the trigonometric arguments without changing the slide index or public angle.
	const yaw = axis === 'x' ? 0 : (degrees % 360) * RAD;
	const pitch = ((axis === 'x' ? degrees : tilt) % 360) * RAD;
	const sx = Math.sin(yaw);
	const sy = Math.sin(pitch);
	// The unit normal reaches zero z at the midpoint of every turn, even during diagonal drags.
	const nx = sx * Math.sqrt(1 - 0.5 * sy * sy);
	const ny = sy * Math.sqrt(1 - 0.5 * sx * sx);
	const nz = Math.cos(yaw) * Math.cos(pitch);
	const length = Math.hypot(nx, ny);
	return {
		bearing: length < 1e-10 ? 0 : Math.atan2(ny, nx),
		compression: Math.abs(nz),
		offset: length * (nz < 0 ? -1 : 1),
		twist: 0.085 * (Math.sin(2 * yaw) + Math.sin(2 * pitch)),
	};
}

/** Draw a stationary photo inside the intersection of the two projected openings. */
export function photo(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement | undefined,
	c: number,
	q: number,
	r: number,
	scale: number
): void {
	// At the edge-on angle the openings no longer overlap and the side wall hides the photo.
	if (r * c <= Math.abs(q) || !img || !img.complete || !img.naturalWidth) return;
	// Intersect the two ellipses with successive clip operations.
	ctx.save();
	ellipse(ctx, q, r, c);
	ctx.clip();
	ellipse(ctx, -q, r, c);
	ctx.clip();
	// Undo the rotation after clipping so the image keeps its original orientation.
	ctx.setTransform(scale, 0, 0, scale, ctx.canvas.width / 2, ctx.canvas.height / 2);
	cover(ctx, img, r);
	ctx.restore();
}
