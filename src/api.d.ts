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
declare class FrodoSlider {
	/**
	 * Create a slider from an image list or the images inside a container.
	 * @param target Host element or a CSS selector for its first match.
	 * @param options Optional settings. Omitted values come from FrodoSlider.defaults.
	 * @throws {TypeError} If the host, slide source or navigation flags are invalid.
	 * @throws {RangeError} If there are no slides or a setting is out of range.
	 */
	constructor(target: string | HTMLElement, options?: FrodoSlider.Options);
	/** Frozen default settings shared by new instances. */
	static readonly defaults: Readonly<Required<FrodoSlider.Options>>;
	/** Effective settings after normalization, including defaults. */
	readonly options: Readonly<Required<FrodoSlider.Options>>;
	/** Active graphics backend, or null after destruction. */
	readonly renderer: 'webgl2' | 'canvas2d' | null;
	/** Square canvas created inside the host element. */
	readonly canvas: HTMLCanvasElement;
	/** Resolves with this instance once all image requests have settled, including failures. */
	readonly ready: Promise<this>;
	/** Zero-based index of the visible slide, wrapped into the slide list. */
	readonly index: number;
	/** Accumulated rotation in degrees. Each slide spans half a turn. */
	readonly angle: number;
	/** Vertical tilt in degrees. Always zero for fixed axes. */
	readonly tilt: number;
	/** Number of slides in the gallery. */
	readonly length: number;
	/** Whether autoplay is enabled. Hovering can suspend its timer temporarily. */
	readonly playing: boolean;
	/**
	 * Advance the current destination by one slide, even during a turn.
	 * @returns This slider for chaining.
	 */
	next(): this;
	/**
	 * Move the destination back by one slide while preserving angular velocity.
	 * @returns This slider for chaining.
	 */
	prev(): this;
	/**
	 * Turn to a slide using the shortest route when looping.
	 * @param index Zero-based integer. Values wrap in loop mode and are clamped otherwise.
	 * @returns This slider for chaining.
	 * @throws {TypeError} If the index is not a safe integer.
	 */
	goTo(index: number): this;
	/**
	 * Cancel the active transition and immediately apply the supplied angles.
	 * @param degrees Signed change in slide angle. One slide spans 180 degrees.
	 * @param tiltDegrees Additional tilt in free mode, in degrees. Defaults to zero.
	 * @returns This slider for chaining.
	 * @throws {TypeError} If either angle is not finite.
	 */
	rotateBy(degrees: number, tiltDegrees?: number): this;
	/**
	 * Redraw the engraving without reloading images or resetting the current angle.
	 * @param value Glow intensity from 0 to 2, inclusive.
	 * @returns This slider for chaining.
	 * @throws {RangeError} If the intensity is outside the supported range.
	 */
	setGlow(value: number): this;
	/**
	 * Start automatic playback. An explicit call can opt in even with reduced motion enabled.
	 * @returns This slider for chaining.
	 */
	play(): this;
	/**
	 * Cancel the autoplay timer and let the current turn finish.
	 * @returns This slider for chaining.
	 */
	pause(): this;
	/**
	 * Measure the canvas again and redraw at the current pixel density.
	 * @returns This slider for chaining.
	 */
	resize(): this;
	/**
	 * Stop playback, remove controls and listeners, release graphics resources and restore the original nodes.
	 * @returns This slider. Repeated calls have no effect.
	 */
	destroy(): this;
}
declare namespace FrodoSlider {
	/** Image source with optional alternative text for assistive technology. */
	type Slide = string | { src: string; alt?: string };
	/**
	 * Per-instance configuration. Both navigation controls can be toggled independently.
	 * @example
	 * const options: FrodoSlider.Options = { arrows: false, dots: true };
	 */
	interface Options {
		/**
		 * Image URLs or descriptors. With null, read the images inside the host.
		 * @default null
		 */
		slides?: ArrayLike<Slide> | Iterable<Slide> | null;
		/**
		 * Zero-based index of the initial slide.
		 * @default 0
		 */
		startIndex?: number;
		/**
		 * Allow movement between the last and first slides. When disabled, autoplay stops at the end.
		 * @default true
		 */
		loop?: boolean;
		/**
		 * Show previous and next buttons below the canvas for two or more slides.
		 * @default true
		 */
		arrows?: boolean;
		/**
		 * Show one clickable dot per slide below the canvas for two or more slides.
		 * @default true
		 */
		dots?: boolean;
		/**
		 * Use 'y' for horizontal swipes, 'x' for vertical swipes or 'free' for horizontal swipes with independent tilt.
		 * @default 'y'
		 */
		axis?: 'free' | 'x' | 'y';
		/**
		 * Enable dragging with a mouse, pen or touch screen.
		 * @default true
		 */
		drag?: boolean;
		/**
		 * Drag multiplier from 0.05 to 12. At 1, dragging one canvas width advances one slide.
		 * @default 1
		 */
		sensitivity?: number;
		/**
		 * Finish the turn at a slide boundary after releasing the pointer.
		 * @default true
		 */
		snap?: boolean;
		/**
		 * Handle arrow keys, Home, End and Space while the canvas has focus.
		 * @default true
		 */
		keyboard?: boolean;
		/**
		 * Start playback after loading, subject to the reduced motion preference.
		 * @default false
		 */
		autoplay?: boolean;
		/**
		 * Delay in milliseconds between a completed turn and the next automatic turn.
		 * @default 4000
		 */
		interval?: number;
		/**
		 * Duration of a single turn in milliseconds. Use zero for instant transitions.
		 * @default 1000
		 */
		duration?: number;
		/**
		 * Suspend the autoplay timer while the mouse is over the canvas.
		 * @default true
		 */
		pauseOnHover?: boolean;
		/**
		 * Skip transitions and initial autoplay when the system requests reduced motion.
		 * @default true
		 */
		respectReducedMotion?: boolean;
		/**
		 * Band width as a fraction of the outer radius, from 0.05 to 0.32.
		 * @default 0.12
		 */
		rim?: number;
		/**
		 * Half the band depth as a fraction of the outer radius, from 0.04 to 0.28.
		 * @default 0.14
		 */
		depth?: number;
		/**
		 * Draw the ornamental engraving on the band.
		 * @default true
		 */
		inscription?: boolean;
		/**
		 * Engraving glow intensity, from 0 to 2.
		 * @default 1
		 */
		glow?: number;
		/**
		 * Select WebGL 2 with Canvas 2D fallback, or force 'canvas2d'.
		 * @default 'auto'
		 */
		renderer?: 'auto' | 'canvas2d';
		/**
		 * Accessible name of the gallery and its navigation group.
		 * @default 'Фотогалерея'
		 */
		label?: string;
	}
	/** Payload delivered as event.detail on the host element. */
	interface EventDetail {
		/** Instance that dispatched the event. */
		slider: FrodoSlider;
		/** Visible slide index, or the failed image index for frodo:error. */
		index: number;
		/** Accumulated rotation in degrees. */
		angle: number;
		/** Current vertical tilt in degrees. */
		tilt: number;
	}
}
declare global {
	interface HTMLElementEventMap {
		'frodo:change': CustomEvent<FrodoSlider.EventDetail & { previous: number }>;
		'frodo:rotate': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:settle': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:ready': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:play': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:pause': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:dragstart': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:dragend': CustomEvent<FrodoSlider.EventDetail>;
		'frodo:error': CustomEvent<FrodoSlider.EventDetail & { src: string }>;
	}
}
export as namespace FrodoSlider;
export = FrodoSlider;
