// Горы, туман и огни принадлежат только демостранице.
// Этот фон можно убрать без изменения слайдера.
(() => {
	const canvas = document.getElementById('landscape');
	const g = canvas.getContext('2d', { alpha: false });
	function paint() {
		const w = innerWidth,
			h = innerHeight,
			scale = Math.min(devicePixelRatio, 1.65);
		canvas.width = Math.round(w * scale);
		canvas.height = Math.round(h * scale);
		g.scale(scale, scale);
		let seed = 762;
		const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
		const gradient = (grad, stops) => {
			for (const [x, color] of stops) grad.addColorStop(x, color);
			return grad;
		};
		function light(x, y, rx, ry, color) {
			g.save();
			g.translate(x, y);
			g.scale(rx, ry);
			g.fillStyle = gradient(g.createRadialGradient(0, 0, 0, 0, 0, 1), [
				[0, color],
				[1, 'transparent'],
			]);
			g.fillRect(-1, -1, 2, 2);
			g.restore();
		}
		const sky = gradient(g.createLinearGradient(0, 0, 0, h), [
			[0, '#080b10'],
			[0.25, '#101722'],
			[0.45, '#222630'],
			[0.67, '#554332'],
			[1, '#080b10'],
		]);
		g.fillStyle = sky;
		g.fillRect(0, 0, w, h);
		light(0.5 * w, 0.51 * h, 0.54 * w, 0.38 * h, '#fab05e70');

		for (let i = 0; i < (w * h) / 2200; i++) {
			const x = random() * w,
				y = random() * h * 0.66,
				r = random() ** 5 * 1.05 + 0.22;
			g.fillStyle = 'rgba(236,226,196,' + (0.15 + random() * 0.56) + ')';
			g.beginPath();
			g.arc(x, y, r, 0, Math.PI * 2);
			g.fill();
			if (r > 1) light(x, y, r * 6, r * 6, '#ffb56633');
		}
		// Делим отрезки пополам и смещаем середины, постепенно уточняя горный силуэт.
		function ridge(base, slope, size, top, bottom) {
			const n = 2048,
				peaks = new Float32Array(n + 1);
			peaks[0] = random() - 0.5;
			peaks[n] = random() - 0.5;
			for (let span = n, amp = 0.85; span > 1; span /= 2, amp *= 0.595) {
				for (let i = span / 2; i < n; i += span)
					peaks[i] = (peaks[i - span / 2] + peaks[i + span / 2]) * 0.5 + (random() - 0.5) * amp;
			}
			g.beginPath();
			g.moveTo(0, h);
			for (let i = 0; i <= n; i++) {
				const x = i / n;
				const y = base - slope * Math.pow(2 * Math.abs(0.5 - x), 1.55) + size * peaks[i];
				g.lineTo(w * x, h * y);
			}
			g.lineTo(w, h);
			g.fillStyle = gradient(g.createLinearGradient(0, h * (base - slope), 0, h * (base + 0.13)), [
				[0, top],
				[1, bottom],
			]);
			g.fill();
		}
		ridge(0.69, 0.24, 0.31, '#151c25', '#393738');
		ridge(0.69, 0.19, 0.39, '#111921', '#2a2930');
		light(w * 0.52, h * 0.54, 0.64 * w, 0.18 * h, '#ffcf9536');
		ridge(0.79, 0.22, 0.33, '#0c111a', '#1a1e26');
		ridge(0.82, 0.16, 0.29, '#080e15', '#0a0e14');
		ridge(0.87, 0.13, 0.16, '#060a10', '#080b11');
		g.fillStyle = gradient(g.createLinearGradient(0, 0.52 * h, 0, h), [
			[0, 'transparent'],
			[0.69, '#070a10af'],
			[1, '#06090ef5'],
		]);
		g.fillRect(0, 0.52 * h, w, 0.48 * h);
		g.fillStyle = gradient(
			g.createRadialGradient(0.5 * w, 0.43 * h, 0.11 * w, 0.5 * w, 0.43 * h, Math.max(w, h) * 0.69),
			[
				[0, 'transparent'],
				[0.77, '#02040860'],
				[1, '#010204c4'],
			]
		);
		g.fillRect(0, 0, w, h);

		for (let i = 0; i < Math.max(100, w * 0.22); i++) {
			const a = random() * Math.PI * 2,
				r = 0.14 + random() * 0.36;
			const x = w * 0.5 + Math.cos(a) * r * w,
				y = h * 0.43 + Math.sin(a) * r * h;
			const b = random() ** 4;
			if (b > 0.5) light(x, y, 11 * b, 11 * b, '#ff7d183b');
			g.fillStyle = 'rgba(255,195,102,' + (0.18 + b * 0.73) + ')';
			g.beginPath();
			g.arc(x, y, 0.4 + b, 0, Math.PI * 2);
			g.fill();
		}
		// Небольшая текстура зерна сглаживает полосы на тёмных градиентах.
		const texture = document.createElement('canvas');
		texture.width = texture.height = 144;
		const ctx = texture.getContext('2d'),
			data = ctx.createImageData(144, 144);
		for (let i = 0; i < data.data.length; i += 4) {
			data.data[i] = data.data[i + 1] = data.data[i + 2] = Math.round(random() * 255);
			data.data[i + 3] = 9;
		}
		ctx.putImageData(data, 0, 0);
		g.fillStyle = g.createPattern(texture, 'repeat');
		g.fillRect(0, 0, w, h);
	}
	let frame;
	addEventListener('resize', () => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(paint);
	});
	paint();
})();
