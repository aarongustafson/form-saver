import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { marked } from 'marked';
import {
	assertFileDestinations,
	isDemoPagePath,
	isDocumentOutputPath,
	packageRelativePath,
	readPackageFiles,
	readPublicFiles,
} from './build-examples.js';

const root = fileURLToPath(new NodeURL('../', import.meta.url));
const publicFiles = [
	'README.md',
	'LICENSE',
	'demo/styles.css',
	'demo/demo-shell.css',
	'demo/code-examples.js',
	'demo/example-behaviors.js',
];

export async function buildPages({ cwd = root } = {}) {
	const catalog = JSON.parse(
		(await readPackageFiles(cwd, ['examples/catalog.json']))
			.get('examples/catalog.json')
			.toString('utf8'),
	);
	if (catalog.schemaVersion !== 1)
		throw new Error('Unsupported example catalog schema.');
	if (
		typeof catalog.repository !== 'string' ||
		!/^[\w.-]+\/[\w.-]+$/.test(catalog.repository)
	)
		throw new Error(
			'Declare the public site repository as owner/repository.',
		);
	const runtime = await readPublicFiles(cwd, catalog.publicFiles);
	const pkg = JSON.parse(
		(await readPackageFiles(cwd, ['package.json']))
			.get('package.json')
			.toString('utf8'),
	);
	if (catalog.component.package !== pkg.name)
		throw new Error('Example catalog package does not match package.json.');
	const repository = catalog.repository;
	const title = repository.split('/').at(-1);
	const files = new Set(publicFiles);
	const index = JSON.parse(
		(await readPackageFiles(cwd, ['examples/index.json']))
			.get('examples/index.json')
			.toString('utf8'),
	);
	if (!Array.isArray(index.pages) || !index.pages.length)
		throw new Error('Declare authored page outputs for Pages staging.');
	for (const page of index.pages) {
		if (!isDemoPagePath(page?.output))
			throw new Error(`Invalid page output: ${page?.output}`);
		files.add(page.output);
	}
	for (const example of catalog.examples.filter(
		(entry) => entry.documentPath,
	)) {
		const path = example.documentPath;
		const file = packageRelativePath(cwd, resolve(cwd, 'demo', path));
		if (isAbsolute(path) || !isDocumentOutputPath(file))
			throw new Error(`Invalid example document path: ${path}`);
		files.add(file);
	}
	for (const asset of catalog.assets ?? []) {
		if (
			typeof asset.output !== 'string' ||
			!/^examples\/assets\/[\w./-]+$/.test(asset.output) ||
			asset.output
				.split('/')
				.some((part) => !part || part === '.' || part === '..')
		)
			throw new Error(`Invalid example asset path: ${asset.output}`);
		files.add(asset.output);
	}
	for (const example of catalog.examples.filter((entry) => entry.behavior)) {
		const path = example.behaviorPath;
		if (typeof path !== 'string' || isAbsolute(path))
			throw new Error(`Invalid example behavior path: ${path}`);
		const target = resolve(cwd, 'demo', path);
		const confined = packageRelativePath(resolve(cwd, 'examples'), target);
		if (
			isAbsolute(confined) ||
			confined === '..' ||
			confined.startsWith('../') ||
			!confined.endsWith('.js')
		)
			throw new Error(`Invalid example behavior path: ${path}`);
		files.add(packageRelativePath(cwd, target));
	}
	const contents = await readPackageFiles(cwd, files);
	for (const [file, bytes] of runtime) {
		if (contents.has(file) && !contents.get(file).equals(bytes))
			throw new Error(`Public staging destination collision: ${file}`);
		contents.set(file, bytes);
	}
	const renderer = new marked.Renderer();
	const renderTable = renderer.table;
	let tableNumber = 0;
	renderer.table = function (token) {
		return `<div class="table-scroll" role="region" aria-label="Scrollable table ${++tableNumber}" tabindex="0">${renderTable.call(this, token)}</div>\n`;
	};
	const readme = (
		await marked.parse(contents.get('README.md').toString('utf8'), {
			renderer,
			walkTokens(token) {
				if (token.type === 'link' && token.href.startsWith('#')) {
					token.href = new NodeURL(
						token.href,
						`https://github.com/${repository}/blob/main/README.md`,
					).href;
					return;
				}
				if (
					token.type === 'link' &&
					!/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(token.href)
				) {
					const path = new NodeURL(
						token.href,
						'https://pages.invalid/',
					).pathname.slice(1);
					if (
						contents.has(path) ||
						contents.has(`${path.replace(/\/$/, '')}/index.html`)
					)
						return;
					token.href = new NodeURL(
						token.href,
						`https://github.com/${repository}/blob/main/`,
					).href;
				}
			},
		})
	).replaceAll('<pre>', '<pre tabindex="0">');
	contents.set(
		'index.html',
		`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${title}</title><style>:root{color-scheme:light dark}body{color:CanvasText;background:Canvas;max-width:800px;margin:2rem auto;padding:0 1rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}code{background:Canvas;color:CanvasText;padding:2px 6px;border-radius:3px}a,a:active{color:LinkText}a:visited{color:VisitedText}pre{background:Canvas;color:CanvasText;padding:1rem;border-radius:5px;overflow-x:auto}pre code{background:none;color:inherit;padding:0}.table-scroll{overflow-x:auto}.table-scroll:focus-visible{outline:2px solid currentColor;outline-offset:2px}</style></head><body>${readme}</body></html>\n`,
	);
	assertFileDestinations(contents.keys());
	const output = resolve(cwd, '_site');
	await rm(output, { recursive: true, force: true });
	for (const [file, text] of contents) {
		const target = resolve(output, file);
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, text);
	}
	return output;
}

if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	if (process.argv.length > 2)
		throw new Error('Usage: node scripts/build-pages.js');
	console.log(`Built public Pages site at ${await buildPages()}.`);
}
