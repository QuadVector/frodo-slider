import { HALF_TURN, mod, clamp } from './math';
import { defaults, normalize, slidesFrom, type Options, type Settings, type Photo } from './options';
import { createMotion, sampleMotion, type Motion } from './motion';
import { mountNavigation } from './navigation';
import { Ring } from './render/Ring';

/** Pointer state for one drag. Positions use CSS pixels and scale uses degrees per pixel. */
interface Drag {
	id: number;
	pos: number;
	y: number;
	verticalDistance: number;
	time: number;
	velocity: number;
	distance: number;
	scale: number;
}

/** Event names emitted with the frodo: prefix. */
type SliderEvent =
	| 'ready'
	| 'error'
	| 'change'
	| 'rotate'
	| 'settle'
	| 'play'
	| 'pause'
	| 'dragstart'
	| 'dragend';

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
export class FrodoSlider {
	/** Frozen default settings shared by new instances. */
	static readonly defaults = defaults;
	/** Square canvas created inside the host element. */
	readonly canvas: HTMLCanvasElement;
	/** Resolves with this instance once all image requests have settled, including failures. */
	readonly ready: Promise<this>;

	private _settings: Settings;
	private readonly _host: HTMLElement;
	private readonly _win: Window & typeof globalThis;
	private readonly _saved: ChildNode[];
	private readonly _slides: Photo[];
	private readonly _images: HTMLImageElement[] = [];
	private _ring: Ring | null;
	private _updateNav: ReturnType<typeof mountNavigation>;

	// Event lifetime, visibility and playback state.
	private readonly _abort: AbortController;
	private readonly _reducedMotion: MediaQueryList;
	private _observer?: ResizeObserver;
	private _view?: IntersectionObserver;
	private _timer?: number;
	private _playing: boolean;
	private _onscreen = true;
	private _hover = false;
	private _loaded = false;
	private _dead = false;

	// Keep absolute angles across full turns and wrap only public slide indices.
	private _angle: number;
	private _tilt = 0;
	private _anchor: number;
	private _visible: number;
	private _pointer: Drag | null = null;
	private _motionPath: Motion | null = null;
	private _raf: number | null = null;
	private _generation = 0;

	/**
	 * Create a slider from an image list or the images inside a container.
	 * @param target Host element or a CSS selector for its first match.
	 * @param options Optional settings. Omitted values come from FrodoSlider.defaults.
	 * @throws {TypeError} If the host, slide source or navigation flags are invalid.
	 * @throws {RangeError} If there are no slides or a setting is out of range.
	 */
	constructor(target: string | HTMLElement, options?: Options) {
		const host = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
		if (!host || host.nodeType !== 1) throw new TypeError('FrodoSlider target was not found');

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
		if (!win) throw new TypeError('FrodoSlider target must belong to a browser window');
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
	get options(): Settings {
		return this._settings;
	}

	/** Active graphics backend, or null after destruction. */
	get renderer(): 'webgl2' | 'canvas2d' | null {
		return this._ring?.renderer ?? null;
	}

	/** Zero-based index of the visible slide, wrapped into the slide list. */
	get index(): number {
		return mod(this._visible, this.length);
	}

	/** Accumulated rotation in degrees. Each slide spans half a turn. */
	get angle(): number {
		return this._angle;
	}

	/** Vertical tilt in degrees. Always zero for fixed axes. */
	get tilt(): number {
		return this._tilt;
	}

	/** Number of slides in the gallery. */
	get length(): number {
		return this._slides.length;
	}

	/** Whether autoplay is enabled. Hovering can suspend its timer temporarily. */
	get playing(): boolean {
		return this._playing;
	}

	/** Check the current motion preference unless the caller has opted out. */
	private _reduced(): boolean {
		return this.options.respectReducedMotion && this._reducedMotion.matches;
	}

	/** Create a focusable drawing surface when keyboard input is enabled. */
	private _createCanvas(doc: Document): HTMLCanvasElement {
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
		} else {
			canvas.style.touchAction = 'auto';
		}
		if (keyboard) canvas.tabIndex = 0;
		canvas.setAttribute('role', 'group');
		canvas.setAttribute('aria-roledescription', 'Карусель');
		return canvas;
	}

	/**
	 * Load one image and resolve on success, failure or teardown. A failed image leaves the other slides usable.
	 * @param slide Normalized image descriptor.
	 * @param index Position in the image cache.
	 */
	private _load(slide: Photo, index: number): Promise<void> {
		return new Promise(resolve => {
			const img = new this._win.Image();
			this._images[index] = img;
			const signal = this._abort.signal;
			const finish = () => {
				img.onload = img.onerror = null;
				signal.removeEventListener('abort', finish);
				resolve();
				if (this._dead) return;
				if (!img.naturalWidth) this._emit('error', { index, src: slide.src });
				if (!this._dead && this.index === index) this._draw();
			};
			signal.addEventListener('abort', finish, { once: true });
			img.onload = img.onerror = finish;
			img.src = slide.src;
		});
	}

	/** Use one abort signal for every event listener owned by the instance. */
	private _listen(): void {
		const { canvas, options } = this;
		const win = this._win;
		const listener = { signal: this._abort.signal };
		if (options.drag) {
			canvas.addEventListener('pointerdown', event => this._start(event), listener);
			canvas.addEventListener('pointermove', event => this._move(event), listener);
			for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
				canvas.addEventListener(type, event => this._end(event), listener);
			}
		}
		if (options.keyboard) {
			canvas.addEventListener('keydown', event => this._key(event), listener);
		}
		if (options.pauseOnHover) {
			canvas.addEventListener(
				'pointerenter',
				event => {
					if (event.pointerType === 'mouse') {
						this._hover = true;
						this._schedule();
					}
				},
				listener
			);
			canvas.addEventListener(
				'pointerleave',
				() => {
					this._hover = false;
					this._schedule();
				},
				listener
			);
		}
		this._host.ownerDocument.addEventListener('visibilitychange', () => this._schedule(), listener);
		this._reducedMotion.addEventListener(
			'change',
			() => {
				if (this._reduced()) this.pause();
			},
			listener
		);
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
	private _key(event: KeyboardEvent): void {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const actions: Record<string, () => void> = {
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
		if (!Object.hasOwn(actions, event.key)) return;
		event.preventDefault();
		actions[event.key]();
	}

	/** Dispatch a custom event on the host so consumers can subscribe before initialization. */
	private _emit(type: SliderEvent, extra?: { previous: number } | { index: number; src: string }): void {
		if (this._dead) return;
		const detail = { slider: this, index: this.index, angle: this.angle, tilt: this.tilt, ...extra };
		this._host.dispatchEvent(new this._win.CustomEvent('frodo:' + type, { detail }));
	}

	/** Keep dot selection and physical end stops in sync for every input method. */
	private _syncNavigation(): void {
		this._updateNav?.(this.index, this.angle <= 0, this.angle >= (this.length - 1) * HALF_TURN);
	}

	/** Expose the visible image and position without rendering an on-screen caption. */
	private _describe(): void {
		const alt = this._slides[this.index].alt;
		const counter = this.index + 1 + ' / ' + this.length;
		this.canvas.setAttribute('aria-label', [this.options.label, alt, counter].filter(Boolean).join(', '));
	}

	/** Render the visible image with the current orientation. */
	private _draw(): void {
		this._ring?.render(this.angle, this.tilt, this._images[this.index]);
	}

	/**
	 * Apply angles and publish slide changes before the rotation event.
	 * @param degrees Absolute turn angle in degrees.
	 * @param tilt Independent vertical tilt in degrees.
	 */
	private _set(degrees: number, tilt = this.tilt): void {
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
	private _stop(): void {
		this._win.clearTimeout(this._timer);
		if (this._raf !== null) this._win.cancelAnimationFrame(this._raf);
		this._raf = null;
		this._motionPath = null;
		this._generation++;
	}

	/** Count the autoplay interval from the end of a turn. Suspend it while hidden or interacting. */
	private _schedule(): void {
		this._win.clearTimeout(this._timer);
		if (!this._playing || this._dead || !this._loaded || this._host.ownerDocument.hidden) return;
		if (this._hover || this._pointer || !this._onscreen || this._motionPath) return;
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
	private _to(turns: number): this {
		if (this._dead) return this;
		this._release();
		const win = this._win;
		const target = this.options.loop ? turns : clamp(turns, 0, this.length - 1);
		const previous = this._motionPath;
		if (previous?.target === target) return this;
		win.clearTimeout(this._timer);
		this._generation++;

		const duration = this._reduced() ? 0 : this.options.duration;
		const path = createMotion(target, this.angle, this.tilt, duration, win.performance.now(), previous);
		this._motionPath = path;
		if (!path.ms) {
			if (this._raf !== null) win.cancelAnimationFrame(this._raf);
			this._animate(path.start);
		} else if (this._raf === null) {
			this._raf = win.requestAnimationFrame(this._animate);
		}
		return this;
	}

	/** Sample one animation frame and schedule the next frame or autoplay timer. */
	private readonly _animate = (time: number): void => {
		this._raf = null;
		const path = this._motionPath;
		if (!path || this._dead) return;
		const frame = sampleMotion(path, time);
		this._set(frame.angle, frame.tilt);
		// A synchronous event listener may have replaced this path or destroyed the slider.
		if (path !== this._motionPath) return;
		if (!frame.done) {
			this._raf = this._win.requestAnimationFrame(this._animate);
		} else {
			this._motionPath = null;
			this._emit('settle');
			this._schedule();
		}
	};

	/** Read the horizontal or vertical pointer coordinate used for slide changes. */
	private _coord(e: PointerEvent): number {
		return this.options.axis === 'x' ? e.clientY : e.clientX;
	}

	/** Capture the pointer so dragging can continue outside the canvas. */
	private _start(e: PointerEvent): void {
		if (this._pointer || !e.isPrimary || e.button !== 0) return;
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
			scale:
				(HALF_TURN * this.options.sensitivity) / Math.max(1, this.canvas.getBoundingClientRect().width),
		};
		this._emit('dragstart');
	}

	/** Apply the current drag delta and estimate release velocity. */
	private _move(e: PointerEvent): void {
		const p = this._pointer;
		if (!p || p.id !== e.pointerId) return;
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
	private _release(): void {
		const p = this._pointer;
		if (!p) return;
		this._pointer = null;
		if (this.canvas.hasPointerCapture(p.id)) this.canvas.releasePointerCapture(p.id);
		this.canvas.style.cursor = 'grab';
	}

	/** Complete a pointer gesture and optionally snap to a slide. */
	private _end(e: PointerEvent): void {
		const p = this._pointer;
		if (!p || p.id !== e.pointerId) return;
		this._release();
		const target = this._visible;
		// A dragend listener may start a new transition before the automatic snap.
		const token = this._generation;
		this._emit('dragend');
		if (this._dead || token !== this._generation) return;
		if (!this.options.snap) {
			this._schedule();
			return;
		}
		// A short flick can advance early. Ignore predominantly vertical free-mode gestures.
		const flick =
			e.type === 'pointerup' &&
			e.timeStamp - p.time < 90 &&
			p.distance >= 14 &&
			p.distance >= p.verticalDistance * 0.6 &&
			Math.abs(p.velocity) > 0.35;
		const offset = this.angle - this._anchor * HALF_TURN;
		const advance =
			flick &&
			target === this._anchor &&
			Math.abs(offset) > 12 &&
			Math.sign(p.velocity) === Math.sign(offset);
		this._to(advance ? target + Math.sign(offset) : target);
	}

	/**
	 * Advance the current destination by one slide, even during a turn.
	 * @returns This slider for chaining.
	 */
	next(): this {
		return this._to((this._motionPath?.target ?? this._visible) + 1);
	}

	/**
	 * Move the destination back by one slide while preserving angular velocity.
	 * @returns This slider for chaining.
	 */
	prev(): this {
		return this._to((this._motionPath?.target ?? this._visible) - 1);
	}

	/**
	 * Turn to a slide using the shortest route when looping.
	 * @param index Zero-based integer. Values wrap in loop mode and are clamped otherwise.
	 * @returns This slider for chaining.
	 * @throws {TypeError} If the index is not a safe integer.
	 */
	goTo(index: number): this {
		if (!Number.isSafeInteger(index)) throw new TypeError('index must be an integer');
		if (!this.options.loop) return this._to(index);
		let delta = mod(index - this.index, this.length);
		if (delta > this.length / 2) delta -= this.length;
		return this._to(this._visible + delta);
	}

	/**
	 * Cancel the active transition and immediately apply the supplied angles.
	 * @param degrees Signed change in slide angle. One slide spans 180 degrees.
	 * @param tiltDegrees Additional tilt in free mode, in degrees. Defaults to zero.
	 * @returns This slider for chaining.
	 * @throws {TypeError} If either angle is not finite.
	 */
	rotateBy(degrees: number, tiltDegrees = 0): this {
		if (!Number.isFinite(degrees) || !Number.isFinite(tiltDegrees))
			throw new TypeError('angles must be finite');
		if (this._dead) return this;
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
	setGlow(value: number): this {
		if (this._dead || this.options.glow === value) return this;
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
	play(): this {
		if (this._dead || this.playing || this.length < 2) return this;
		this._playing = true;
		this._emit('play');
		this._schedule();
		return this;
	}

	/**
	 * Cancel the autoplay timer and let the current turn finish.
	 * @returns This slider for chaining.
	 */
	pause(): this {
		if (this._dead || !this.playing) return this;
		this._playing = false;
		this._win.clearTimeout(this._timer);
		this._emit('pause');
		return this;
	}

	/**
	 * Measure the canvas again and redraw at the current pixel density.
	 * @returns This slider for chaining.
	 */
	resize(): this {
		if (this._dead) return this;
		this._ring?.resize();
		this._draw();
		return this;
	}

	/**
	 * Stop playback, remove controls and listeners, release graphics resources and restore the original nodes.
	 * @returns This slider. Repeated calls have no effect.
	 */
	destroy(): this {
		if (this._dead) return this;
		this._dead = true;
		this._playing = false;
		this._stop();
		this._release();
		this._abort.abort();
		this._updateNav = null;
		this._observer?.disconnect();
		this._view?.disconnect();
		if (this.canvas.parentNode === this._host) this.canvas.replaceWith(...this._saved);
		this._images.length = 0;
		this._ring?.release();
		this._ring = null;
		this.canvas.width = this.canvas.height = 1;
		return this;
	}
}

export default FrodoSlider;
