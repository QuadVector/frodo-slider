/**
 * Код для вкладок конструктора. Скрипту в готовом проекте этот файл не нужен.
 * Все варианты используют одни и те же параметры и разметку примера.
 */
(() => {
	'use strict';

	const extras = {
		manual: `<label for="angle">Угол поворота</label>
<input type="range" id="angle" min="0" max="180" value="0">
<output for="angle" id="degrees"></output>`,
	};

	function attribute(text) {
		return String(text).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
	}

	function markup(id, slides) {
		const images = slides.map(
			({ src, alt }) =>
				`\t<img src="${attribute(src)}" alt="${attribute(alt || '')}" style="width: 100%">`
		);
		return ['<div id="gallery" style="max-width: 520px">', ...images, '</div>', extras[id]]
			.filter(Boolean)
			.join('\n');
	}

	/** Для TypeScript указываем типы полей и элементов из HTML-вкладки. */
	function script(id, options, language) {
		const ts = language === 'ts';
		const lines = [];
		const type = name => (ts ? ': ' + name : '');
		const element = (name, tag = 'HTMLElement') =>
			ts ? `document.querySelector<${tag}>('#${name}')!` : `document.querySelector('#${name}')`;

		if (ts || language === 'esm') lines.push("import FrodoSlider from './dist/FrodoSlider.mjs';", '');

		// В настройках только ключи из формы. Экранируем '<' даже внутри
		// строковых значений, чтобы они не могли закрыть тег script в HTML.
		const config = JSON.stringify(options, null, '\t')
			.replace(/^\t"(\w+)":/gm, '\t$1:')
			.replaceAll('<', '\\u003c');
		const hasOptions = config !== '{}';
		const free = options.axis === 'free';
		if (hasOptions) lines.push(`const options${type('FrodoSlider.Options')} = ${config};`, '');

		const declaration = id === 'manual' || free ? 'const slider = ' : '';
		lines.push(`${declaration}new FrodoSlider('#gallery'${hasOptions ? ', options' : ''});`);
		if (free) lines.push('slider.rotateBy(0, 28);');

		if (id === 'manual') {
			lines.push(`
const range = ${element('angle', 'HTMLInputElement')};
const degrees = ${element('degrees', 'HTMLOutputElement')};
function showAngle() {
	range.value = String(Math.round(slider.angle));
	degrees.value = range.value + '°';
}
${element('gallery')}.addEventListener('frodo:rotate', showAngle);
range.oninput = () => {
	slider.pause().rotateBy(range.valueAsNumber - slider.angle);
};
showAngle();`);
		}

		return lines.join('\n');
	}

	/** Получаем текст для подсветки и для кнопки «Копировать» из одного источника. */
	window.frodoSnippet = ({ id, options, slides, language }) => {
		if (language === 'json') return JSON.stringify(options, null, '\t');
		const code = script(id, options, language);
		if (language !== 'html') return code;
		return [
			markup(id, slides),
			'',
			'<script src="dist/FrodoSlider.min.js"></script>',
			'<script>',
			code.replace(/^(.+)$/gm, '\t$1'),
			'</script>',
		].join('\n');
	};
})();
