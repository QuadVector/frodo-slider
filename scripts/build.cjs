/**
 * npm run build сначала проверяет типы. Rollup объединяет модули TypeScript
 * с сохранением пояснений. Только компактная сборка проходит минификацию.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const { rollup } = require('rollup');
const MagicString = require('magic-string');
const typescript = require('@rollup/plugin-typescript');
const { transform } = require('esbuild');
const version = require('../package.json').version.replace(/\.0$/, '');
const root = path.resolve(__dirname, '..');
const banner = '/*! FrodoSlider.js v' + version + ' | MIT | See LICENSE and NOTICE.md */';

async function bundle(entry, file, format) {
	const browser = format === 'umd';
	const build = await rollup({
		input: path.join(root, 'src', entry),
		plugins: [
			typescript({
				tsconfig: path.join(root, 'tsconfig.json'),
				noEmit: false,
				removeComments: false,
				sourceMap: true,
				inlineSources: true,
			}),
			{
				name: 'typescript-tabs',
				transform(code, id) {
					if (!id.endsWith('.ts')) return null;
					// TypeScript ставит четыре пробела на уровень. Обновляем и карту исходников.
					const output = new MagicString(code);
					output.replace(/^(?: {4})+/gm, spaces => '\t'.repeat(spaces.length / 4));
					if (!output.hasChanged()) return null;
					return { code: output.toString(), map: output.generateMap({ hires: true }) };
				},
			},
		],
	});
	try {
		await build.write({
			file: path.join(root, 'dist', file),
			name: 'FrodoSlider',
			format,
			exports: browser ? 'default' : 'named',
			sourcemap: true,
			indent: '\t',
			banner,
		});
	} finally {
		await build.close();
	}
}

async function build() {
	const dist = path.join(root, 'dist');
	await fs.mkdir(dist, { recursive: true });
	await bundle('browser.ts', 'FrodoSlider.js', 'umd');
	await bundle('FrodoSlider.ts', 'FrodoSlider.mjs', 'es');

	// Версия для сайта не требует карт исходного кода или внешних пакетов.
	const source = await fs.readFile(path.join(dist, 'FrodoSlider.js'), 'utf8');
	const compact = await transform(source, {
		target: 'es2020',
		minify: true,
		legalComments: 'inline',
		charset: 'utf8',
	});
	await fs.writeFile(path.join(dist, 'FrodoSlider.min.js'), compact.code);

	// Публичный контракт один. Различается только последняя секция с экспортом.
	const types = await fs.readFile(path.join(root, 'src/api.d.ts'), 'utf8');
	const footer = types.indexOf('export as namespace FrodoSlider;');
	if (footer < 0) throw new Error('В описании API не найден экспорт FrodoSlider');
	const esmTypes = types.slice(0, footer) + 'export { FrodoSlider };\nexport default FrodoSlider;\n';
	await fs.writeFile(path.join(dist, 'FrodoSlider.d.ts'), types);
	await fs.writeFile(path.join(dist, 'FrodoSlider.d.mts'), esmTypes);
}
build().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
