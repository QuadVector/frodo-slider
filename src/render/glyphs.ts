import { clamp } from '../math';

/**
 * Draw the ornamental strokes on the WebGL texture. The pen angle determines stroke width along each cubic curve.
 */
function writeGlyphs(ctx: CanvasRenderingContext2D, w: number, h: number): void {
	ctx.save();
	ctx.scale(w / 2560, h / 160);
	ctx.fillStyle = '#fff';

	function pen(weight: number, x: number, y: number, ...path: number[]): void {
		const back: number[] = [];
		ctx.beginPath();
		ctx.moveTo(x, y);
		for (let k = 0; k < path.length; k += 6) {
			const [u, v, a, b, c, d] = path.slice(k, k + 6);
			for (let j = 1; j <= 22; j++) {
				const t = j / 22,
					s = 1 - t;
				// Use the tangent to orient the pen at this point on the curve.
				const dx = s * s * (u - x) + 2 * s * t * (a - u) + t * t * (c - a);
				const dy = s * s * (v - y) + 2 * s * t * (b - v) + t * t * (d - b);
				const px = s * s * s * x + 3 * s * s * t * u + 3 * s * t * t * a + t * t * t * c;
				const py = s * s * s * y + 3 * s * s * t * v + 3 * s * t * t * b + t * t * t * d;
				const len = Math.hypot(dx, dy) || 1;
				const taper = Math.sqrt(Math.min(1, (k / 6 + t) * 3, ((path.length - k) / 6 - t) * 3));
				const width = (weight * taper * (1.47 + (2.67 * Math.abs(0.38 * dx + 0.93 * dy)) / len)) / len;
				ctx.lineTo(px - dy * width, py + dx * width);
				back.push(px + dy * width, py - dx * width);
			}
			x = c;
			y = d;
		}
		// Trace the opposite edge in reverse to close the filled outline.
		while (back.length) {
			const y = back.pop()!;
			ctx.lineTo(back.pop()!, y);
		}
		ctx.fill();
	}

	function dot(x: number, y: number): void {
		ctx.beginPath();
		ctx.ellipse(x, y, 4.1, 5.1, 0.45, 0, Math.PI * 2);
		ctx.fill();
	}

	// Seven groups vary the stroke heights and the length of each flourish.
	const words = ['adbefc', 'bhgcea', 'ebdfach', 'fceagd', 'ahgbdf', 'cbfacge', 'debhgc'];
	for (let i = 0; i < words.length; i++) {
		ctx.save();
		ctx.translate(((i + 0.5) * 2560) / 7, 80);
		ctx.transform(1, -0.017, -0.25, 1.005, 0, 0);
		ctx.translate(-164, -80);
		const word = words[i];
		const advance = 327 / word.length;
		for (let j = 0; j < word.length; j++) {
			ctx.save();
			ctx.translate(j * advance, 2 * Math.sin(j * 2.7 + i));
			ctx.scale(advance / 57, 1);
			switch (word[j]) {
				case 'a':
					pen(1, -15, 38, -7, 24, 10, 16, 10, 36, 10, 55, 2, 103, 10, 111, 17, 116, 24, 107, 25, 100);
					pen(0.92, 7, 77, 42, 15, 66, 100, 26, 94, 7, 91, 36, 70, 53, 94);
					break;
				case 'b':
					pen(1.05, -6, 68, 0, 58, 11, 45, 11, 64, 11, 91, 1, 136, 18, 142, 34, 148, 62, 107, 97, 116);
					pen(0.92, 7, 76, 29, 40, 52, 48, 48, 80, 46, 98, 28, 105, 19, 90);
					break;
				case 'c':
					pen(0.94, 0, 89, 15, 28, 77, 63, 29, 79, -16, 96, 12, 134, 64, 85);
					pen(0.7, 12, 75, 38, 77, 63, 99, 66, 120);
					break;
				case 'd':
					pen(1.05, -4, 88, 16, 37, 35, 43, 33, 78, 32, 90, 29, 113, 42, 105, 50, 99, 43, 71, 55, 52);
					pen(0.87, -1, 96, 16, 115, 31, 86, 33, 74);
					break;
				case 'e':
					pen(1.04, -6, 78, 6, 36, 65, 41, 38, 80, 24, 101, 6, 92, 12, 79, 19, 59, 61, 83, 42, 141);
					break;
				case 'f':
					pen(0.95, -4, 66, 27, 53, 15, 11, 39, 12, 67, 14, 30, 57, 20, 85, 10, 110, 29, 116, 63, 85);
					pen(0.9, 10, 79, 25, 53, 63, 58, 39, 92);
					break;
				case 'g':
					pen(0.94, -4, 86, 27, 44, 74, 60, 38, 96, 28, 107, 16, 99, 19, 76, 21, 47, 3, 100, 6, 121);
					pen(0.8, 8, 121, 21, 97, 32, 118, 54, 93);
					break;
				case 'h':
					pen(1, 0, 108, 16, 83, 1, 19, 24, 16, 50, 13, 35, 51, 6, 63);
					pen(0.96, 9, 83, 24, 36, 69, 55, 40, 88, 32, 97, 20, 89, 28, 80, 44, 62, 42, 123, 65, 104);
			}
			ctx.restore();
		}
		// Vary the flourishes above and below each group.
		if (i === 2 || i === 3) {
			pen(0.68, 10, 62, 54, -38, 160, 63, 278, 15);
			pen(0.83, 46, 99, 82, 163, 148, 91, 224, 142, 276, 175, 332, 135, 317, 107);
		} else if (i % 2) {
			pen(0.78, -12, 48, 48, -42, 97, 80, 185, 10);
			pen(0.72, 144, 133, 211, 81, 285, 194, 336, 81);
		} else {
			pen(0.71, 92, 42, 158, -32, 252, 83, 320, 13);
			pen(0.73, 4, 138, 56, 72, 108, 196, 202, 111);
		}
		for (let j = 0; j < word.length; j++) {
			if ('afh'.includes(word[j])) continue;
			const x = (j + 0.52) * advance;
			if (i === 2 || i === 3 || (j === 3 && i % 2 === 0) || (j === 2 && i % 2 === 1)) {
				dot(x - 4, 40);
				if ((i + j) % 2 === 0) dot(x + 10, 38);
			} else if ((i + j) % 3 === 0) {
				dot(x - 10, 39);
				dot(x + 1, 27);
				dot(x + 9, 40);
			} else if ((i + j) % 3 === 1) {
				pen(0.7, x - 17, 42, x + 7, 48, x + 10, 29, x + 17, 18);
			} else dot(x, 38);
		}
		ctx.restore();
	}
	ctx.restore();
}

/**
 * Pack surface details into one texture. Red stores the engraving mask, green and blue encode two glow radii, and alpha stores polishing marks.
 */
export function surfaceMaps(doc: Document) {
	const layer = doc.createElement('canvas'),
		ink = doc.createElement('canvas');
	const w = (layer.width = ink.width = 4096),
		h = (layer.height = ink.height = 256);
	writeGlyphs(ink.getContext('2d')!, w, h);
	const ctx = layer.getContext('2d', { willReadFrequently: true })!;
	const bytes = new Uint8Array(w * h * 4);
	for (let i = 0; i < 3; i++) {
		ctx.clearRect(0, 0, w, h);
		ctx.filter = ['none', 'blur(4px)', 'blur(17px)'][i];
		// Include adjacent copies to keep the blur continuous across tile edges.
		for (let x = -w; x <= w; x += w) ctx.drawImage(ink, x, 0);
		const a = ctx.getImageData(0, 0, w, h).data;
		for (let p = 0; p < a.length; p += 4) bytes[p + i] = a[p + 3];
	}
	// A fixed seed reproduces the same fine scratches after context restoration.
	let seed = 50151;
	const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
	for (let row = 0; row < h; row++) {
		const trail = (rnd() - 0.5) * (rnd() < 0.09 ? 83 : 27);
		let scratch = 0;
		for (let j = 0; j < w; j++) {
			if (rnd() < 0.004) scratch = (rnd() - 0.5) * 95;
			scratch *= 0.976;
			bytes[(row * w + j) * 4 + 3] = clamp(128 + trail + scratch + 110 * (rnd() - 0.5), 0, 255);
		}
	}
	return { w, h, bytes };
}
