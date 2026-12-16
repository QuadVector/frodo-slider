import { TAU, clamp } from '../math';
import { GOLD } from '../options';
import { ellipse } from './photo';

type ColorStop = [position: number, paletteIndex: number];
type EngravingPoint = (arc: number, height: number) => [x: number, y: number];

/** Get the Canvas 2D context used for the final composite in both rendering modes. */
export function context2D(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('FrodoSlider requires a Canvas 2D context');
	return ctx;
}

/** Apply a sequence of gold palette stops to a gradient. */
function paint(stops: ColorStop[], gradient: CanvasGradient): CanvasGradient {
	// Each stop pairs an offset with an index into the gold palette.
	for (const [at, color] of stops) gradient.addColorStop(at, GOLD[color]);
	return gradient;
}

/** Paint the halo, recessed stroke and bright core in order. */
const ENGRAVING_LAYERS = [
	[4.6, 'rgba(255,77,0,.14)'],
	[2.4, 'rgba(255,93,0,.28)'],
	[1.32, '#a34a08'],
	[0.84, '#ffcd61'],
	[0.53, '#fffbd6'],
] as const;

/**
 * Draw the engraving on a rim or side wall in Canvas 2D.
 * @param ctx Target drawing context.
 * @param point Map arc position and stroke height to canvas coordinates.
 * @param words Number of pattern repetitions.
 * @param thickness Base stroke width.
 * @param glow Intensity of the luminous strokes.
 */
function engrave(
	ctx: CanvasRenderingContext2D,
	point: EngravingPoint,
	words: number,
	thickness: number,
	glow: number
): void {
	ctx.save();
	ctx.lineJoin = ctx.lineCap = 'round';
	const ink = new Path2D(),
		broad = new Path2D();
	for (let i = 0; i < words; i++) {
		const row = i % 3;
		// Each word spans twelve units. The x offset controls the pen angle.
		function pen(x: number, y: number) {
			return point((i + (x - y * 0.27) / 12) / words, y);
		}
		let x = 0;
		const move = (u: number, v: number) => ink.moveTo(...pen(x + u, v));
		const line = (u: number, v: number) => ink.lineTo(...pen(x + u, v));
		const curve = (a: number, b: number, c: number, d: number, e: number, f: number) =>
			ink.bezierCurveTo(...pen(x + a, b), ...pen(x + c, d), ...pen(x + e, f));
		const stroke = (u: number, v: number, w: number) => {
			broad.moveTo(...pen(x + u, v));
			broad.quadraticCurveTo(...pen(x + u - 0.09, (v + w) * 0.5), ...pen(x + u, w));
		};
		move(0.08, 0.14);
		curve(0.62, -1.4, 1.58, -0.34, 2.4, -0.78);
		move(0.85, -0.44);
		curve(1.47, -0.81, 1.96, 0.2, 0.3, 0.62);
		for (let j = 0; j < 6; j++) {
			x = 1.7 + j * 1.41;
			const id = [1, 3, 2, 4, 0, 2, 4, 2, 0, 1, 3, 2, 0, 1, 4, 2, 3, 1][row * 6 + j];
			const high = id === 1 || id === 3;
			const low = id === 0 || id === 4;
			const top = high ? -0.86 : -0.28,
				bottom = low ? 0.96 : 0.32;
			move(-0.2, top + 0.15);
			curve(0.45, top - 0.24, 0.19, top + 0.09, 0.21, bottom);
			stroke(0.2, top + 0.14, bottom - 0.05);
			if (low) curve(0.34, 0.52, -0.65, 0.85, -0.91, 0.56);
			else line(0.38, 0.19);
			move(0.23, 0.05);
			if (id === 0 || id === 1) {
				curve(0.55, -0.56, 1.41, -0.35, 1.23, 0.12);
				curve(1.06, 0.5, 0.5, 0.29, 0.64, 0.04);
			} else if (id === 2) {
				curve(1.06, -0.83, 1.67, 0.24, 1.06, 0.36);
				curve(0.18, 0.5, 1.01, -0.16, 1.86, 0.27);
			} else {
				curve(0.6, -0.46, 0.86, -0.27, 0.83, 0.31);
				curve(0.98, -0.38, 1.44, -0.21, 1.36, 0.1);
				stroke(0.81, -0.12, 0.28);
			}
			if (id === 4 || id === 1) {
				move(0.56, -0.44);
				curve(1, -0.38, 1.28, -0.48, 1.2, -0.77);
			} else if (id === 2) {
				for (let n = 0; n < 3; n++)
					stroke(0.49 + n * 0.29, -0.58 - (n % 2) * 0.15, -0.54 - (n % 2) * 0.15);
			}
		}
		x = 10;
		move(-0.14, 0.11);
		curve(0.7, -0.92, 1.66, -0.28, 1.31, 0.1);
		curve(0.85, 0.67, 0.26, 0.27, 0.54, 0.07);
		move(1.8, -0.52);
		curve(1.57, 0.82, -1.07, 0.31, -2.05, 0.74);
	}
	const opacity = ctx.globalAlpha;
	for (const [size, color] of ENGRAVING_LAYERS) {
		// Keep the recessed line visible even without a glow.
		ctx.globalAlpha = opacity * (size === 1.32 ? 1 : Math.min(1, glow));
		if (size < 1) thickness *= 1 + 0.14 * (glow - 1);
		ctx.strokeStyle = color;
		ctx.lineWidth = size * thickness;
		ctx.stroke(ink);
		ctx.lineWidth = (size + 0.56) * thickness;
		ctx.stroke(broad);
	}
	ctx.restore();
}

/**
 * Cache a face bitmap at the current resolution. Radial bands mimic rounded edges and angular gradients create long reflections.
 */
export function makeFace(
	doc: Document,
	size: number,
	radius: number,
	inscription: boolean,
	glow: number
): HTMLCanvasElement {
	const bitmap = doc.createElement('canvas');
	const pixels = (bitmap.width = bitmap.height = clamp(Math.ceil(size * 1.55), 768, 2048));
	const ctx = context2D(bitmap);
	ctx.scale(pixels / 2, pixels / 2);
	ctx.translate(1, 1);
	const width = 1 - radius;
	const stops: ColorStop[] = [
		[0, 2],
		[0.035, 3],
		[0.09, 4],
		[0.115, 6],
		[0.14, 5],
		[0.22, 3],
		[0.26, 4],
		[0.33, 2],
		[0.39, 1],
		[0.416, 3],
		[0.44, 4],
		[0.46, 2],
		[0.5, 1],
		[0.564, 3],
		[0.615, 5],
		[0.64, 6],
		[0.66, 5],
		[0.7, 4],
		[0.782, 3],
		[0.826, 1],
		[0.86, 2],
		[0.92, 5],
		[0.947, 4],
		[1, 2],
	];
	function gloss(angle: number): CanvasGradient {
		if (ctx.createConicGradient) return paint(stops, ctx.createConicGradient(angle, 0, 0));
		return paint(stops, ctx.createLinearGradient(-1, -0.4, 1, 0.4));
	}
	function hoop(start: number, end: number, paint: CanvasGradient): void {
		ctx.strokeStyle = paint;
		ctx.lineWidth = width * (end - start);
		ctx.beginPath();
		ctx.arc(0, 0, radius + (width * (start + end)) / 2, 0, TAU);
		ctx.stroke();
	}
	hoop(0, 1, gloss(-0.16));
	hoop(0.922, 0.998, gloss(0.34));
	hoop(0.01, 0.12, gloss(-1.36));
	const gradient = ctx.createRadialGradient(0, 0, radius, 0, 0, 1);
	for (const [s, light] of [
		[0, -0.8],
		[0.035, -0.22],
		[0.06, 0.5],
		[0.08, 0.24],
		[0.107, -0.39],
		[0.145, -0.57],
		[0.177, -0.46],
		[0.28, -0.23],
		[0.48, -0.09],
		[0.65, 0.02],
		[0.754, 0.21],
		[0.815, 0.54],
		[0.838, 0.32],
		[0.884, 0.06],
		[0.916, -0.54],
		[0.94, -0.32],
		[0.966, 0.52],
		[1, -0.65],
	])
		gradient.addColorStop(s, 'rgba(' + (light > 0 ? '255,255,242,' : '29,9,0,') + Math.abs(light) + ')');
	hoop(0, 1, gradient);
	if (inscription) {
		const count = clamp(Math.round(0.98 / width), 5, 16);
		engrave(
			ctx,
			(t, y) => {
				const angle = TAU * t;
				const r = radius + width * (0.5 - 0.315 * y);
				return [r * Math.sin(angle), -r * Math.cos(angle)];
			},
			count,
			width * 0.053,
			glow
		);
	}
	return bitmap;
}

/** Trace a wall segment with two half-ellipses joined by straight edges. */
function wallStrip(
	ctx: CanvasRenderingContext2D,
	a: number,
	b: number,
	side: number,
	c: number,
	r: number,
	style: string | CanvasGradient
): void {
	const start = -Math.PI / 2,
		end = Math.PI / 2;
	ctx.beginPath();
	ctx.ellipse(a, 0, c * r, r, 0, start, end, side < 0);
	ctx.ellipse(b, 0, c * r, r, 0, end, start, side >= 0);
	ctx.closePath();
	ctx.fillStyle = style;
	ctx.fill();
}

/** Draw the side walls using the projected face offset q, compression c and inner radius r. */
export function walls(
	ctx: CanvasRenderingContext2D,
	q: number,
	c: number,
	r: number,
	inscription: boolean,
	glow: number
): void {
	const side = q > 0 ? -1 : 1;
	const spectrum: ColorStop[] = [
		[0, 1],
		[0.016, 4],
		[0.06, 2],
		[0.145, 3],
		[0.19, 5],
		[0.21, 6],
		[0.25, 4],
		[0.31, 3],
		[0.425, 2],
		[0.515, 1],
		[0.56, 0],
		[0.615, 1],
		[0.725, 3],
		[0.765, 5],
		[0.785, 4],
		[0.84, 3],
		[0.95, 1],
		[0.98, 3],
		[1, 2],
	];
	const polish = paint(spectrum, ctx.createLinearGradient(0, -1, 0, 1));
	wallStrip(ctx, -q, q, side, c, 1, polish);
	for (const sign of [-1, 1]) {
		const band = (a: number, b: number, color: string) =>
			wallStrip(ctx, q * a * sign, q * b * sign, side, c, 1, color);
		band(0.48, 0.985, 'rgba(39,10,0,.09)');
		band(0.68, 0.99, 'rgba(37,13,0,.17)');
		band(0.76, 0.87, 'rgba(255,251,203,.20)');
		band(0.85, 0.95, 'rgba(255,251,203,.31)');
		band(0.92, 1, 'rgba(41,15,0,.48)');
		band(0.975, 1, 'rgba(0,0,0,.65)');
	}
	if (inscription && Math.abs(q) > 0.013) {
		const h = Math.abs(q);
		ctx.save();
		ctx.globalAlpha = clamp((h - 0.013) * 11, 0, 1);
		engrave(
			ctx,
			(t, y) => {
				const angle = (t - 0.5) * 2.92;
				return [c * side * Math.cos(angle) - y * h * 0.61, Math.sin(angle)];
			},
			3,
			0.012,
			glow
		);
		ctx.restore();
	}
	// The inner surface of the far wall is visible through the front opening.
	ellipse(ctx, q, r, c);
	ctx.fillStyle = paint(
		[
			[0, 0],
			[0.15, 1],
			[0.25, 2],
			[0.3, 4],
			[0.36, 2],
			[0.55, 0],
			[0.69, 1],
			[0.84, 3],
			[0.94, 1],
			[1, 0],
		],
		ctx.createLinearGradient(0, -r, 0, r)
	);
	ctx.fill();
}
