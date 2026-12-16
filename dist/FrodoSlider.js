/*! FrodoSlider.js v1.0 | MIT | See LICENSE and NOTICE.md */
(function (global, factory) {
	typeof exports === 'object' && typeof module !== 'undefined' ? module.exports = factory() :
	typeof define === 'function' && define.amd ? define(factory) :
	(global = typeof globalThis !== 'undefined' ? globalThis : global || self, global.FrodoSlider = factory());
})(this, (function () { 'use strict';

	/** Slide angle in degrees. A single slide spans one half-turn. */
	const HALF_TURN = 180;
	/** Conversion factor from degrees to radians. */
	const RAD = Math.PI / HALF_TURN;
	/** A full turn in radians. */
	const TAU = Math.PI * 2;
	/** Constrain a value to the inclusive interval from min to max. */
	function clamp(value, min, max) {
		return Math.max(min, Math.min(max, value));
	}
	/** Wrap signed indices into the range from zero to size minus one. */
	function mod(value, size) {
		return ((value % size) + size) % size;
	}

	/** Defaults for a new instance. Both controls appear below galleries with multiple slides. */
	const defaults = Object.freeze({
		slides: null,
		startIndex: 0,
		loop: true,
		arrows: true,
		dots: true,
		// Horizontal swipes keep vertical page scrolling available on touch screens.
		axis: 'y',
		drag: true,
		sensitivity: 1,
		snap: true,
		keyboard: true,
		autoplay: false,
		interval: 4000,
		duration: 1000,
		pauseOnHover: true,
		respectReducedMotion: true,
		rim: 0.12,
		depth: 0.14,
		inscription: true,
		glow: 1,
		renderer: 'auto',
		label: 'Фотогалерея',
	});
	/** Gold palette ordered from deep shadow to specular highlight for Canvas 2D. */
	const GOLD = [
		'#210f06',
		'#603210',
		'#a66124',
		'#da9a42',
		'#f1c471',
		'#ffe6a5',
		'#fffbdc',
	];
	/**
	 * Normalize and validate options before changing the host element.
	 * @param options User-provided overrides.
	 * @returns A frozen copy containing supported keys only.
	 */
	function normalize(options) {
		// Ignore unknown keys in saved configurations.
		const o = { ...defaults };
		for (const key of Object.keys(defaults)) {
			const value = options?.[key];
			if (value !== undefined)
				Object.assign(o, { [key]: value });
		}
		const valid = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
		if (typeof o.arrows !== 'boolean' || typeof o.dots !== 'boolean')
			throw new TypeError('arrows and dots must be booleans');
		if (!['free', 'x', 'y'].includes(o.axis))
			throw new RangeError('axis must be free, x or y');
		if (!['auto', 'canvas2d'].includes(o.renderer))
			throw new RangeError('Invalid renderer');
		if (!valid(o.glow, 0, 2))
			throw new RangeError('glow must be between 0 and 2');
		if (!valid(o.rim, 0.05, 0.32) || !valid(o.depth, 0.04, 0.28))
			throw new RangeError('Invalid rim or depth');
		if (!valid(o.duration, 0, 60000) || !valid(o.interval, 1, 2147483647))
			throw new RangeError('Invalid timing');
		if (!valid(o.sensitivity, 0.05, 12))
			throw new RangeError('Invalid sensitivity');
		return Object.freeze(o);
	}
	/**
	 * Read a slide list or fall back to the images in the host.
	 * @param host Container with optional image elements.
	 * @param input Explicit list of slide sources.
	 * @returns Normalized image descriptors in display order.
	 */
	function slidesFrom(host, input) {
		if (typeof input === 'string')
			throw new TypeError('slides must be a list of images');
		const raw = input == null ? Array.from(host.querySelectorAll('img')) : Array.from(input);
		if (!raw.length)
			throw new RangeError('FrodoSlider needs at least one image');
		return raw.map(item => {
			const { src, alt } = typeof item === 'string' ? { src: item } : item || {};
			if (typeof src !== 'string' || !src.trim())
				throw new TypeError('Invalid slide src');
			return { src, alt: String(alt || '') };
		});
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
	function createMotion(target, angle, tilt, duration, now, previous) {
		const start = previous?.time ?? now;
		const speed = previous?.speed ?? 0;
		const tiltSpeed = previous?.tiltSpeed ?? 0;
		const delta = target * HALF_TURN - angle;
		// Both faces look alike. Level the ring along the shorter arc.
		const tiltDelta = Math.round(tilt / HALF_TURN) * HALF_TURN - tilt;
		const distance = Math.max(Math.abs(delta), Math.abs(tiltDelta));
		let ms = duration * Math.sqrt(distance / HALF_TURN);
		// Allow braking time even when the new destination matches the current angle.
		if (speed && !distance)
			ms = duration * 0.2;
		// Limit duration to avoid overshoot when the cubic tangent exceeds three times the travel.
		if (speed * delta > 0)
			ms = Math.min(ms, (2.8 * delta) / speed);
		if (tiltSpeed * tiltDelta > 0)
			ms = Math.min(ms, (2.8 * tiltDelta) / tiltSpeed);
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
	function sampleMotion(path, time) {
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
		if (t === 1)
			return { angle: path.target * HALF_TURN, tilt: 0, done: true };
		return {
			angle: from + delta * progress + initialSpeed * carry,
			tilt: tilt + tiltDelta * progress + initialTiltSpeed * carry,
			done: false,
		};
	}

	/**
	 * Default control styles, installed before site styles for easy overrides.
	 * The buttons inherit the foreground color of their host.
	 */
	const styles = `
.frodo-slider__nav {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: var(--frodo-gap, clamp(6px, 2vw, 18px));
	margin-block-start: var(--frodo-offset, 18px);
	color: inherit;
	direction: ltr;
}
.frodo-slider__dots {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: center;
	min-width: 0;
}
.frodo-slider__arrow, .frodo-slider__dot {
	box-sizing: border-box;
	display: grid;
	place-items: center;
	flex: none;
	appearance: none;
	color: inherit;
	background: transparent;
	cursor: pointer;
	padding: 0;
	margin: 0;
	border: 0;
	border-radius: 50%;
	touch-action: manipulation;
}
.frodo-slider__arrow {
	width: var(--frodo-arrow-size, 46px);
	height: var(--frodo-arrow-size, 46px);
	border: 1px solid currentColor;
	border-color: color-mix(in srgb, currentColor 40%, transparent);
}
.frodo-slider__arrow:disabled { opacity: .3; cursor: default; }
.frodo-slider__dot { width: 26px; height: 42px; }
.frodo-slider__dot::before {
	content: '';
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: currentColor;
	opacity: .46;
}
.frodo-slider__dot[aria-current="true"]::before {
	background: var(--frodo-accent, #ff9a4f);
	transform: scale(1.35);
	opacity: 1;
}
.frodo-slider__arrow:focus-visible, .frodo-slider__dot:focus-visible {
	outline: 2px solid currentColor;
	outline-offset: 1px;
}
@media (hover: hover) {
	.frodo-slider__arrow:enabled:hover { border-color: currentColor; }
	.frodo-slider__dot:hover::before { opacity: 1; }
}
@media (prefers-reduced-motion: no-preference) {
	.frodo-slider__dot::before { transition: transform .18s, opacity .18s, background-color .18s; }
	.frodo-slider__arrow { transition: opacity .18s, border-color .18s; }
}
@media (forced-colors: active) {
	.frodo-slider__dot::before { background: ButtonText; forced-color-adjust: none; }
	.frodo-slider__dot[aria-current="true"]::before { background: Highlight; }
}
`;
	const sheets = new WeakMap();
	/** Share a single sheet within each document or shadow root until the last slider is removed. */
	function useStyles(host) {
		const doc = host.ownerDocument;
		const root = host.getRootNode();
		const parent = root.nodeType === 11 && 'host' in root ? root : doc.head;
		let sheet = sheets.get(parent);
		if (!sheet) {
			const element = doc.createElement('style');
			element.textContent = styles;
			parent.prepend(element);
			sheet = { element, users: 0 };
			sheets.set(parent, sheet);
		}
		sheet.users++;
		return () => {
			if (--sheet.users === 0) {
				sheet.element.remove();
				sheets.delete(parent);
			}
		};
	}
	/**
	 * Mount controls below the canvas and keep their state local to the slider.
	 * @param host Container that owns the canvas.
	 * @param slides Ordered image descriptions used for accessible dot labels.
	 * @param options Normalized settings for this instance.
	 * @param commands Slider methods shared with gestures and keyboard input.
	 * @param signal Removes button listeners when the instance is destroyed.
	 * @returns A state updater, or null when no controls are needed.
	 */
	function mountNavigation(host, slides, options, commands, signal) {
		if (slides.length < 2 || (!options.arrows && !options.dots))
			return null;
		const doc = host.ownerDocument;
		const nav = doc.createElement('div');
		nav.className = 'frodo-slider__nav';
		nav.setAttribute('role', 'group');
		nav.setAttribute('aria-label', options.label);
		const releaseStyles = useStyles(host);
		function button(className, label, onClick) {
			const el = doc.createElement('button');
			el.type = 'button';
			el.className = className;
			el.setAttribute('aria-label', label);
			el.addEventListener('click', onClick, { signal });
			return el;
		}
		function arrow(forward) {
			const el = button('frodo-slider__arrow frodo-slider__' + (forward ? 'next' : 'prev'), forward ? 'Следующий кадр' : 'Предыдущий кадр', () => forward ? commands.next() : commands.prev());
			const ns = 'http://www.w3.org/2000/svg';
			const svg = doc.createElementNS(ns, 'svg');
			svg.setAttribute('viewBox', '0 0 24 24');
			svg.setAttribute('width', '21');
			svg.setAttribute('height', '21');
			svg.setAttribute('aria-hidden', 'true');
			const path = doc.createElementNS(ns, 'path');
			path.setAttribute('d', forward ? 'M4 12h16m-7-7 7 7-7 7' : 'M20 12H4m7-7-7 7 7 7');
			path.setAttribute('fill', 'none');
			path.setAttribute('stroke', 'currentColor');
			path.setAttribute('stroke-width', '1.7');
			path.setAttribute('stroke-linecap', 'round');
			path.setAttribute('stroke-linejoin', 'round');
			svg.append(path);
			el.append(svg);
			nav.append(el);
			return el;
		}
		const prev = options.arrows ? arrow(false) : null;
		const dots = [];
		if (options.dots) {
			const row = doc.createElement('div');
			row.className = 'frodo-slider__dots';
			slides.forEach(({ alt }, i) => {
				const label = 'Кадр ' + (i + 1) + (alt ? ' — ' + alt : '');
				const dot = button('frodo-slider__dot', label, () => commands.goTo(i));
				dots.push(dot);
				row.append(dot);
			});
			nav.append(row);
		}
		const next = options.arrows ? arrow(true) : null;
		host.append(nav);
		signal.addEventListener('abort', () => {
			nav.remove();
			releaseStyles();
		}, { once: true });
		let current = -1;
		return (index, atStart, atEnd) => {
			if (current !== index) {
				dots[current]?.removeAttribute('aria-current');
				dots[index]?.setAttribute('aria-current', 'true');
				current = index;
			}
			if (options.loop)
				return;
			if (prev && prev.disabled !== atStart)
				prev.disabled = atStart;
			if (next && next.disabled !== atEnd)
				next.disabled = atEnd;
		};
	}

	/** Trace the projected circle of radius r with horizontal offset x and compression c. */
	function ellipse(ctx, x, r, c) {
		ctx.beginPath();
		ctx.ellipse(x, 0, Math.max(c * r, 1e-6), r, 0, 0, TAU);
	}
	/** Center-crop the image to a square without changing its aspect ratio. */
	function cover(ctx, img, radius) {
		const width = img.naturalWidth, height = img.naturalHeight;
		const size = Math.min(width, height);
		if (!size)
			return;
		ctx.drawImage(img, (width - size) / 2, (height - size) / 2, size, size, -radius, -radius, 2 * radius, 2 * radius);
	}
	/**
	 * Project the ring axis for both rendering backends.
	 * @param degrees Slide rotation in degrees.
	 * @param tilt Independent tilt in degrees for free rotation.
	 * @param axis Active gesture mode.
	 * @returns Bearing and twist in radians, normalized face offset and projected axis ratio.
	 */
	function orientation(degrees, tilt, axis) {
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
	function photo(ctx, img, c, q, r, scale) {
		// At the edge-on angle the openings no longer overlap and the side wall hides the photo.
		if (r * c <= Math.abs(q) || !img || !img.complete || !img.naturalWidth)
			return;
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

	/** Get the Canvas 2D context used for the final composite in both rendering modes. */
	function context2D(canvas) {
		const ctx = canvas.getContext('2d');
		if (!ctx)
			throw new Error('FrodoSlider requires a Canvas 2D context');
		return ctx;
	}
	/** Apply a sequence of gold palette stops to a gradient. */
	function paint(stops, gradient) {
		// Each stop pairs an offset with an index into the gold palette.
		for (const [at, color] of stops)
			gradient.addColorStop(at, GOLD[color]);
		return gradient;
	}
	/** Paint the halo, recessed stroke and bright core in order. */
	const ENGRAVING_LAYERS = [
		[4.6, 'rgba(255,77,0,.14)'],
		[2.4, 'rgba(255,93,0,.28)'],
		[1.32, '#a34a08'],
		[0.84, '#ffcd61'],
		[0.53, '#fffbd6'],
	];
	/**
	 * Draw the engraving on a rim or side wall in Canvas 2D.
	 * @param ctx Target drawing context.
	 * @param point Map arc position and stroke height to canvas coordinates.
	 * @param words Number of pattern repetitions.
	 * @param thickness Base stroke width.
	 * @param glow Intensity of the luminous strokes.
	 */
	function engrave(ctx, point, words, thickness, glow) {
		ctx.save();
		ctx.lineJoin = ctx.lineCap = 'round';
		const ink = new Path2D(), broad = new Path2D();
		for (let i = 0; i < words; i++) {
			const row = i % 3;
			// Each word spans twelve units. The x offset controls the pen angle.
			function pen(x, y) {
				return point((i + (x - y * 0.27) / 12) / words, y);
			}
			let x = 0;
			const move = (u, v) => ink.moveTo(...pen(x + u, v));
			const line = (u, v) => ink.lineTo(...pen(x + u, v));
			const curve = (a, b, c, d, e, f) => ink.bezierCurveTo(...pen(x + a, b), ...pen(x + c, d), ...pen(x + e, f));
			const stroke = (u, v, w) => {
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
				const top = high ? -0.86 : -0.28, bottom = low ? 0.96 : 0.32;
				move(-0.2, top + 0.15);
				curve(0.45, top - 0.24, 0.19, top + 0.09, 0.21, bottom);
				stroke(0.2, top + 0.14, bottom - 0.05);
				if (low)
					curve(0.34, 0.52, -0.65, 0.85, -0.91, 0.56);
				else
					line(0.38, 0.19);
				move(0.23, 0.05);
				if (id === 0 || id === 1) {
					curve(0.55, -0.56, 1.41, -0.35, 1.23, 0.12);
					curve(1.06, 0.5, 0.5, 0.29, 0.64, 0.04);
				}
				else if (id === 2) {
					curve(1.06, -0.83, 1.67, 0.24, 1.06, 0.36);
					curve(0.18, 0.5, 1.01, -0.16, 1.86, 0.27);
				}
				else {
					curve(0.6, -0.46, 0.86, -0.27, 0.83, 0.31);
					curve(0.98, -0.38, 1.44, -0.21, 1.36, 0.1);
					stroke(0.81, -0.12, 0.28);
				}
				if (id === 4 || id === 1) {
					move(0.56, -0.44);
					curve(1, -0.38, 1.28, -0.48, 1.2, -0.77);
				}
				else if (id === 2) {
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
			if (size < 1)
				thickness *= 1 + 0.14 * (glow - 1);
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
	function makeFace(doc, size, radius, inscription, glow) {
		const bitmap = doc.createElement('canvas');
		const pixels = (bitmap.width = bitmap.height = clamp(Math.ceil(size * 1.55), 768, 2048));
		const ctx = context2D(bitmap);
		ctx.scale(pixels / 2, pixels / 2);
		ctx.translate(1, 1);
		const width = 1 - radius;
		const stops = [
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
		function gloss(angle) {
			if (ctx.createConicGradient)
				return paint(stops, ctx.createConicGradient(angle, 0, 0));
			return paint(stops, ctx.createLinearGradient(-1, -0.4, 1, 0.4));
		}
		function hoop(start, end, paint) {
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
			engrave(ctx, (t, y) => {
				const angle = TAU * t;
				const r = radius + width * (0.5 - 0.315 * y);
				return [r * Math.sin(angle), -r * Math.cos(angle)];
			}, count, width * 0.053, glow);
		}
		return bitmap;
	}
	/** Trace a wall segment with two half-ellipses joined by straight edges. */
	function wallStrip(ctx, a, b, side, c, r, style) {
		const start = -Math.PI / 2, end = Math.PI / 2;
		ctx.beginPath();
		ctx.ellipse(a, 0, c * r, r, 0, start, end, side < 0);
		ctx.ellipse(b, 0, c * r, r, 0, end, start, side >= 0);
		ctx.closePath();
		ctx.fillStyle = style;
		ctx.fill();
	}
	/** Draw the side walls using the projected face offset q, compression c and inner radius r. */
	function walls(ctx, q, c, r, inscription, glow) {
		const side = q > 0 ? -1 : 1;
		const spectrum = [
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
			const band = (a, b, color) => wallStrip(ctx, q * a * sign, q * b * sign, side, c, 1, color);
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
			engrave(ctx, (t, y) => {
				const angle = (t - 0.5) * 2.92;
				return [c * side * Math.cos(angle) - y * h * 0.61, Math.sin(angle)];
			}, 3, 0.012, glow);
			ctx.restore();
		}
		// The inner surface of the far wall is visible through the front opening.
		ellipse(ctx, q, r, c);
		ctx.fillStyle = paint([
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
		], ctx.createLinearGradient(0, -r, 0, r));
		ctx.fill();
	}

	/**
	 * Draw the ornamental strokes on the WebGL texture. The pen angle determines stroke width along each cubic curve.
	 */
	function writeGlyphs(ctx, w, h) {
		ctx.save();
		ctx.scale(w / 2560, h / 160);
		ctx.fillStyle = '#fff';
		function pen(weight, x, y, ...path) {
			const back = [];
			ctx.beginPath();
			ctx.moveTo(x, y);
			for (let k = 0; k < path.length; k += 6) {
				const [u, v, a, b, c, d] = path.slice(k, k + 6);
				for (let j = 1; j <= 22; j++) {
					const t = j / 22, s = 1 - t;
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
				const y = back.pop();
				ctx.lineTo(back.pop(), y);
			}
			ctx.fill();
		}
		function dot(x, y) {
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
			}
			else if (i % 2) {
				pen(0.78, -12, 48, 48, -42, 97, 80, 185, 10);
				pen(0.72, 144, 133, 211, 81, 285, 194, 336, 81);
			}
			else {
				pen(0.71, 92, 42, 158, -32, 252, 83, 320, 13);
				pen(0.73, 4, 138, 56, 72, 108, 196, 202, 111);
			}
			for (let j = 0; j < word.length; j++) {
				if ('afh'.includes(word[j]))
					continue;
				const x = (j + 0.52) * advance;
				if (i === 2 || i === 3 || (j === 3 && i % 2 === 0) || (j === 2 && i % 2 === 1)) {
					dot(x - 4, 40);
					if ((i + j) % 2 === 0)
						dot(x + 10, 38);
				}
				else if ((i + j) % 3 === 0) {
					dot(x - 10, 39);
					dot(x + 1, 27);
					dot(x + 9, 40);
				}
				else if ((i + j) % 3 === 1) {
					pen(0.7, x - 17, 42, x + 7, 48, x + 10, 29, x + 17, 18);
				}
				else
					dot(x, 38);
			}
			ctx.restore();
		}
		ctx.restore();
	}
	/**
	 * Pack surface details into one texture. Red stores the engraving mask, green and blue encode two glow radii, and alpha stores polishing marks.
	 */
	function surfaceMaps(doc) {
		const layer = doc.createElement('canvas'), ink = doc.createElement('canvas');
		const w = (layer.width = ink.width = 4096), h = (layer.height = ink.height = 256);
		writeGlyphs(ink.getContext('2d'), w, h);
		const ctx = layer.getContext('2d', { willReadFrequently: true });
		const bytes = new Uint8Array(w * h * 4);
		for (let i = 0; i < 3; i++) {
			ctx.clearRect(0, 0, w, h);
			ctx.filter = ['none', 'blur(4px)', 'blur(17px)'][i];
			// Include adjacent copies to keep the blur continuous across tile edges.
			for (let x = -w; x <= w; x += w)
				ctx.drawImage(ink, x, 0);
			const a = ctx.getImageData(0, 0, w, h).data;
			for (let p = 0; p < a.length; p += 4)
				bytes[p + i] = a[p + 3];
		}
		// A fixed seed reproduces the same fine scratches after context restoration.
		let seed = 50151;
		const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
		for (let row = 0; row < h; row++) {
			const trail = (rnd() - 0.5) * (rnd() < 0.09 ? 83 : 27);
			let scratch = 0;
			for (let j = 0; j < w; j++) {
				if (rnd() < 0.004)
					scratch = (rnd() - 0.5) * 95;
				scratch *= 0.976;
				bytes[(row * w + j) * 4 + 3] = clamp(128 + trail + scratch + 110 * (rnd() - 0.5), 0, 255);
			}
		}
		return { w, h, bytes };
	}

	/**
	 * Trace half of the band cross section with four cubic curves, from the outer wall around the rim to the inner wall.
	 * @returns Radius, depth and two tangent components per sample for computing normals.
	 */
	function bandProfile() {
		const path = [[1, 0, 0, 1]];
		function arc(count, b, c, d, e, f, g) {
			const [x, y] = path[path.length - 1];
			for (let i = 1; i <= count; i++) {
				const t = i / count, s = 1 - t;
				const curve = (a, b, c, d) => s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
				const deriv = (a, b, c, d) => s * s * (b - a) + 2 * s * t * (c - b) + t * t * (d - c);
				path.push([curve(x, b, d, f), curve(y, c, e, g), deriv(x, b, d, f), deriv(y, c, e, g)]);
			}
		}
		arc(12, 1, 0.3, 0.959, 0.62, 0.842, 0.846);
		arc(12, 0.75, 1.024, 0.6, 1.072, 0.42, 1.072);
		arc(12, 0.21, 1.072, 0, 1.063, 0, 1);
		arc(6, 0, 0.7, -8e-3, 0.42, -8e-3, 0);
		return path;
	}
	/** Shared cross section used by the mesh and highlight calculations. */
	const PROFILE = bandProfile();
	/** Revolve the profile around the z axis and join adjacent slices with triangles. */
	function bandMesh() {
		const path = PROFILE;
		const slices = 256, stride = path.length * 2 - 1;
		// Mirror the profile without duplicating its central point.
		const profile = path
			.slice(1)
			.reverse()
			.map(([r, z, dr, dz]) => [r, -z, -dr, dz])
			.concat(path);
		const vertices = [], indices = [];
		// Coincident end slices use texture coordinates 0 and 1 to close the seam.
		for (let i = 0; i <= slices; i++) {
			const angle = (i * TAU) / slices;
			for (let j = 0; j < stride; j++) {
				vertices.push(Math.cos(angle), Math.sin(angle), ...profile[j], i / slices);
				if (i === slices || j === stride - 1)
					continue;
				const k = i * stride + j;
				indices.push(k, k + stride, k + 1, k + 1, k + stride, k + stride + 1);
			}
		}
		return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
	}
	/**
	 * Transport the local axes across frames so the engraving stays attached to the rotating metal.
	 */
	class BandFrame {
		x = [1, 0, 0];
		z = [0, 0, 1];
		/** Build a 3 by 3 matrix in column-major order for uniformMatrix3fv. */
		align(bearing, shift, compression) {
			const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
			const z = [Math.cos(bearing) * shift, -Math.sin(bearing) * shift, compression];
			// Use the closest equivalent axis to prevent texture flips as the ring turns edge-on.
			if (dot(z, this.z) < 0)
				for (let k = 0; k < 3; k++)
					z[k] = -z[k];
			const d = dot(this.x, z) / (1 + dot(this.z, z));
			const x = this.x.map((v, k) => v - d * (z[k] + this.z[k]));
			const len = Math.hypot(...x);
			for (let k = 0; k < 3; k++)
				x[k] /= len;
			const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
			this.x = x;
			this.z = z;
			return [...x, ...y, ...z];
		}
	}

	/**
	 * Scale the profile to the requested width and depth and derive normals from the scaled tangent.
	 */
	const VERTEX = `#version 300 es
	precision highp float;
	layout(location=0) in vec4 data;
	layout(location=1) in vec3 slope;
	uniform mat3 basis;
	uniform vec2 size;
	out vec3 localPos;
	out vec3 normal;
	out vec3 uv;
	void main() {
		float r = 1.0-(1.0-data.z)*size.x;
		localPos = vec3(data.xy*r, data.w*size.y);
		normal = normalize(vec3(data.xy*slope.y*size.y,-slope.x*size.x));
		vec3 p = basis * localPos;
		gl_Position=vec4(p.xy*0.96, -p.z*0.84,1.);
		uv=vec3(slope.z,data.z,data.w);
	}`;
	/** Cover the reflection map with one triangle and no vertex buffer. */
	const ENVIRONMENT_VERTEX = `#version 300 es
	out vec2 p;
	void main(){
		p=vec2((gl_VertexID==1)?3.:-1.,(gl_VertexID==2)?3.:-1.);
		gl_Position=vec4(p,0.,1.);
	}`;
	/** Generate an environment panorama when the WebGL resources are initialized. */
	const ENVIRONMENT = `#version 300 es
	precision highp float;
	in vec2 p;
	out vec4 pixel;
	float sq(float x) { return x*x; }
	float spot(vec3 d, vec3 center, float width, float height, float roll, float feather) {
		vec3 l=normalize(center);
		vec3 u=normalize(cross(l,vec3(0,1,0)));
		vec3 v=cross(l,u);
		vec2 p=vec2(dot(d,u),dot(d,v));
		p=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*p;
		vec2 diff=abs(p)-vec2(width,height);
		float edge=length(max(diff,vec2(0)))+min(0.,max(diff.x,diff.y));
		return smoothstep(-feather,feather,-edge)*smoothstep(.0,.45,dot(d,l));
	}

	// Fix the horizon, mountains and lights in world space while the reflected ray moves.
	vec3 studio(vec3 d) {
		float h=d.y+.092*d.x-.12*d.z;
		float m=.095*sin(11.*d.x+3.*d.z)+.058*cos(27.*d.z+4.*d.x)+.022*sin(56.*d.x-11.*d.z);
		float rim=h-.135-.61*m;
		float sky=smoothstep(-.032,.04,rim);
		float streak=0.5+.5*sin(37.*d.z-4.*d.x+8.*d.y);
		float sun=pow(max(0.,dot(d,normalize(vec3(-.69,.55,.49)))),80.);
		float horizon=exp(-sq((rim-.048)*8.));
		vec3 light=vec3(.014,.009,.006);
		light+=vec3(.18,.22,.33)*(sky*(.58+d.y*.4))*(.6+.42*d.z+.1*streak);
		light+=vec3(2.4,1.48,.81)*horizon*sky*(.57+.4*d.x+.072*streak);
		light+=vec3(1.2,.72,.35)*exp(-sq((h+.58-.16*d.x-.17*d.z)*6.));
		light+=vec3(.62,.44,.29)*exp(-sq((d.y+.90)*10.));
		light+=vec3(.27,.20,.14)*exp(-sq((h+.08+.065*m)*14.))*streak;
		// Narrow light sources create streaks beside the main highlight.
		light+=vec3(2.7,2.4,2.1)*spot(d,vec3(-.68,.65,.41),.45,.09,-.29,.048);
		light+=vec3(1.95,1.72,1.2)*spot(d,vec3(-.49,.89,.2),.53,.022,-.34,.04);
		light+=vec3(4.,3.4,2.1)*spot(d,vec3(.70,.17,.68),.044,.6,.24,.046);
		light+=vec3(1.66,1.41,1.22)*spot(d,vec3(-.82,-.26,.34),.092,.49,-.50,.075);
		light+=vec3(4.2,3.55,3.05)*spot(d,vec3(.38,-.75,-.53),.52,.04,.38,.037);
		light+=vec3(1.16,.9,.42)*spot(d,vec3(.3,.16,-1.),.61,.12,-.36,.16);
		light+=vec3(1.8,1.71,1.29)*spot(d,vec3(.28,.44,1.),.40,.065,-.14,.095);
		light+=vec3(2.12,1.29,.54)*spot(d,vec3(-.38,-.15,.85),.11,.12,-.15,.11);
		light+=vec3(.51,.32,.13)*spot(d,vec3(-.20,-.16,.91),.046,.34,-.15,.1);
		light+=vec3(15.,14.,11.)*sun;
		light+=vec3(19.,15.,12.)*pow(max(0.,dot(d,normalize(vec3(.34,-.53,.81)))),380.);
		light+=vec3(2.5,2.1,1.5)*spot(d,vec3(-.32,.42,-.8),.025,.35,.4,.066);
		light+=vec3(1.95,1.73,1.04)*spot(d,vec3(.06,-.24,.95),.038,.154,.82,.057);
		light+=vec3(.64,.46,.24)*exp(-sq((d.z+.28+.28*d.x)*18.))*smoothstep(-.4,.4,d.y);
		light+=vec3(.8,.57,.27)*exp(-sq((d.z-.68+.15*d.x)*18.))*smoothstep(-.6,.6,d.y);
		light+=vec3(19.,12.,6.)*pow(max(0.,dot(d,normalize(vec3(.83,-.47,.37)))),195.);
		return light;
	}

	void main(){
		float a=p.x*3.14159265, b=p.y*1.57079633;
		vec3 d=vec3(cos(b)*cos(a),sin(b),cos(b)*sin(a));
		// Encode logarithmic brightness in eight bits per channel.
		pixel=vec4(log2(1.+studio(d))*.2,1.);
	}`;
	/** Combine the gold surface, reflections and engraving in the fragment shader. */
	const FRAGMENT = `#version 300 es
	precision highp float;
	uniform mat3 basis;
	uniform vec2 size;
	// Gold reflectance at normal incidence and the tint of the engraving.
	const vec3 GOLD_F0 = vec3(.99, .53, .127);
	const vec3 FLAME = vec3(1., .197, .023);
	uniform vec2 letters;
	uniform sampler2D marks;
	in vec3 localPos;
	in vec3 normal;
	in vec3 uv;
	out vec4 pixel;

	float sq(float x) { return x*x; }
	uniform sampler2D sky;
	// Use coarser mip levels for faster ray variation, then decode linear brightness.
	vec3 studio(vec3 d) {
		vec2 uv=vec2(0.5+atan(d.z,d.x)*0.159154943,0.5+asin(clamp(d.y,-1.,1.))*.318309886);
		float lod=log2(max(length(dFdx(d)),length(dFdy(d)))*119.+1.2);
		return exp2(textureLod(sky,uv,lod).rgb*5.)-1.;
	}

	void main(){
		vec3 p=basis*localPos;
		vec3 view=normalize(vec3(-.095*p.xy,1.));
		vec3 raw=normalize(normal);
		vec3 radial=normalize(vec3(localPos.xy,0.));
		vec3 tangent=vec3(-radial.y,radial.x,0.);
		vec3 across=cross(raw,tangent);
		float r=uv.y, z=uv.z;
		float outer=smoothstep(.35,.8,r);
		float face=smoothstep(.71,.95,abs(basis[2].z));
		// Vary the pattern height with depth on the wall and radius on the face.
		float sideV=0.5+.77*z;
		float faceV=.5+(r-.46)*1.7;
		vec3 bandText=texture(marks,vec2(uv.x,clamp(sideV,.0,1.))).rgb;
		vec3 faceText=texture(marks,vec2(uv.x*2.,clamp(faceV,.0,1.))).rgb;
		vec3 ink=bandText*(1.-smoothstep(.65,.78,abs(z)))*mix(.135,.96,outer);
		ink+=faceText*.90*face*(1.-smoothstep(.26,.30,abs(r-.46)))*smoothstep(.84,1.03,abs(z));
		ink*=letters.x;
		// Perturb the local normal with fine polishing marks.
		float grain=texture(marks,vec2(uv.x*2.,z*1.6+r*.57)).a-.502;
		float grain2=texture(marks,vec2(uv.x*3.,z*.48+r*.44)).a-.502;
		float polish=texture(marks,vec2(uv.x,z*.51+r*.33),-0.8).a-.502;
		float ripple=.0033*sin(uv.x*125.664+10.*z)+.0045*sin(uv.x*81.681-3.*r);
		ripple+=.0023*cos(uv.x*263.89+15.*z);
		vec3 n=normalize(basis*(raw+across*(.062*grain+.059*grain2+ripple)+tangent*(.024*grain2)));
		float v=clamp(dot(n,view),0.,1.);
		vec3 ref=reflect(-view,n);
		vec3 source=studio(ref);

		float inside=1.-smoothstep(.015,.22,r);
		// The height of the second cylinder intersection determines whether the opposite wall is visible.
		vec3 dir=transpose(basis)*ref;
		float path=-2.*dot(localPos.xy,dir.xy)/max(.001,dot(dir.xy,dir.xy));
		vec3 hit=localPos+dir*max(0.,path);
		float other=inside*smoothstep(.02,.13,path)*(1.-smoothstep(.79,1.15,abs(hit.z)/size.y));
		source=mix(source,vec3(.59,.31,.095)*(1.+.62*sin(hit.x*13.+hit.y*5.)),other*.86);
		float ao=mix(1.,.31+.46*abs(z),inside);
		// Increase grazing reflections using the Schlick approximation.
		vec3 F=GOLD_F0+(1.-GOLD_F0)*pow(1.-v,5.);
		vec3 color=F*(source*ao+vec3(.009,.006,.003))*(1.+.49*grain+.28*grain2);
		color+=vec3(.012,.006,.001)*outer;
		// Darken recessed edges before adding the glow.
		color*=1.-clamp(ink.r*1.95+ink.g*1.7,0.,.98);
		color*=.89+.08*cos(r*24.+z*8.)+.16*v+.40*polish;
		// Keep the glow on the metal surface independent of scene lighting.
		float fire=(ink.r*4.7+ink.g*1.78+ink.b*.78)*letters.y;
		color+=FLAME*fire;
		// Lift green and blue toward white at the center of the brightest strokes.
		color+=vec3(.0,.49,.92)*sq(ink.r*letters.y);
		// Tone-map and gamma-correct the output.
		color=1.-exp(-color*vec3(1.23,1.14,1.04));
		color*=.61+.39*smoothstep(.0,.28,v);
		pixel=vec4(pow(max(color,vec3(0.)),vec3(.45455)),1.);
	}`;

	/**
	 * Find highlights where the profile normal bisects the view and light directions.
	 * @param ctx Target canvas context.
	 * @param frame Column-major basis of the ring.
	 * @param profile Cross-section samples and tangents.
	 * @param options Current band geometry and finish.
	 */
	function glints(ctx, frame, profile, options) {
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
			if (len < 0.06)
				continue;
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
					const position = (i) => (radius * radial[i]) / len + distance * axis[i];
					const energy = power * clamp((len - 0.06) * 6, 0, 1) * clamp(0.65 + position(2) * 0.75, 0.28, 1);
					ctx.save();
					ctx.translate(position(0), position(1));
					const glow = (rx, ry, angle, alpha, light) => {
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

	/**
	 * Share a WebGL surface per document. Photos stay on the 2D canvas and never become WebGL textures.
	 */
	const studios = new WeakMap();
	/** Compile and link the two stages of a WebGL program. */
	function programFor(gl, vertex, fragment) {
		const program = gl.createProgram();
		for (const [type, src] of [
			[gl.VERTEX_SHADER, vertex],
			[gl.FRAGMENT_SHADER, fragment],
		]) {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, src);
			gl.compileShader(shader);
			gl.attachShader(program, shader);
			// WebGL releases the shader after detachment.
			gl.deleteShader(shader);
		}
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			const error = gl
				.getAttachedShaders(program)
				.map(s => gl.getShaderInfoLog(s))
				.join(' ');
			gl.deleteProgram(program);
			throw new Error('FrodoSlider shader: ' + error);
		}
		gl.useProgram(program);
		return program;
	}
	/** Render the reflection map to a texture with a fullscreen triangle, then generate mipmaps. */
	function buildEnvironment(gl) {
		const bake = programFor(gl, ENVIRONMENT_VERTEX, ENVIRONMENT);
		gl.activeTexture(gl.TEXTURE1);
		const sky = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, sky);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		const fb = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sky, 0);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
			throw new Error('FrodoSlider: reflection buffer unavailable');
		gl.viewport(0, 0, 1024, 512);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.deleteFramebuffer(fb);
		gl.deleteProgram(bake);
		gl.generateMipmap(gl.TEXTURE_2D);
		gl.activeTexture(gl.TEXTURE0);
	}
	/** Mesh, shaders, textures and intermediate buffer shared by sliders in one document. */
	class MetalStudio {
		canvas;
		users = new Set();
		active = false;
		gl;
		locations;
		count;
		constructor(canvas, gl) {
			this.canvas = canvas;
			this.gl = gl;
			this.setup();
			// Fall back to Canvas 2D on loss. Rebuild resources and repaint all users on restoration.
			canvas.addEventListener('webglcontextlost', event => {
				event.preventDefault();
				this.active = false;
				this.redraw();
			});
			canvas.addEventListener('webglcontextrestored', () => {
				try {
					this.setup();
				}
				catch {
					this.active = false;
				}
				this.redraw();
			});
		}
		/** Ask each registered ring to repaint its cached pose. */
		redraw() {
			for (const ring of this.users)
				ring.refresh();
		}
		/** Initialize the mesh, uniforms and textures for a new or restored context. */
		setup() {
			const gl = this.gl;
			buildEnvironment(gl);
			const program = programFor(gl, VERTEX, FRAGMENT);
			gl.uniform1i(gl.getUniformLocation(program, 'sky'), 1);
			const uniform = (name) => gl.getUniformLocation(program, name);
			this.locations = {
				basis: uniform('basis'),
				size: uniform('size'),
				letters: uniform('letters'),
			};
			const { vertices, indices } = bandMesh();
			this.count = indices.length;
			gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
			gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
			// Each 28-byte vertex contains four geometry values and three tangent and texture values.
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
			gl.enableVertexAttribArray(1);
			gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
			gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
			const { w, h, bytes } = surfaceMaps(this.canvas.ownerDocument);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.generateMipmap(gl.TEXTURE_2D);
			const ext = gl.getExtension('EXT_texture_filter_anisotropic');
			if (ext)
				gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
			gl.enable(gl.DEPTH_TEST);
			gl.enable(gl.CULL_FACE);
			gl.clearColor(0, 0, 0, 0);
			gl.viewport(0, 0, this.canvas.width, this.canvas.height);
			this.active = !gl.isContextLost() && gl.getError() === gl.NO_ERROR;
		}
		/** Draw the band. Copy the result before another slider reuses the shared buffer. */
		draw(pixels, basis, options) {
			if (!this.active || this.gl.isContextLost())
				return null;
			const gl = this.gl, u = this.locations;
			if (pixels !== this.canvas.width || pixels !== this.canvas.height) {
				this.canvas.width = this.canvas.height = pixels;
				gl.viewport(0, 0, pixels, pixels);
			}
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.uniformMatrix3fv(u.basis, false, basis);
			gl.uniform2f(u.size, options.rim, options.depth);
			gl.uniform2f(u.letters, options.inscription ? 1 : 0, options.glow);
			gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
			return this.canvas;
		}
	}
	/** Get the shared rendering studio, or null when WebGL 2 is unavailable. */
	function getStudio(doc) {
		if (!studios.has(doc)) {
			let studio = null;
			try {
				const layer = doc.createElement('canvas');
				const gl = layer.getContext('webgl2', {
					alpha: true,
					antialias: true,
					depth: true,
					premultipliedAlpha: true,
					powerPreference: 'low-power',
				});
				if (gl && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096)
					studio = new MetalStudio(layer, gl);
			}
			catch (error) {
				doc.defaultView.console?.warn('FrodoSlider: Canvas 2D fallback', error);
			}
			// Cache failure to avoid repeated context creation attempts in the same document.
			studios.set(doc, studio);
		}
		return studios.get(doc) ?? null;
	}

	/** Maintain an independent pose, frame cache and visible canvas for each slider. */
	class Ring {
		canvas;
		ctx;
		radius;
		basis;
		studio;
		options;
		// Cache the fallback face separately from the last composite frame.
		face = null;
		last = null;
		cached = false;
		loaded = false;
		constructor(canvas, options) {
			this.canvas = canvas;
			this.ctx = context2D(canvas);
			this.options = options;
			this.radius = 1 - options.rim;
			this.basis = new BandFrame();
			this.studio = options.renderer === 'canvas2d' ? null : getStudio(canvas.ownerDocument);
			this.studio?.users.add(this);
		}
		/** Return the renderer that is currently available. */
		get renderer() {
			return this.studio?.active ? 'webgl2' : 'canvas2d';
		}
		/** Release this instance from the shared rendering studio. */
		release() {
			if (this.studio) {
				this.studio.users.delete(this);
				// Shrink the shared buffer only after the last user has left.
				if (!this.studio.users.size)
					this.studio.canvas.width = this.studio.canvas.height = 1;
			}
			this.last = null;
		}
		/** Repaint the last frame when the shared WebGL context is lost or restored. */
		refresh() {
			if (this.last) {
				this.cached = false;
				this.render(...this.last);
			}
		}
		/** Invalidate the engraving cache while preserving slide position and loaded images. */
		updateGlow(options) {
			this.options = options;
			this.face = null;
			this.cached = false;
		}
		/** Resize the backing store and invalidate cached geometry when dimensions change. */
		resize() {
			const el = this.canvas;
			const dpr = el.ownerDocument.defaultView?.devicePixelRatio || 1;
			// Bound the drawing buffer on high-density screens.
			const size = clamp(Math.round(el.clientWidth * Math.min(dpr, 2.5)), 1, 2400);
			if (el.width === size && el.height === size)
				return;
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
		render(degrees, tilt, img) {
			const ctx = this.ctx, size = this.canvas.width;
			// Image loading, resizing and the ready event may request identical frames.
			const loaded = !!(img?.complete && img.naturalWidth);
			if (this.cached &&
				this.last &&
				this.last[0] === degrees &&
				this.last[1] === tilt &&
				this.last[2] === img &&
				this.loaded === loaded)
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
			if (Math.abs(q) > 0.00001)
				walls(ctx, q, c, this.radius, inscription, glow);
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

	/**
	 * A photo slider that turns a golden ring around a stationary image.
	 * Each instance owns its canvas, controls, observers and autoplay timer.
	 *
	 * @example
	 * const slider = new FrodoSlider('#gallery', {
	 * 	slides: ['a.jpg', 'b.jpg'],
	 * 	arrows: true,
	 * 	dots: true,
	 * 	loop: false,
	 * });
	 * slider.next();
	 */
	class FrodoSlider {
		/** Frozen default settings shared by new instances. */
		static defaults = defaults;
		/** Square canvas created inside the host element. */
		canvas;
		/** Resolves with this instance once all image requests have settled, including failures. */
		ready;
		_settings;
		_host;
		_win;
		_saved;
		_slides;
		_images = [];
		_ring;
		_updateNav;
		// Event lifetime, visibility and playback state.
		_abort;
		_reducedMotion;
		_observer;
		_view;
		_timer;
		_playing;
		_onscreen = true;
		_hover = false;
		_loaded = false;
		_dead = false;
		// Keep absolute angles across full turns and wrap only public slide indices.
		_angle;
		_tilt = 0;
		_anchor;
		_visible;
		_pointer = null;
		_motionPath = null;
		_raf = null;
		_generation = 0;
		/**
		 * Create a slider from an image list or the images inside a container.
		 * @param target Host element or a CSS selector for its first match.
		 * @param options Optional settings. Omitted values come from FrodoSlider.defaults.
		 * @throws {TypeError} If the host, slide source or navigation flags are invalid.
		 * @throws {RangeError} If there are no slides or a setting is out of range.
		 */
		constructor(target, options) {
			const host = typeof target === 'string' ? document.querySelector(target) : target;
			if (!host || host.nodeType !== 1)
				throw new TypeError('FrodoSlider target was not found');
			const settings = normalize(options);
			this._settings = settings;
			this._slides = slidesFrom(host, settings.slides);
			const { startIndex } = settings;
			if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex >= this.length) {
				throw new RangeError('startIndex must identify a slide');
			}
			// Use the host window for iframe-safe events, image loading and timers.
			const doc = host.ownerDocument;
			const win = doc.defaultView;
			if (!win)
				throw new TypeError('FrodoSlider target must belong to a browser window');
			this._win = win;
			this._host = host;
			// Reuse the original nodes on teardown so their handlers survive.
			this._saved = Array.from(host.childNodes);
			this._abort = new win.AbortController();
			this._reducedMotion = win.matchMedia('(prefers-reduced-motion: reduce)');
			this._playing = Boolean(settings.autoplay && !this._reduced() && this.length > 1);
			this._anchor = this._visible = startIndex;
			this._angle = startIndex * HALF_TURN;
			this.canvas = this._createCanvas(doc);
			this._ring = new Ring(this.canvas, settings);
			host.replaceChildren(this.canvas);
			this._updateNav = mountNavigation(host, this._slides, settings, this, this._abort.signal);
			this._syncNavigation();
			this._listen();
			this._describe();
			this.resize();
			const loading = this._slides.map((slide, i) => this._load(slide, i));
			this.ready = Promise.all(loading).then(() => {
				if (!this._dead) {
					this._loaded = true;
					this._draw();
					this._schedule();
					this._emit('ready');
				}
				return this;
			});
		}
		/** Effective settings after normalization, including defaults. */
		get options() {
			return this._settings;
		}
		/** Active graphics backend, or null after destruction. */
		get renderer() {
			return this._ring?.renderer ?? null;
		}
		/** Zero-based index of the visible slide, wrapped into the slide list. */
		get index() {
			return mod(this._visible, this.length);
		}
		/** Accumulated rotation in degrees. Each slide spans half a turn. */
		get angle() {
			return this._angle;
		}
		/** Vertical tilt in degrees. Always zero for fixed axes. */
		get tilt() {
			return this._tilt;
		}
		/** Number of slides in the gallery. */
		get length() {
			return this._slides.length;
		}
		/** Whether autoplay is enabled. Hovering can suspend its timer temporarily. */
		get playing() {
			return this._playing;
		}
		/** Check the current motion preference unless the caller has opted out. */
		_reduced() {
			return this.options.respectReducedMotion && this._reducedMotion.matches;
		}
		/** Create a focusable drawing surface when keyboard input is enabled. */
		_createCanvas(doc) {
			const canvas = doc.createElement('canvas');
			const { axis, drag, keyboard } = this.options;
			canvas.className = 'frodo-slider';
			canvas.style.cssText =
				'display:block;width:100%;height:auto;aspect-ratio:1;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent';
			// Preserve native scrolling perpendicular to a fixed swipe direction.
			if (drag) {
				const touchActions = { free: 'pinch-zoom', y: 'pan-y pinch-zoom', x: 'pan-x pinch-zoom' };
				canvas.style.touchAction = touchActions[axis];
				canvas.style.cursor = 'grab';
			}
			else {
				canvas.style.touchAction = 'auto';
			}
			if (keyboard)
				canvas.tabIndex = 0;
			canvas.setAttribute('role', 'group');
			canvas.setAttribute('aria-roledescription', 'Карусель');
			return canvas;
		}
		/**
		 * Load one image and resolve on success, failure or teardown. A failed image leaves the other slides usable.
		 * @param slide Normalized image descriptor.
		 * @param index Position in the image cache.
		 */
		_load(slide, index) {
			return new Promise(resolve => {
				const img = new this._win.Image();
				this._images[index] = img;
				const signal = this._abort.signal;
				const finish = () => {
					img.onload = img.onerror = null;
					signal.removeEventListener('abort', finish);
					resolve();
					if (this._dead)
						return;
					if (!img.naturalWidth)
						this._emit('error', { index, src: slide.src });
					if (!this._dead && this.index === index)
						this._draw();
				};
				signal.addEventListener('abort', finish, { once: true });
				img.onload = img.onerror = finish;
				img.src = slide.src;
			});
		}
		/** Use one abort signal for every event listener owned by the instance. */
		_listen() {
			const { canvas, options } = this;
			const win = this._win;
			const listener = { signal: this._abort.signal };
			if (options.drag) {
				canvas.addEventListener('pointerdown', event => this._start(event), listener);
				canvas.addEventListener('pointermove', event => this._move(event), listener);
				for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
					canvas.addEventListener(type, event => this._end(event), listener);
				}
			}
			if (options.keyboard) {
				canvas.addEventListener('keydown', event => this._key(event), listener);
			}
			if (options.pauseOnHover) {
				canvas.addEventListener('pointerenter', event => {
					if (event.pointerType === 'mouse') {
						this._hover = true;
						this._schedule();
					}
				}, listener);
				canvas.addEventListener('pointerleave', () => {
					this._hover = false;
					this._schedule();
				}, listener);
			}
			this._host.ownerDocument.addEventListener('visibilitychange', () => this._schedule(), listener);
			this._reducedMotion.addEventListener('change', () => {
				if (this._reduced())
					this.pause();
			}, listener);
			win.addEventListener('resize', () => this.resize(), listener);
			if (win.ResizeObserver) {
				this._observer = new win.ResizeObserver(() => this.resize());
				this._observer.observe(canvas);
			}
			if (win.IntersectionObserver) {
				this._view = new win.IntersectionObserver(entries => {
					const last = entries.at(-1);
					if (last && last.isIntersecting !== this._onscreen) {
						this._onscreen = last.isIntersecting;
						this._schedule();
					}
				});
				this._view.observe(canvas);
			}
		}
		/** Translate canvas shortcuts into the same commands used by the controls. */
		_key(event) {
			if (event.altKey || event.ctrlKey || event.metaKey)
				return;
			const actions = {
				ArrowRight: () => this.next(),
				ArrowLeft: () => this.prev(),
				Home: () => this.goTo(0),
				End: () => this.goTo(this.length - 1),
				' ': () => (this.playing ? this.pause() : this.play()),
			};
			if (this.options.axis === 'x') {
				actions.ArrowUp = actions.ArrowLeft;
				actions.ArrowDown = actions.ArrowRight;
			}
			if (!Object.hasOwn(actions, event.key))
				return;
			event.preventDefault();
			actions[event.key]();
		}
		/** Dispatch a custom event on the host so consumers can subscribe before initialization. */
		_emit(type, extra) {
			if (this._dead)
				return;
			const detail = { slider: this, index: this.index, angle: this.angle, tilt: this.tilt, ...extra };
			this._host.dispatchEvent(new this._win.CustomEvent('frodo:' + type, { detail }));
		}
		/** Keep dot selection and physical end stops in sync for every input method. */
		_syncNavigation() {
			this._updateNav?.(this.index, this.angle <= 0, this.angle >= (this.length - 1) * HALF_TURN);
		}
		/** Expose the visible image and position without rendering an on-screen caption. */
		_describe() {
			const alt = this._slides[this.index].alt;
			const counter = this.index + 1 + ' / ' + this.length;
			this.canvas.setAttribute('aria-label', [this.options.label, alt, counter].filter(Boolean).join(', '));
		}
		/** Render the visible image with the current orientation. */
		_draw() {
			this._ring?.render(this.angle, this.tilt, this._images[this.index]);
		}
		/**
		 * Apply angles and publish slide changes before the rotation event.
		 * @param degrees Absolute turn angle in degrees.
		 * @param tilt Independent vertical tilt in degrees.
		 */
		_set(degrees, tilt = this.tilt) {
			const prev = this.index;
			// Vertical motion only affects the tilt in free mode.
			this._tilt = this.options.axis === 'free' ? tilt : 0;
			this._angle = this.options.loop ? degrees : clamp(degrees, 0, (this.length - 1) * HALF_TURN);
			// Track the last fully crossed boundary, including jumps over multiple slides.
			this._anchor += Math.trunc((this.angle - this._anchor * HALF_TURN) / HALF_TURN);
			const delta = this.angle - this._anchor * HALF_TURN;
			// Switch at the edge-on position in either direction, including reverse drags.
			this._visible = this._anchor + (Math.abs(delta) >= HALF_TURN / 2 ? Math.sign(delta) : 0);
			this._syncNavigation();
			this._draw();
			if (prev !== this.index) {
				this._describe();
				this._emit('change', { previous: prev });
			}
			this._emit('rotate');
		}
		/** Cancel scheduled work and invalidate pending gesture completions. */
		_stop() {
			this._win.clearTimeout(this._timer);
			if (this._raf !== null)
				this._win.cancelAnimationFrame(this._raf);
			this._raf = null;
			this._motionPath = null;
			this._generation++;
		}
		/** Count the autoplay interval from the end of a turn. Suspend it while hidden or interacting. */
		_schedule() {
			this._win.clearTimeout(this._timer);
			if (!this._playing || this._dead || !this._loaded || this._host.ownerDocument.hidden)
				return;
			if (this._hover || this._pointer || !this._onscreen || this._motionPath)
				return;
			if (!this.options.loop && this.angle >= (this.length - 1) * HALF_TURN) {
				this.pause();
				return;
			}
			this._timer = this._win.setTimeout(() => this.next(), this.options.interval);
		}
		/**
		 * Retarget a running turn without losing velocity or scheduling a second animation frame.
		 * @param turns Absolute destination in half-turns.
		 * @returns This slider.
		 */
		_to(turns) {
			if (this._dead)
				return this;
			this._release();
			const win = this._win;
			const target = this.options.loop ? turns : clamp(turns, 0, this.length - 1);
			const previous = this._motionPath;
			if (previous?.target === target)
				return this;
			win.clearTimeout(this._timer);
			this._generation++;
			const duration = this._reduced() ? 0 : this.options.duration;
			const path = createMotion(target, this.angle, this.tilt, duration, win.performance.now(), previous);
			this._motionPath = path;
			if (!path.ms) {
				if (this._raf !== null)
					win.cancelAnimationFrame(this._raf);
				this._animate(path.start);
			}
			else if (this._raf === null) {
				this._raf = win.requestAnimationFrame(this._animate);
			}
			return this;
		}
		/** Sample one animation frame and schedule the next frame or autoplay timer. */
		_animate = (time) => {
			this._raf = null;
			const path = this._motionPath;
			if (!path || this._dead)
				return;
			const frame = sampleMotion(path, time);
			this._set(frame.angle, frame.tilt);
			// A synchronous event listener may have replaced this path or destroyed the slider.
			if (path !== this._motionPath)
				return;
			if (!frame.done) {
				this._raf = this._win.requestAnimationFrame(this._animate);
			}
			else {
				this._motionPath = null;
				this._emit('settle');
				this._schedule();
			}
		};
		/** Read the horizontal or vertical pointer coordinate used for slide changes. */
		_coord(e) {
			return this.options.axis === 'x' ? e.clientY : e.clientX;
		}
		/** Capture the pointer so dragging can continue outside the canvas. */
		_start(e) {
			if (this._pointer || !e.isPrimary || e.button !== 0)
				return;
			this._stop();
			this.canvas.setPointerCapture(e.pointerId);
			this.canvas.style.cursor = 'grabbing';
			this._pointer = {
				id: e.pointerId,
				pos: this._coord(e),
				y: e.clientY,
				verticalDistance: 0,
				time: e.timeStamp,
				velocity: 0,
				distance: 0,
				scale: (HALF_TURN * this.options.sensitivity) / Math.max(1, this.canvas.getBoundingClientRect().width),
			};
			this._emit('dragstart');
		}
		/** Apply the current drag delta and estimate release velocity. */
		_move(e) {
			const p = this._pointer;
			if (!p || p.id !== e.pointerId)
				return;
			const pos = this._coord(e);
			const dx = p.pos - pos;
			const dy = this.options.axis === 'free' ? p.y - e.clientY : 0;
			p.verticalDistance += Math.abs(dy);
			p.y = e.clientY;
			// Smooth velocity samples and drop stale movement after a pause.
			const dt = Math.max(4, e.timeStamp - p.time);
			p.velocity = (dt > 90 ? 0 : p.velocity * 0.45) + (0.55 * dx) / dt;
			p.pos = pos;
			p.time = e.timeStamp;
			p.distance += Math.abs(dx);
			this._set(this.angle + dx * p.scale, this.tilt + dy * p.scale);
		}
		/** Drop pointer capture and restore the idle cursor. */
		_release() {
			const p = this._pointer;
			if (!p)
				return;
			this._pointer = null;
			if (this.canvas.hasPointerCapture(p.id))
				this.canvas.releasePointerCapture(p.id);
			this.canvas.style.cursor = 'grab';
		}
		/** Complete a pointer gesture and optionally snap to a slide. */
		_end(e) {
			const p = this._pointer;
			if (!p || p.id !== e.pointerId)
				return;
			this._release();
			const target = this._visible;
			// A dragend listener may start a new transition before the automatic snap.
			const token = this._generation;
			this._emit('dragend');
			if (this._dead || token !== this._generation)
				return;
			if (!this.options.snap) {
				this._schedule();
				return;
			}
			// A short flick can advance early. Ignore predominantly vertical free-mode gestures.
			const flick = e.type === 'pointerup' &&
				e.timeStamp - p.time < 90 &&
				p.distance >= 14 &&
				p.distance >= p.verticalDistance * 0.6 &&
				Math.abs(p.velocity) > 0.35;
			const offset = this.angle - this._anchor * HALF_TURN;
			const advance = flick &&
				target === this._anchor &&
				Math.abs(offset) > 12 &&
				Math.sign(p.velocity) === Math.sign(offset);
			this._to(advance ? target + Math.sign(offset) : target);
		}
		/**
		 * Advance the current destination by one slide, even during a turn.
		 * @returns This slider for chaining.
		 */
		next() {
			return this._to((this._motionPath?.target ?? this._visible) + 1);
		}
		/**
		 * Move the destination back by one slide while preserving angular velocity.
		 * @returns This slider for chaining.
		 */
		prev() {
			return this._to((this._motionPath?.target ?? this._visible) - 1);
		}
		/**
		 * Turn to a slide using the shortest route when looping.
		 * @param index Zero-based integer. Values wrap in loop mode and are clamped otherwise.
		 * @returns This slider for chaining.
		 * @throws {TypeError} If the index is not a safe integer.
		 */
		goTo(index) {
			if (!Number.isSafeInteger(index))
				throw new TypeError('index must be an integer');
			if (!this.options.loop)
				return this._to(index);
			let delta = mod(index - this.index, this.length);
			if (delta > this.length / 2)
				delta -= this.length;
			return this._to(this._visible + delta);
		}
		/**
		 * Cancel the active transition and immediately apply the supplied angles.
		 * @param degrees Signed change in slide angle. One slide spans 180 degrees.
		 * @param tiltDegrees Additional tilt in free mode, in degrees. Defaults to zero.
		 * @returns This slider for chaining.
		 * @throws {TypeError} If either angle is not finite.
		 */
		rotateBy(degrees, tiltDegrees = 0) {
			if (!Number.isFinite(degrees) || !Number.isFinite(tiltDegrees))
				throw new TypeError('angles must be finite');
			if (this._dead)
				return this;
			this._release();
			this._stop();
			this._set(this.angle + degrees, this.tilt + tiltDegrees);
			this._schedule();
			return this;
		}
		/**
		 * Redraw the engraving without reloading images or resetting the current angle.
		 * @param value Glow intensity from 0 to 2, inclusive.
		 * @returns This slider for chaining.
		 * @throws {RangeError} If the intensity is outside the supported range.
		 */
		setGlow(value) {
			if (this._dead || this.options.glow === value)
				return this;
			if (!Number.isFinite(value) || value < 0 || value > 2)
				throw new RangeError('glow must be between 0 and 2');
			this._settings = Object.freeze({ ...this.options, glow: value });
			this._ring?.updateGlow(this.options);
			this._draw();
			return this;
		}
		/**
		 * Start automatic playback. An explicit call can opt in even with reduced motion enabled.
		 * @returns This slider for chaining.
		 */
		play() {
			if (this._dead || this.playing || this.length < 2)
				return this;
			this._playing = true;
			this._emit('play');
			this._schedule();
			return this;
		}
		/**
		 * Cancel the autoplay timer and let the current turn finish.
		 * @returns This slider for chaining.
		 */
		pause() {
			if (this._dead || !this.playing)
				return this;
			this._playing = false;
			this._win.clearTimeout(this._timer);
			this._emit('pause');
			return this;
		}
		/**
		 * Measure the canvas again and redraw at the current pixel density.
		 * @returns This slider for chaining.
		 */
		resize() {
			if (this._dead)
				return this;
			this._ring?.resize();
			this._draw();
			return this;
		}
		/**
		 * Stop playback, remove controls and listeners, release graphics resources and restore the original nodes.
		 * @returns This slider. Repeated calls have no effect.
		 */
		destroy() {
			if (this._dead)
				return this;
			this._dead = true;
			this._playing = false;
			this._stop();
			this._release();
			this._abort.abort();
			this._updateNav = null;
			this._observer?.disconnect();
			this._view?.disconnect();
			if (this.canvas.parentNode === this._host)
				this.canvas.replaceWith(...this._saved);
			this._images.length = 0;
			this._ring?.release();
			this._ring = null;
			this.canvas.width = this.canvas.height = 1;
			return this;
		}
	}

	return FrodoSlider;

}));
//# sourceMappingURL=FrodoSlider.js.map
