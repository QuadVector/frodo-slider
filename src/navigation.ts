import type { Photo, Settings } from './options';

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

const sheets = new WeakMap<Node, { element: HTMLStyleElement; users: number }>();

/** Share a single sheet within each document or shadow root until the last slider is removed. */
function useStyles(host: HTMLElement): () => void {
	const doc = host.ownerDocument;
	const root = host.getRootNode();
	const parent = root.nodeType === 11 && 'host' in root ? (root as ShadowRoot) : doc.head;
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

/** Receives commands from the navigation buttons of a single slider. */
interface Commands {
	prev(): void;
	next(): void;
	goTo(index: number): void;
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
export function mountNavigation(
	host: HTMLElement,
	slides: readonly Photo[],
	options: Settings,
	commands: Commands,
	signal: AbortSignal
) {
	if (slides.length < 2 || (!options.arrows && !options.dots)) return null;

	const doc = host.ownerDocument;
	const nav = doc.createElement('div');
	nav.className = 'frodo-slider__nav';
	nav.setAttribute('role', 'group');
	nav.setAttribute('aria-label', options.label);
	const releaseStyles = useStyles(host);

	function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
		const el = doc.createElement('button');
		el.type = 'button';
		el.className = className;
		el.setAttribute('aria-label', label);
		el.addEventListener('click', onClick, { signal });
		return el;
	}

	function arrow(forward: boolean): HTMLButtonElement {
		const el = button(
			'frodo-slider__arrow frodo-slider__' + (forward ? 'next' : 'prev'),
			forward ? 'Следующий кадр' : 'Предыдущий кадр',
			() => forward ? commands.next() : commands.prev()
		);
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
	const dots: HTMLButtonElement[] = [];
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
	return (index: number, atStart: boolean, atEnd: boolean): void => {
		if (current !== index) {
			dots[current]?.removeAttribute('aria-current');
			dots[index]?.setAttribute('aria-current', 'true');
			current = index;
		}
		if (options.loop) return;
		if (prev && prev.disabled !== atStart) prev.disabled = atStart;
		if (next && next.disabled !== atEnd) next.disabled = atEnd;
	};
}
