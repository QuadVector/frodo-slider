(function () {
	'use strict';
	// Все страницы используют одинаковые линейные SVG-иконки. Цвет
	// наследуется от кнопки, название действия остаётся в тексте или aria-label.
	const paths = {
		right: 'M4 12h16m-7-7 7 7-7 7',
		left: 'M20 12H4m7-7-7 7 7 7',
		down: 'M12 3v18m-6-6 6 6 6-6',
		menu: 'M3 8h18M3 16h18',
		close: 'M5 5l14 14M5 19 19 5',
		check: 'M4 13l5 5L20 6',
		download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
		book: 'M12 6C9 4.2 5 4 2 5v14c3-1 7-.8 10 1 3-1.8 7-2 10-1V5c-3-1-7-.8-10 1zm0 0v14',
		sliders:
			'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0m7 10a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0',
		circle: 'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0',
		diamond: 'M12 2l10 10-10 10L2 12z',
		blinds: 'M4 4v16M9.3 4v16M14.7 4v16M20 4v16',
		copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
		play: 'M7 4l13 8-13 8z',
		reset: 'M3 4v6h6M3 10a9 9 0 1 1 2.6 8',
		code: 'M7 6l-6 6 6 6m10-12 6 6-6 6M14 4l-4 16',
	};
	function icon(name) {
		return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
	}
	document.querySelectorAll('[data-icon]').forEach(n => (n.innerHTML = icon(n.dataset.icon)));
	const menu = document.querySelector('.menu'),
		nav = document.getElementById('navigation');
	// Возвращаем фокус кнопке меню после Escape, чтобы клавиатурная
	// навигация не продолжалась с самого начала страницы.
	function toggle(open) {
		menu.setAttribute('aria-expanded', open);
		menu.setAttribute('aria-label', open ? 'Закрыть меню' : 'Меню');
		menu.querySelector('i').innerHTML = icon(open ? 'close' : 'menu');
		nav.classList.toggle('open', open);
	}
	menu.addEventListener('click', () => {
		const open = !nav.classList.contains('open');
		toggle(open);
		if (open) nav.querySelector('a').focus({ preventScroll: true });
	});
	document.addEventListener('focusin', e => {
		if (nav.classList.contains('open') && !nav.contains(e.target) && !menu.contains(e.target))
			toggle(false);
	});
	document.addEventListener('click', e => {
		if (!e.composedPath().includes(menu) && nav.classList.contains('open')) toggle(false);
	});
	document.addEventListener('keydown', e => {
		if (e.key === 'Escape' && nav.classList.contains('open')) {
			toggle(false);
			menu.focus();
		}
	});

	// Подсветка создаёт текстовые узлы. HTML из примера не исполняется.
	function highlight(node, text) {
		node.textContent = '';
		const pattern =
			/("[^"\n]*"|'[^'\n]*'|\b(?:const|let|function|true|false|return|null|import|from|export|default|new|await|async)\b|-?\b\d+(?:\.\d+)?\b)/g;
		text.split(pattern).forEach((value, i) => {
			if (!(i % 2)) return node.append(value);
			const span = document.createElement('span');
			span.className = /^['"]/.test(value) ? 'string' : /^[-\d]/.test(value) ? 'number' : 'keyword';
			span.textContent = value;
			node.append(span);
		});
	}
	// В локальном файле или iframe Clipboard API может быть недоступен.
	// В этом случае временно выделяем текст для старой команды copy.
	function copyButton(btn, getText, afterReset) {
		let timer;
		const label = btn.innerHTML;
		const originalName = btn.getAttribute('aria-label');
		btn.addEventListener('click', async () => {
			const text = getText();
			let success = false;
			try {
				await navigator.clipboard.writeText(text);
				success = true;
			} catch (_) {
				const input = Object.assign(document.createElement('textarea'), { value: text });
				input.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
				document.body.append(input);
				input.select();
				try {
					success = document.execCommand('copy');
				} catch (_) {}
				input.remove();
				btn.focus({ preventScroll: true });
			}
			clearTimeout(timer);
			btn.innerHTML = success
				? '<i data-icon>' + icon('check') + '</i>Скопировано'
				: 'Выделите код вручную';
			if (originalName) btn.setAttribute('aria-label', btn.textContent);
			timer = setTimeout(() => {
				btn.innerHTML = label;
				if (originalName) btn.setAttribute('aria-label', originalName);
				if (afterReset) afterReset();
			}, 1900);
		});
	}
	window.demoUI = { icon, highlight, copyButton };
})();
