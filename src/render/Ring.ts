import { TAU, clamp } from '../math';
import { GOLD, type Settings } from '../options';
import { context2D, makeFace, walls } from './canvas';
import { ellipse, orientation, photo } from './photo';
import { BandFrame, getStudio, PROFILE, glints, type MetalStudio } from './webgl';

type Frame = [degrees: number, tilt: number, img: HTMLImageElement | undefined];

/** Maintain an independent pose, frame cache and visible canvas for each slider. */
export class Ring {
	private readonly canvas: HTMLCanvasElement;
	private readonly ctx: CanvasRenderingContext2D;
	private readonly radius: number;
	private readonly basis: BandFrame;
	private readonly studio: MetalStudio | null;
	private options: Settings;

	// Cache the fallback face separately from the last composite frame.
	private face: HTMLCanvasElement | null = null;
	private last: Frame | null = null;
	private cached = false;
	private loaded = false;

	constructor(canvas: HTMLCanvasElement, options: Settings) {
		this.canvas = canvas;
		this.ctx = context2D(canvas);
		this.options = options;
		this.radius = 1 - options.rim;
		this.basis = new BandFrame();
		this.studio = options.renderer === 'canvas2d' ? null : getStudio(canvas.ownerDocument);
		this.studio?.users.add(this);
	}

	/** Return the renderer that is currently available. */
	get renderer(): 'webgl2' | 'canvas2d' {
		return this.studio?.active ? 'webgl2' : 'canvas2d';
	}

	/** Release this instance from the shared rendering studio. */
	release(): void {
		if (this.studio) {
			this.studio.users.delete(this);
			// Shrink the shared buffer only after the last user has left.
			if (!this.studio.users.size) this.studio.canvas.width = this.studio.canvas.height = 1;
		}
		this.last = null;
	}

	/** Repaint the last frame when the shared WebGL context is lost or restored. */
	refresh(): void {
		if (this.last) {
			this.cached = false;
			this.render(...this.last);
		}
	}

	/** Invalidate the engraving cache while preserving slide position and loaded images. */
	updateGlow(options: Settings): void {
		this.options = options;
		this.face = null;
		this.cached = false;
	}

	/** Resize the backing store and invalidate cached geometry when dimensions change. */
	resize(): void {
		const el = this.canvas;
		const dpr = el.ownerDocument.defaultView?.devicePixelRatio || 1;
		// Bound the drawing buffer on high-density screens.
		const size = clamp(Math.round(el.clientWidth * Math.min(dpr, 2.5)), 1, 2400);
		if (el.width === size && el.height === size) return;
		el.width = el.height = size;
		this.cached = false;
		this.face = null;
	}

	/**
	 * Composite the photo and band using the same projected geometry in both backends.
	 * @param degrees Accumulated slide rotation in degrees.
	 * @param tilt Independent tilt in degrees.
	 * @param img Image to draw when loaded.
	 */
	render(degrees: number, tilt: number, img?: HTMLImageElement): void {
		const ctx = this.ctx,
			size = this.canvas.width;
		// Image loading, resizing and the ready event may request identical frames.
		const loaded = !!(img?.complete && img.naturalWidth);
		if (
			this.cached &&
			this.last &&
			this.last[0] === degrees &&
			this.last[1] === tilt &&
			this.last[2] === img &&
			this.loaded === loaded
		)
			return;
		this.loaded = loaded;
		this.cached = true;
		const { depth, axis, inscription, glow } = this.options;
		const { bearing, compression: c, offset: shift, twist } = orientation(degrees, tilt, axis);
		// The projected ellipse centers lie at offsets +q and -q on the compression axis.
		const q = shift * depth;
		const scale = size * 0.48;
		this.last = [degrees, tilt, img];
		ctx.clearRect(0, 0, size, size);
		const frame = this.basis.align(bearing, shift, c);
		const layer = this.studio?.draw(size, frame, this.options);
		if (layer) {
			// A dark edge behind the image hides small gaps from mesh antialiasing.
			ctx.drawImage(layer, 0, 0, size, size);
			glints(ctx, frame, PROFILE, this.options);
			if (this.radius * c > Math.abs(q)) {
				ctx.save();
				ctx.translate(size * 0.5, size * 0.5);
				ctx.scale(scale, scale);
				ctx.rotate(bearing);
				const edge = 1.28 / scale;
				for (const side of [-1, 1]) {
					ctx.beginPath();
					ctx.ellipse(q * side, 0, this.radius * c + edge, this.radius + edge, 0, 0, TAU);
					ctx.clip();
				}
				ctx.fillStyle = GOLD[0];
				ctx.fillRect(-1, -1, 2, 2);
				photo(ctx, img, c, q, this.radius, scale);
				ctx.restore();
			}
			return;
		}
		if (!this.face) {
			this.face = makeFace(this.canvas.ownerDocument, size, this.radius, inscription, glow);
		}
		ctx.save();
		ctx.translate(size * 0.5, size * 0.5);
		ctx.scale(scale, scale);
		ctx.rotate(bearing);
		// Fill the whole silhouette first to cover antialiased seams in the Canvas 2D path.
		const offset = Math.abs(q);
		ctx.beginPath();
		ctx.ellipse(offset, 0, c, 1, 0, -Math.PI / 2, Math.PI / 2);
		ctx.ellipse(-offset, 0, c, 1, 0, Math.PI / 2, (3 * Math.PI) / 2);
		ctx.closePath();
		ctx.fillStyle = GOLD[0];
		ctx.fill();
		ctx.clip();
		if (Math.abs(q) > 0.00001) walls(ctx, q, c, this.radius, inscription, glow);
		// The underlay hides the joint between the face and the side wall.
		if (c > 1e-6) {
			ellipse(ctx, q, 1, c);
			ctx.fillStyle = GOLD[1];
			ctx.ellipse(q, 0, c * this.radius, this.radius, 0, 0, TAU);
			ctx.fill('evenodd');
			ctx.translate(q, 0);
			ctx.scale(c, 1);
			ctx.rotate(twist - bearing);
			ctx.drawImage(this.face, -1, -1, 2, 2);
		}
		ctx.restore();
		glints(ctx, frame, PROFILE, this.options);
		ctx.save();
		ctx.translate(size * 0.5, size * 0.5);
		ctx.scale(scale, scale);
		ctx.rotate(bearing);
		photo(ctx, img, c, q, this.radius, scale);
		ctx.restore();
	}
}
