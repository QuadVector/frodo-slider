import type API from './api';

/** Public configuration accepted by the constructor. */
export type Options = API.Options;
/** Immutable settings with all default values applied. */
export type Settings = Readonly<Required<Options>>;
/** Normalized image source and accessible description. */
export interface Photo {
	src: string;
	alt: string;
}

/** Defaults for a new instance. Both controls appear below galleries with multiple slides. */
export const defaults: Settings = Object.freeze({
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
export const GOLD: string[] = [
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
export function normalize(options?: Options): Settings {
	// Ignore unknown keys in saved configurations.
	const o = { ...defaults };
	for (const key of Object.keys(defaults) as (keyof Options)[]) {
		const value = options?.[key];
		if (value !== undefined) Object.assign(o, { [key]: value });
	}
	const valid = (value: number, min: number, max: number) =>
		Number.isFinite(value) && value >= min && value <= max;
	if (typeof o.arrows !== 'boolean' || typeof o.dots !== 'boolean')
		throw new TypeError('arrows and dots must be booleans');
	if (!['free', 'x', 'y'].includes(o.axis)) throw new RangeError('axis must be free, x or y');
	if (!['auto', 'canvas2d'].includes(o.renderer)) throw new RangeError('Invalid renderer');
	if (!valid(o.glow, 0, 2)) throw new RangeError('glow must be between 0 and 2');
	if (!valid(o.rim, 0.05, 0.32) || !valid(o.depth, 0.04, 0.28))
		throw new RangeError('Invalid rim or depth');
	if (!valid(o.duration, 0, 60000) || !valid(o.interval, 1, 2147483647))
		throw new RangeError('Invalid timing');
	if (!valid(o.sensitivity, 0.05, 12)) throw new RangeError('Invalid sensitivity');
	return Object.freeze(o);
}

/**
 * Read a slide list or fall back to the images in the host.
 * @param host Container with optional image elements.
 * @param input Explicit list of slide sources.
 * @returns Normalized image descriptors in display order.
 */
export function slidesFrom(host: HTMLElement, input: Options['slides']): Photo[] {
	if (typeof input === 'string') throw new TypeError('slides must be a list of images');
	const raw = input == null ? Array.from(host.querySelectorAll('img')) : Array.from(input);
	if (!raw.length) throw new RangeError('FrodoSlider needs at least one image');
	return raw.map(item => {
		const { src, alt } = typeof item === 'string' ? { src: item } : item || {};
		if (typeof src !== 'string' || !src.trim()) throw new TypeError('Invalid slide src');
		return { src, alt: String(alt || '') };
	});
}
