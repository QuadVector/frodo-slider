(() => {
	'use strict';

	const find = selector => document.querySelector(selector);
	const top = find('.top');
	const menuContrast = () => top.classList.toggle('scrolled', window.scrollY > 24);
	window.addEventListener('scroll', menuContrast, { passive: true });
	menuContrast();

	// Сохраняем адреса для других сцен до того, как слайдер заменит img на canvas.
	const gallery = find('#gallery');
	const slides = Array.from(gallery.querySelectorAll('img'), img => ({
		src: img.getAttribute('src'),
		alt: img.alt,
	}));
	new FrodoSlider(gallery, { arrows: true, dots: true });

	// Загружаем каждый дополнительный пример один раз, перед появлением в окне.
	function near(selector, setup) {
		const section = find(selector);
		if (!window.IntersectionObserver) {
			setup();
			return;
		}
		const observer = new IntersectionObserver(
			entries => {
				if (entries.some(entry => entry.isIntersecting)) {
					observer.disconnect();
					setup();
				}
			},
			{ rootMargin: '240px' }
		);
		observer.observe(section);
	}

	near('#turn', () => {
		const host = find('#flip');
		const range = find('#angle');
		const output = find('output[for="angle"]');
		const toggle = find('#turn-toggle');
		const label = toggle.querySelector('span');

		// Два кадра без зацикливания ограничивают движение от 0° до 180°.
		// С выключенной доводкой можно остановить кольцо строго на ребре.
		const flip = new FrodoSlider(host, {
			slides: [slides[1], slides[3]],
			axis: 'y',
			loop: false,
			snap: false,
			arrows: false,
			dots: false,
			label: 'Поворот на 180 градусов',
		});

		host.addEventListener('frodo:rotate', () => {
			const current = Math.round(flip.angle);
			range.value = current;
			output.value = current + '°';
			range.setAttribute('aria-valuetext', current + '°');
			const backwards = flip.angle === 180;
			if (toggle.classList.contains('back') === backwards) return;
			toggle.classList.toggle('back', backwards);
			label.textContent = backwards ? 'Вернуть первый кадр' : 'Повернуть до конца';
		});
		toggle.addEventListener('click', () => flip.goTo(flip.angle === 180 ? 0 : 1));

		// rotateBy принимает приращение, а ползунок задаёт абсолютный угол.
		function scrub() {
			flip.rotateBy(range.valueAsNumber - flip.angle);
		}
		range.addEventListener('input', scrub);
		scrub();
	});

	near('#engraving', () => {
		const host = find('#jewel');
		const range = find('#glow');
		const output = find('output[for="glow"]');
		// На главном экране действует обычное горизонтальное перелистывание.
		// Только этот фрагмент показывает свободное вращение и сохраняет наклон.
		const jewel = new FrodoSlider(host, {
			slides: [slides[2], slides[4], slides[0]],
			axis: 'free',
			snap: false,
			arrows: false,
			dots: false,
			rim: 0.16,
			depth: 0.19,
			label: 'Золото и гравировка',
		});
		jewel.rotateBy(-18, 32);

		// Яркость можно менять сразу на существующем экземпляре.
		function setGlow() {
			output.value = range.value + '%';
			range.setAttribute('aria-valuetext', output.value);
			jewel.setGlow(range.valueAsNumber / 100);
		}
		range.addEventListener('input', setGlow);
		setGlow();
	});

	const code = find('.snippet code');
	const text = code.textContent;
	demoUI.highlight(code, text);
	demoUI.copyButton(find('#copy'), () => text);
})();
