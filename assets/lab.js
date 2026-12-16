/** Конструктор примеров. Этот файл не нужен для подключения слайдера на сайте. */
(() => {
	'use strict';
	const $ = selector => document.querySelector(selector);
	const { highlight, copyButton } = window.demoUI;
	const host = $('#preview');
	const controls = $('form');
	const timeline = $('#time');
	const labels = ['Огненная вершина', 'Горное озеро', 'Пески заката', 'Северное сияние', 'Скогафосс'];
	const photos = labels.map((alt, i) => ({ src: 'assets/images/' + (i + 1) + '.jpg', alt }));

	// Идентификаторы служат и адресами примеров, и ключами для генератора кода.
	// Храним только настройки, отличающиеся от FrodoSlider.defaults.
	const examples = {
		minimal: {
			group: 'Вращение',
			title: 'Быстрый старт',
			description:
				'Потяните кольцо влево или вправо. После каждого поворота на 180° откроется следующий снимок.',
			settings: {},
		},
		free: {
			group: 'Вращение',
			title: 'Свободное вращение',
			description:
				'Двигайте кольцо вверх и вниз, чтобы изменить наклон. Для смены фотографии потяните в сторону.',
			settings: { axis: 'free' },
		},
		vertical: {
			group: 'Вращение',
			title: 'По вертикали',
			description: 'Проведите вверх, чтобы открыть следующий кадр. Движение вниз возвращает предыдущий.',
			settings: { axis: 'x', startIndex: 1 },
		},
		manual: {
			group: 'Вращение',
			title: 'Точный угол',
			description:
				'Остановите ползунок на 90°. В этом положении золотой обод полностью скрывает обе фотографии.',
			settings: { loop: false, snap: false },
		},
		controls: {
			group: 'Галерея',
			title: 'Стрелки и точки',
			description: 'Стрелки листают снимки по порядку. Точки открывают нужный кадр сразу. Оба элемента можно отключить по отдельности.',
			settings: { arrows: true, dots: true },
		},
		autoplay: {
			group: 'Галерея',
			title: 'Автопоказ',
			description:
				'Снимки сменяются автоматически. Чтобы остановить или продолжить показ, выберите кольцо клавишей Tab и нажмите пробел.',
			settings: { autoplay: true, pauseOnHover: false, interval: 2500, startIndex: 3 },
		},
		bounds: {
			group: 'Галерея',
			title: 'Без зацикливания',
			description:
				'На первом снимке отключена стрелка «Назад», на последнем — «Вперёд». Включите «Зациклить» и сравните.',
			settings: { loop: false },
		},
		plain: {
			group: 'Настройка',
			title: 'Без гравировки',
			description:
				'У гладкого золотого обода хорошо видны отражения. Попробуйте изменить его ширину и глубину.',
			settings: { inscription: false, rim: 0.09, depth: 0.18, startIndex: 4 },
		},
	};

	let currentId;
	let slides = photos;
	const saved = new Map();

	// У каждого поля одно описание для создания формы и проверки импортированного JSON.
	const groups = {
		Навигация: [
			['arrows', 'Стрелки'],
			['dots', 'Точки'],
		],
		Кольцо: [
			['inscription', 'Гравировка'],
			['glow', 'Свечение', [0, 2, 0.05]],
			['rim', 'Ширина обода', [0.05, 0.32, 0.01]],
			['depth', 'Глубина', [0.04, 0.28, 0.01]],
		],
		Вращение: [
			['axis', 'Жест', { y: 'По горизонтали', free: 'Во все стороны', x: 'По вертикали' }],
			['drag', 'Мышь и касание'],
			['sensitivity', 'Чувствительность', [0.05, 12, 0.05]],
			['snap', 'Доворот после жеста'],
			['duration', 'Время переворота', [0, 5000, 50]],
		],
		'Автопоказ и порядок': [
			['autoplay', 'Автопоказ'],
			['interval', 'Пауза между кадрами', [500, 15000, 100]],
			['pauseOnHover', 'Пауза при наведении'],
			['loop', 'Зациклить'],
			['startIndex', 'Первый кадр', [0, slides.length - 1, 1]],
		],
		Дополнительно: [
			['keyboard', 'Управление с клавиатуры'],
			['respectReducedMotion', 'Учитывать настройки движения в ОС'],
			['renderer', 'Отрисовка', { auto: 'Авто', canvas2d: 'Canvas 2D' }],
		],
	};
	const fields = new Map();
	const status = $('#preset-status');
	let slider;
	let code = '';
	let language = 'html';

	function format(key, value) {
		switch (key) {
			case 'glow':
			case 'rim':
			case 'depth':
				return Math.round(value * 100) + '%';
			case 'sensitivity':
				return value.toLocaleString('ru') + '×';
			case 'startIndex':
				return value + 1 + ' / ' + slides.length;
			case 'duration':
			case 'interval':
				return (value / 1000).toLocaleString('ru') + ' с';
		}
	}

	for (const [title, rows] of Object.entries(groups)) {
		const section = document.createElement('details');
		section.dataset.section = title;
		const heading = document.createElement('summary');
		heading.textContent = title;
		section.append(heading);
		controls.append(section);
		for (const [key, label, rule] of rows) {
			const row = document.createElement('label');
			row.className = 'field';
			row.htmlFor = 'opt-' + key;
			row.append(label);
			const isRange = Array.isArray(rule);
			const input = document.createElement(!rule || isRange ? 'input' : 'select');
			input.id = row.htmlFor;
			input.name = key;
			input.setAttribute('aria-label', label);
			let output;
			if (isRange) {
				input.type = 'range';
				[input.min, input.max, input.step] = rule;
				output = document.createElement('output');
				output.htmlFor.add(input.id);
				row.append(output);
			} else if (rule) {
				for (const [value, name] of Object.entries(rule)) input.add(new Option(name, value));
			} else input.type = 'checkbox';
			fields.set(key, { input, output, label });
			section.append(row);
			row.append(input);
		}
	}

	function read() {
		const values = {};
		for (const [key, { input, output }] of fields) {
			const value =
				input.type === 'checkbox'
					? input.checked
					: input.type === 'range'
						? input.valueAsNumber
						: input.value;
			values[key] = value;
			if (output) {
				output.value = format(key, value);
				input.setAttribute('aria-valuetext', output.value);
			}
		}
		fields.get('glow').input.disabled = !values.inscription;
		fields.get('snap').input.disabled = fields.get('sensitivity').input.disabled = !values.drag;
		// Только два снимка без цикла дают ползунку однозначный диапазон 0…180°.
		fields.get('loop').input.disabled = currentId === 'manual';
		fields.get('startIndex').input.disabled = slides.length === 1;
		return values;
	}

	// В примере навигации показываем оба параметра даже при стандартных значениях.
	function changed(values) {
		return Object.fromEntries(Object.entries(values).filter(([key, value]) =>
			value !== FrodoSlider.defaults[key] ||
			(currentId === 'controls' && (key === 'arrows' || key === 'dots'))
		));
	}

	function showCode(values) {
		const options = changed(values);
		saved.set(currentId, options);
		code = window.frodoSnippet({
			id: currentId,
			options,
			slides,
			language,
		});
		highlight($('.snippet code'), code);
		$('#code-hint').textContent = {
			html: 'Сохраните HTML рядом с папками dist и assets. Для своих фотографий замените src и alt.',
			js: 'Возьмите разметку из вкладки HTML и подключите dist/FrodoSlider.min.js перед этим кодом.',
			esm: 'Скопируйте разметку галереи из HTML без тегов script и импортируйте модуль.',
			ts: 'Возьмите разметку из вкладки HTML без скриптов. Сохраните этот код в файле .ts рядом с папкой dist.',
			json: 'Вернуть эти настройки в конструктор можно кнопкой «Открыть JSON».',
		}[language];
	}

	function showPosition() {
		if (currentId !== 'manual') return;
		const value = Math.round(slider.angle);
		timeline.value = value;
		$('#angle').value = value + '°';
		timeline.setAttribute('aria-valuetext', value + '°');
	}

	function render(values, index = values.startIndex) {
		slider?.destroy();
		slider = new FrodoSlider(host, { ...values, startIndex: index, slides });
		// Небольшой наклон показывает глубину обода. Угол перелистывания при этом не меняется.
		if (values.axis === 'free') slider.rotateBy(0, 28);
		showPosition();
		showCode(values);
	}
	function apply(preset) {
		status.textContent = '';
		for (const [key, { input }] of fields) {
			let value = preset[key] ?? FrodoSlider.defaults[key];
			if (key === 'loop' && currentId === 'manual') value = false;
			if (key === 'startIndex') {
				input.max = slides.length - 1;
				value = Math.min(value, slides.length - 1);
			}
			if (input.type === 'checkbox') input.checked = value;
			else input.value = value;
		}
		render(read());
	}

	// Одна галерея для всех примеров. Кнопки браузера «Назад» и «Вперёд»
	// переключают адрес после #, а настройки остаются у своего примера.
	const list = $('#examples-list');
	const choice = $('#example-choice');
	let group;
	for (const [id, example] of Object.entries(examples)) {
		if (group?.label !== example.group) {
			group = document.createElement('optgroup');
			group.label = example.group;
			choice.append(group);
			const heading = document.createElement('h3');
			heading.textContent = example.group;
			list.append(heading);
		}
		const link = document.createElement('a');
		link.href = '#' + id;
		link.textContent = example.title;
		list.append(link);
		group.append(new Option(example.title, id));
	}

	const sections = Array.from(controls.children);
	function navigate() {
		const id = location.hash.slice(1);
		currentId = Object.hasOwn(examples, id) ? id : 'minimal';
		const example = examples[currentId];
		choice.value = currentId;
		for (const link of list.querySelectorAll('a')) {
			if (link.hash === '#' + currentId) link.setAttribute('aria-current', 'location');
			else link.removeAttribute('aria-current');
		}
		document.title = example.title + ' — Примеры FrodoSlider.js';
		$('#example-title').textContent = example.title;
		$('#description').textContent = example.description;
		slides = currentId === 'manual' ? photos.slice(0, 2) : photos;
		$('.angle-control').hidden = currentId !== 'manual';

		// Раскрываем параметры, существенные для выбранного примера.
		const active = {
			controls: 'Навигация',
			autoplay: 'Автопоказ и порядок',
			bounds: 'Автопоказ и порядок',
			plain: 'Кольцо',
		}[currentId] ?? 'Вращение';
		// Визуальный порядок разделов совпадает с переходом с клавиатуры.
		for (const section of sections) {
			section.open = section.dataset.section === active;
			if (section.open) controls.prepend(section);
			else controls.append(section);
		}
		$('.snippet pre').scrollTo(0, 0);
		apply(saved.get(currentId) ?? example.settings);
	}
	choice.onchange = () => {
		location.hash = choice.value;
	};
	window.addEventListener('hashchange', () => {
		navigate();
		// Из закреплённого меню можно перейти к примеру, находясь внизу страницы.
		if ($('.workbench').getBoundingClientRect().top < $('.top').offsetHeight)
			$('.workbench').scrollIntoView();
	});
	$('#jump-code').onclick = () => {
		$('#sample-code').scrollIntoView();
		$('.tabs [aria-pressed="true"]').focus({ preventScroll: true });
	};

	host.addEventListener('frodo:rotate', showPosition);
	host.addEventListener('frodo:error', () =>
		report('Не удалось открыть снимок. Проверьте путь и формат изображения.', true)
	);
	timeline.oninput = () => slider.pause().rotateBy(timeline.valueAsNumber - slider.angle);
	$('#reset').onclick = () => apply(examples[currentId].settings);
	controls.oninput = event => {
		status.textContent = '';
		const values = read();
		if (event.target.name === 'glow') slider.setGlow(values.glow);
		showCode(values);
	};
	controls.onchange = event => {
		if (event.target.name === 'glow') return;
		const values = read();
		render(values, event.target.name === 'startIndex' ? values.startIndex : slider.index);
	};
	for (const tab of document.querySelectorAll('[data-lang]')) {
		tab.onclick = () => {
			for (const other of document.querySelectorAll('[data-lang]'))
				other.setAttribute('aria-pressed', String(other === tab));
			language = tab.dataset.lang;
			$('.snippet pre').scrollTo(0, 0);
			showCode(read());
		};
	}
	copyButton($('#copy'), () => code);

	function report(message, warning = false) {
		status.classList.toggle('warning', warning);
		status.textContent = message;
	}

	// Принимаем только настройки из формы. Файл не может добавить скрипт,
	// изменить источник снимков или передать HTML в предпросмотр.
	function validate(input) {
		if (input === null || Array.isArray(input) || typeof input !== 'object')
			throw new Error('В файле должен быть объект с параметрами слайдера.');
		for (const [key, value] of Object.entries(input)) {
			const field = fields.get(key);
			if (!field) throw new Error('В конструкторе нет параметра «' + key.slice(0, 40) + '».');
			const el = field.input;
			if (el.type === 'checkbox' && typeof value === 'boolean') continue;
			if (el.type === 'select-one' && Array.from(el.options).some(o => o.value === value)) continue;
			if (el.type === 'range' && typeof value === 'number' && value >= +el.min && value <= +el.max) {
				const n = (value - +el.min) / +el.step;
				if (Math.abs(n - Math.round(n)) < 1e-6) continue;
			}
			throw new Error('Проверьте значение поля «' + field.label + '» в JSON.');
		}
		if (currentId === 'manual' && input.loop === true)
			throw new Error('В примере «Точный угол» доступны только два кадра без зацикливания.');
		return input;
	}
	$('#open-preset').onclick = () => $('#preset-file').click();
	$('#preset-file').onchange = async event => {
		const file = event.target.files[0];
		if (!file) return;
		event.target.value = '';
		try {
			if (file.size > 65536) throw new Error('Размер файла настроек должен быть до 64 КБ.');
			const id = currentId;
			const json = await file.text();
			if (currentId !== id) return;
			apply(validate(JSON.parse(json)));
			report('Загружены настройки из ' + file.name);
		} catch (error) {
			report(
				error instanceof SyntaxError ? 'В файле ошибка JSON. Проверьте скобки и кавычки.' : error.message,
				true
			);
		}
	};
	$('#save-preset').onclick = () => {
		const json = JSON.stringify(changed(read()), null, '\t');
		const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'frodo-' + currentId + '.json';
		link.click();
		setTimeout(() => URL.revokeObjectURL(url), 2000);
	};
	navigate();
})();
