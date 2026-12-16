/** Запускать через npm run release. Нужен только Node.js, в том числе в Windows. */
const fs = require('node:fs');
const path = require('node:path');
const { zipSync } = require('fflate');
const version = require('../package.json').version.replace(/\.0$/, '');

const root = path.resolve(__dirname, '..');
const name = 'FrodoSlider-' + version + '.zip';
const target = 'downloads/' + name;
const read = file => fs.readFileSync(path.join(root, file));
const files = {};

// Собираем только известные каталоги. В ZIP не попадают node_modules и файлы IDE.
function include(file) {
	const full = path.join(root, file);
	const info = fs.lstatSync(full);
	if (info.isDirectory()) {
		for (const child of fs.readdirSync(full).sort()) {
			if (!child.startsWith('.') && child !== 'Thumbs.db') include(file + '/' + child);
		}
	} else if (info.isFile()) {
		files['FrodoSlider/' + file] = read(file);
	}
}
for (const file of [
	'assets',
	'vendor',
	'dist',
	'.editorconfig',
	'src',
	'scripts',
	'index.html',
	'examples.html',
	'docs.html',
	'README.md',
	'DEVELOPMENT.md',
	'LICENSE',
	'NOTICE.md',
	'package.json',
	'package-lock.json',
	'tsconfig.json',
])
	include(file);

// Кнопка на демосайте отдаёт только библиотеку и файлы лицензии.
const subset = Object.fromEntries(
	Object.entries(files).filter(([filename]) =>
		/^FrodoSlider\/(?:dist\/|LICENSE$|NOTICE\.md$)/.test(filename)
	)
);
fs.mkdirSync(path.join(root, 'downloads'), { recursive: true });
const inner = zipSync(subset, { level: 7 });
fs.writeFileSync(path.join(root, target), inner);
files['FrodoSlider/' + target] = [inner, { level: 0 }];
const archive = path.join(root, '..', name);
fs.writeFileSync(archive, zipSync(files, { level: 7 }));
console.log('ZIP', archive);
