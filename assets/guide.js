/*!
 * FrodoSlider.js 1.0 — интерактивный справочник.
 * Для самой анимации этот файл не нужен.
 */
(function () {
	'use strict';
	const { icon, highlight, copyButton } = window.demoUI;
	const guide = document.querySelector('.guide');
	const sidebar = guide.querySelector('aside');
	const tree = sidebar.querySelector('.guide-tree');
	const navigation = tree.querySelector('nav');
	const links = Array.from(navigation.querySelectorAll('a'));
	const sections = links.map(a => document.getElementById(a.hash.slice(1)));
	const toggle = sidebar.querySelector('.guide-toggle');
	const search = sidebar.querySelector('input');
	const results = tree.querySelector('#found');
	const hits = results.querySelector('.hits');
	const mobile = matchMedia('(max-width: 900px)');

	// Разметку из примеров выводим как текст. Даже тег script в примере
	// остаётся обычным фрагментом кода, который можно скопировать.
	function colorHTML(node, source) {
		const tokens = /(<\/?[\w-]+|[\w-]+(?==)|"[^"\n]*"|'[^'\n]*'|>)/g;
		node.textContent = '';
		source.split(tokens).forEach((value, i) => {
			if (!(i % 2)) return node.append(value);
			const span = document.createElement('span');
			span.className = /^['"]/.test(value) ? 'string' : /^[<>]/.test(value) ? 'tag' : 'attr';
			span.textContent = value;
			node.append(span);
		});
	}

	for (const code of guide.querySelectorAll('pre code')) {
		const text = code.textContent;
		const pre = code.parentElement;
		const box = document.createElement('div');
		box.className = 'snippet';
		const lang = text.trim().startsWith('<') ? 'HTML' : pre.dataset.caption === 'CSS' || text.trim().startsWith('.') ? 'CSS' : 'JavaScript';
		const header = document.createElement('header');
		const caption = pre.dataset.caption || lang;
		header.append(caption);
		// Длинный фрагмент кода можно прокрутить с клавиатуры.
		pre.tabIndex = 0;
		pre.setAttribute('aria-label', caption);
		const copy = document.createElement('button');
		copy.type = 'button';
		copy.setAttribute('aria-label', 'Копировать код из блока «' + caption + '»');
		copy.setAttribute('aria-live', 'polite');
		copy.innerHTML = '<i data-icon>' + icon('copy') + '</i>Копировать';
		header.append(copy);
		pre.replaceWith(box);
		box.append(header, pre);
		if (lang === 'HTML') colorHTML(code, text);
		else highlight(code, text);
		// При копировании берём код для выбранного режима вращения.
		copyButton(copy, () => code.textContent);
	}

	// При смене оси сохраняем текущий снимок. Навигацию создаёт сам слайдер.
	const sample = guide.querySelector('#live-ring');
	const source = guide.querySelector('#live-html code');
	const template = source.textContent;
	const choices = guide.querySelectorAll('.sample-picker [data-axis]');
	const hint = guide.querySelector('#gesture-hint');
	const instructions = {
		y: 'Потяните влево, чтобы открыть следующий кадр, вправо — предыдущий.',
		free: 'Листайте кадры по горизонтали. Движение вверх и вниз наклоняет кольцо.',
		x: 'Потяните вверх, чтобы открыть следующий кадр, вниз — предыдущий.',
	};
	const slides = [
		{ src: 'assets/images/1.jpg', alt: 'Вершина на закате' },
		{ src: 'assets/images/2.jpg', alt: 'Горное озеро' },
		{ src: 'assets/images/3.jpg', alt: 'Песчаные дюны' },
	];
	let slider;
	function showSample(button) {
		const axis = button.dataset.axis;
		if (slider?.options.axis === axis) return;
		const startIndex = slider?.index ?? 0;
		slider?.destroy();
		slider = new FrodoSlider(sample, { axis, startIndex, slides });
		choices.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
		hint.textContent = instructions[axis];
		colorHTML(source, template.replace("axis: 'y'", "axis: '" + axis + "'"));
	}
	choices.forEach(button => button.addEventListener('click', () => showSample(button)));
	showSample(choices[0]);

	// У заголовков и строк API есть стабильные якоря. Поиск работает
	// в локальном HTML без загрузки отдельного индекса по сети.
	const index = [];
	const plain = value =>
		value
			.toLocaleLowerCase('ru')
			.replace(/ё/g, 'е')
			.replace(/[\s-]+/g, '');
	function record(node, title, group, extra = '') {
		// В запрос можно вставить как имя метода, так и заголовок из оглавления.
		const normalized = title.replace(/\s+/g, ' ').trim();
		index.push({
			node,
			title: normalized,
			group,
			name: plain(normalized),
			words: plain(normalized + ' ' + extra),
		});
	}
	for (const section of sections) {
		const heading = section.firstElementChild;
		const group = heading.textContent;
		record(section, group, 'Раздел', section.id + ' ' + (section.dataset.search || ''));
		let subtitle = '';
		for (const node of section.querySelectorAll(':scope > h3, tbody tr, :scope > details')) {
			if (node.tagName === 'H3') {
				subtitle = node.textContent;
				if (node.id) record(node, subtitle, group, node.id);
			} else if (node.tagName === 'DETAILS') {
				if (!node.id) node.id = 'question-' + (index.length + 1);
				record(node, node.firstElementChild.textContent, group, node.textContent);
			} else {
				// Если в одной строке указаны несколько файлов, разделяем имена и в выдаче.
				const cell = node.cells[0];
				const files = Array.from(cell.querySelectorAll('code'));
				const name = files.length > 1 ? files.map(item => item.textContent).join(', ') : cell.textContent;
				const alias = node.id.startsWith('state-') || node.id.startsWith('method-') ? 'slider.' + name : '';
				if (!node.id) node.id = section.id + '-row-' + (index.length + 1);
				record(node, name, group, node.textContent + ' ' + alias + ' ' + subtitle);
			}
		}
		const anchor = document.createElement('a');
		anchor.className = 'permalink';
		anchor.href = '#' + section.id;
		anchor.textContent = '#';
		anchor.setAttribute('aria-label', 'Ссылка на раздел «' + group + '»');
		heading.append(anchor);
	}

	// Выдача не прячет текст документа. Попадания по имени опции
	// показываем выше случайных совпадений в описаниях других опций.
	function find() {
		const q = plain(search.value.trim());
		navigation.hidden = !!q;
		results.hidden = !q;
		hits.replaceChildren();
		tree.scrollTop = 0;
		if (!q) return;
		if (mobile.matches) expand(true);
		const score = item => (item.name === q ? 3 : item.name.startsWith(q) ? 2 : item.name.includes(q) ? 1 : 0);
		const matches = index.filter(item => item.words.includes(q)).sort((a, b) => score(b) - score(a));
		results.querySelector('[role=status]').textContent = matches.length
			? 'Найдено совпадений — ' + matches.length
			: 'Нет совпадений. Попробуйте «свечение» или «autoplay».';
		for (const item of matches) {
			const hit = document.createElement('a');
			hit.href = '#' + item.node.id;
			hit.textContent = item.title;
			const label = document.createElement('small');
			label.textContent = item.group;
			hit.append(label);
			hits.append(hit);
		}
	}

	function expand(open) {
		sidebar.classList.toggle('expanded', open);
		toggle.setAttribute('aria-expanded', String(open));
	}
	function reset() {
		search.value = '';
		find();
		expand(false);
	}
	toggle.addEventListener('click', () => {
		if (search.value) {
			reset();
			expand(true);
		} else expand(!sidebar.classList.contains('expanded'));
		revealActive();
	});
	search.addEventListener('input', find);
	search.addEventListener('focus', () => {
		if (search.value) find();
	});
	search.addEventListener('keydown', event => {
		if (event.key === 'Enter' && hits.firstElementChild) {
			event.preventDefault();
			hits.firstElementChild.click();
		}
		if (event.key === 'ArrowDown' && hits.firstElementChild) {
			event.preventDefault();
			hits.firstElementChild.focus();
		}
	});

	let marked;
	function mark(node) {
		if (marked) marked.classList.remove('match');
		marked = node;
		if (node.tagName === 'DETAILS') node.open = true;
		if (!node.matches('.chapter')) node.classList.add('match');
	}
	tree.addEventListener('click', event => {
		const link = event.target.closest('a');
		if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
		const node = document.getElementById(link.hash.slice(1));
		if (!node) return;
		mark(node);
		search.blur();
		// Сохраняем ссылку в DOM, пока браузер не выполнит переход к якорю.
		if (search.value)
			setTimeout(() => {
				reset();
				revealActive();
			}, 0);
		else expand(false);
	});
	document.addEventListener('click', event => {
		if (!sidebar.contains(event.target) && mobile.matches) expand(false);
	});
	document.addEventListener('keydown', event => {
		if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === '/' && !event.target.matches('input, textarea, select, [contenteditable]')) {
			event.preventDefault();
			search.focus();
			search.select();
		} else if (event.key === 'Escape' && sidebar.contains(document.activeElement)) {
			reset();
			if (mobile.matches) toggle.focus();
			else search.focus();
			revealActive();
		}
	});

	// Меняем пункт меню лишь при переходе границы раздела. Корректируем
	// прокрутку только левой колонки, не затрагивая положение страницы.
	let active;
	function revealActive() {
		if (navigation.hidden || !tree.clientHeight || active == null) return;
		const box = links[active].getBoundingClientRect();
		const area = tree.getBoundingClientRect();
		if (box.top < area.top) tree.scrollTop -= area.top - box.top + 44;
		else if (box.bottom > area.bottom) tree.scrollTop += box.bottom - area.bottom + 18;
	}
	let pending = false;
	function sync() {
		pending = false;
		const offset =
			parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + (mobile.matches ? 100 : 32);
		let next = sections.reduce((last, el, i) => (el.getBoundingClientRect().top <= offset ? i : last), 0);
		if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) next = sections.length - 1;
		if (active === next) return;
		links.forEach((link, i) => {
			if (i === next) link.setAttribute('aria-current', 'location');
			else link.removeAttribute('aria-current');
		});
		active = next;
		revealActive();
	}
	function schedule() {
		if (!pending) {
			pending = true;
			requestAnimationFrame(sync);
		}
	}
	function markHash() {
		const target = document.getElementById(location.hash.slice(1));
		if (target && guide.contains(target)) mark(target);
		else if (marked) marked.classList.remove('match');
	}
	markHash();
	addEventListener('hashchange', markHash);
	sync();
	addEventListener('scroll', schedule, { passive: true });
	addEventListener('resize', schedule);
	addEventListener('load', schedule);
})();
