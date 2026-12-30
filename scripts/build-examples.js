import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute, basename } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { format, resolveConfig } from 'prettier';

const root = fileURLToPath(new NodeURL('../', import.meta.url));

export function packageRelativePath(base, file) {
	return relative(base, file).replaceAll('\\', '/');
}

export function isDemoPagePath(file) {
	return (
		typeof file === 'string' && /^demo\/[a-z][a-z0-9-]*\.html$/.test(file)
	);
}

export function isDocumentOutputPath(file) {
	return (
		isDemoPagePath(file) ||
		(typeof file === 'string' &&
			/^examples\/documents\/[a-z][a-z0-9-]*\.html$/.test(file))
	);
}

export function assertFileDestinations(files) {
	const paths = new Set(files);
	for (const file of paths) {
		const parts = file.split('/');
		while (parts.length > 1) {
			parts.pop();
			const parent = parts.join('/');
			if (paths.has(parent))
				throw new Error(
					`File/directory destination collision: ${parent} and ${file}`,
				);
		}
	}
}

async function packageFile(packageRoot, file, { allowMissing = false } = {}) {
	if (
		typeof file !== 'string' ||
		!/^[\w.-]+(?:\/[\w.-]+)*$/.test(file) ||
		file.split('/').some((part) => part.startsWith('.'))
	)
		throw new Error(`Invalid package file path: ${file}`);
	let path = packageRoot;
	const parts = file.split('/');
	for (const [index, part] of parts.entries()) {
		path = resolve(path, part);
		let stat;
		try {
			stat = await lstat(path);
		} catch (error) {
			if (allowMissing && error.code === 'ENOENT')
				return within(packageRoot, file);
			throw error;
		}
		if (
			stat.isSymbolicLink() ||
			(index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())
		)
			throw new Error(
				`Package paths must be ordinary files/directories: ${file}`,
			);
	}
	return within(packageRoot, await realpath(path));
}

export async function readPackageFiles(cwd, files) {
	const packageRoot = await realpath(cwd);
	const contents = new Map();
	for (const file of new Set(files))
		contents.set(
			file,
			await readFile(await packageFile(packageRoot, file)),
		);
	return contents;
}

export async function readPublicFiles(cwd, files) {
	if (!Array.isArray(files))
		throw new Error(
			'Declare an explicit publicFiles array for Pages staging.',
		);
	for (const file of files) {
		if (
			typeof file !== 'string' ||
			!/^[\w.-]+(?:\/[\w.-]+)*$/.test(file) ||
			file
				.split('/')
				.some(
					(part) =>
						part.startsWith('.') ||
						[
							'node_modules',
							'test',
							'scripts',
							'examples',
							'demo',
							'_site',
						].includes(part),
				) ||
			/(?:^|\/)package(?:-lock)?\.json$/.test(file) ||
			!(
				file === 'README.md' ||
				file === 'LICENSE' ||
				/\.(?:js|json|css|svg|png|jpe?g|webp|avif|gif|woff2?|wasm)$/.test(
					file,
				)
			)
		)
			throw new Error(`Invalid public file path: ${file}`);
	}
	return readPackageFiles(cwd, files);
}

export function escapeHTML(value) {
	return String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function within(base, file) {
	const target = resolve(base, file);
	const path = packageRelativePath(base, target);
	if (isAbsolute(path) || path === '..' || path.startsWith('../')) {
		throw new Error(`Example path escapes its root: ${file}`);
	}
	return target;
}

function rangeLines(ranges, count) {
	if (!Array.isArray(ranges) || !ranges.length)
		throw new Error('Expected nonempty source ranges.');
	let previous = 0;
	return ranges.flatMap((range) => {
		const match = /^L([1-9]\d*)(?:-L([1-9]\d*))?$/.exec(range);
		const first = Number(match?.[1]);
		const last = Number(match?.[2] ?? match?.[1]);
		if (!match || first <= previous || last < first || last > count)
			throw new Error(`Invalid source range: ${range}`);
		previous = last;
		return Array.from(
			{ length: last - first + 1 },
			(_, index) => first + index,
		);
	});
}

export function selectSource(text, source, tag) {
	const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
	const included = source.include
		? rangeLines(source.include, lines.length)
		: lines.map((_, index) => index + 1);
	const highlighted = source.highlight
		? rangeLines(source.highlight, lines.length)
		: [];
	if (highlighted.some((line) => !included.includes(line)))
		throw new Error('Highlight lines must be included.');
	const selected = included.map((line) =>
		lines[line - 1].replace(/^[\t ]+/, (indent) =>
			indent.replaceAll('\t', '  '),
		),
	);
	const indentation = Math.min(
		...selected
			.filter((line) => line.trim())
			.map((line) => /^\s*/.exec(line)[0].length),
	);
	const dedented = selected.map((line) =>
		line.trim() ? line.slice(indentation) : line,
	);
	const code = dedented.join('\n');
	const mask = new Uint8Array(code.length);
	let offset = 0;
	for (let index = 0; index < dedented.length; index++) {
		if (highlighted.includes(included[index]))
			mask.fill(1, offset, offset + dedented[index].length);
		offset += dedented[index].length + 1;
	}
	const wholeFile =
		!source.highlight &&
		(source.language !== 'html' || source.registration);
	if (wholeFile) mask.fill(1);
	const signature = new RegExp(
		`</?${tag}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`,
		'gi',
	);
	if (source.language === 'html') {
		for (const match of code.matchAll(signature))
			mask.fill(1, match.index, match.index + match[0].length);
	}
	let marked = '';
	let active = false;
	for (let index = 0; index < code.length; index++) {
		const next = Boolean(mask[index]);
		if (next !== active) marked += next ? '<mark>' : '</mark>';
		active = next;
		marked += escapeHTML(code[index]);
	}
	if (active) marked += '</mark>';
	return { file: source.file, language: source.language, code, marked };
}

export async function buildExamples({
	cwd = root,
	write = true,
	stage = false,
} = {}) {
	if (stage && !write)
		throw new Error(
			'Cannot stage generated examples without writing them.',
		);
	const base = resolve(cwd, 'examples');
	const inputPaths = new Set();
	const read = async (file) => {
		const path = packageRelativePath(cwd, within(base, file));
		inputPaths.add(path);
		return (await readPackageFiles(cwd, [path])).get(path).toString('utf8');
	};
	const index = JSON.parse(await read('index.json'));
	const pkg = JSON.parse(
		(await readPackageFiles(cwd, ['package.json']))
			.get('package.json')
			.toString('utf8'),
	);
	if (
		index.schemaVersion !== 1 ||
		typeof index.repository !== 'string' ||
		!/^[\w.-]+\/[\w.-]+$/.test(index.repository) ||
		index.component.package !== pkg.name ||
		(!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(index.component.tagName) &&
			!(
				pkg.name === '@aarongustafson/COMPONENT-NAME' &&
				index.component.tagName === 'COMPONENT-NAME'
			))
	)
		throw new Error('Unsupported or mismatched example manifest.');
	if (index.publicFiles !== undefined)
		await readPublicFiles(cwd, index.publicFiles);
	const versioned = (text) =>
		text.replace(
			new RegExp(
				`(${pkg.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}@)\\d+\\.\\d+\\.\\d+(?:-[\\da-zA-Z.-]+)?(?:\\+[\\da-zA-Z.-]+)?/`,
				'g',
			),
			`$1${pkg.version}/`,
		);
	const examples = new Map();
	const readStyle = async (file) => {
		if (typeof file === 'string' && file.startsWith('../')) {
			const path = file.slice(3);
			if (!path.endsWith('.css') || !index.publicFiles?.includes(path))
				throw new Error(
					`Styles must name declared public CSS: ${file}`,
				);
			inputPaths.add(path);
			return (await readPackageFiles(cwd, [path]))
				.get(path)
				.toString('utf8');
		}
		return read(file);
	};
	const commonStyles = (await Promise.all(index.styles.map(readStyle))).join(
		'\n',
	);
	for (const page of index.pages) {
		for (const section of page.sections) {
			for (const file of section.examples ?? [section.example]) {
				if (examples.has(file)) continue;
				const metadata = JSON.parse(await read(file));
				if (!/^[a-z][a-z0-9-]*$/.test(metadata.id))
					throw new Error(`Invalid example ID: ${metadata.id}`);
				const documentContext = metadata.live.context === 'document';
				if (
					metadata.live.context &&
					!['inline', 'document'].includes(metadata.live.context)
				)
					throw new Error(
						`Unsupported example context: ${metadata.live.context}`,
					);
				if (
					documentContext &&
					(typeof metadata.frame?.title !== 'string' ||
						!metadata.frame.title.trim() ||
						typeof metadata.frame.openLabel !== 'string' ||
						!metadata.frame.openLabel.trim() ||
						!Number.isInteger(metadata.frame.height) ||
						metadata.frame.height <= 0 ||
						typeof metadata.live.registration !== 'string' ||
						!metadata.live.registration.trim())
				)
					throw new Error(
						`Document examples require frame title, openLabel, positive height, and live.registration: ${file}`,
					);
				if (
					metadata.live.head !== undefined &&
					(!documentContext ||
						typeof metadata.live.head !== 'string' ||
						!metadata.live.head.trim())
				)
					throw new Error(
						`Document head content requires a nonempty live.head path and document context: ${file}`,
					);
				if (
					metadata.live.behavior &&
					!/^[a-zA-Z_$][\w$]*$/.test(metadata.live.behavior.export)
				) {
					throw new Error(`Invalid behavior export in ${file}.`);
				}
				if (
					metadata.live.footer !== undefined &&
					(!documentContext ||
						typeof metadata.live.footer !== 'string' ||
						!metadata.live.footer.trim())
				)
					throw new Error(
						`Document footer content requires a nonempty live.footer path and document context: ${file}`,
					);
				const localRead = (name) =>
					read(
						packageRelativePath(
							base,
							within(dirname(within(base, file)), name),
						),
					);
				const sources = [];
				for (const source of metadata.sources) {
					sources.push(
						selectSource(
							versioned(await localRead(source.file)),
							{
								...source,
								registration:
									basename(source.file) ===
									'registration.html',
							},
							index.component.tagName,
						),
					);
				}
				const documentOutput =
					metadata.live.output === undefined
						? `examples/documents/${metadata.id}.html`
						: metadata.live.output;
				if (documentContext && !isDocumentOutputPath(documentOutput))
					throw new Error(
						`Invalid document output: ${documentOutput}`,
					);
				examples.set(file, {
					...metadata,
					...(documentContext
						? {
								documentPath: packageRelativePath(
									resolve(cwd, 'demo'),
									resolve(cwd, documentOutput),
								),
								registration: versioned(
									await localRead(metadata.live.registration),
								),
								...(metadata.live.head !== undefined
									? {
											head: versioned(
												await localRead(
													metadata.live.head,
												),
											),
										}
									: {}),
								...(metadata.live.footer !== undefined
									? {
											footer: await localRead(
												metadata.live.footer,
											),
										}
									: {}),
							}
						: {}),
					html: await localRead(metadata.live.html),
					description: await localRead(metadata.description),
					styles: (
						await Promise.all(
							(metadata.live.styles ?? []).map(localRead),
						)
					).join('\n'),
					behavior: metadata.live.behavior
						? await localRead(metadata.live.behavior.file)
						: null,
					behaviorPath: metadata.live.behavior
						? `../examples/${dirname(file)}/${metadata.live.behavior.file}`
						: null,
					sources,
				});
			}
		}
	}
	const ids = [...examples.values()].map(({ id }) => id);
	if (new Set(ids).size !== ids.length)
		throw new Error('Duplicate example IDs.');
	const options = (await resolveConfig(resolve(cwd, 'package.json'))) ?? {};
	const pretty = (contents, parser) =>
		format(contents, { ...options, parser });
	const outputs = new Map();
	const defaultShell = await read('page.html');
	const navigationLabels = {
		'demo/index.html': 'All examples',
		'demo/esm.html': 'esm.sh example',
		'demo/unpkg.html': 'unpkg example',
	};
	for (const page of index.pages) {
		if (
			page.shell !== undefined &&
			(typeof page.shell !== 'string' || !page.shell.trim())
		)
			throw new Error(
				'Page shell must be a nonempty authored file path.',
			);
		const shell =
			page.shell === undefined ? defaultShell : await read(page.shell);
		const htmlRoot =
			/<html\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(shell)?.[0] ?? '';
		const rootAttribute = (name, fallback = '') => {
			const match = new RegExp(
				`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
				'i',
			).exec(htmlRoot);
			return (
				match?.[1] ??
				match?.[2] ??
				match?.[3] ??
				fallback
			).toLowerCase();
		};
		const pageLang = rootAttribute('lang');
		const pageDir = rootAttribute('dir', 'ltr');
		if (!isDemoPagePath(page.output))
			throw new Error(`Unsupported demo output: ${page.output}`);
		if (outputs.has(page.output))
			throw new Error(
				`Demo output destination collision: ${page.output}`,
			);
		if (
			page.codeLiveTabs !== undefined &&
			typeof page.codeLiveTabs !== 'boolean'
		)
			throw new Error('codeLiveTabs must be a boolean.');
		const codeLiveTabs = page.codeLiveTabs !== false;
		const render = (example, level) => {
			const lang =
				example.lang.toLowerCase() === pageLang
					? ''
					: ` lang="${escapeHTML(example.lang)}"`;
			const codeLang =
				example.lang.toLowerCase() === 'en'
					? ''
					: ` lang="${escapeHTML(example.lang)}"`;
			const controlLang = pageLang === 'en' ? '' : ' lang="en"';
			const dir =
				example.dir.toLowerCase() === pageDir
					? ''
					: ` dir="${escapeHTML(example.dir)}"`;
			const live = example.documentPath
				? `<iframe src="${escapeHTML(example.documentPath)}" title="${escapeHTML(example.frame.title)}" height="${example.frame.height}" loading="lazy"></iframe>
<p><a href="${escapeHTML(example.documentPath)}">${escapeHTML(example.frame.openLabel)}</a></p>`
				: example.html;
			const code = example.sources
				.map((source) => {
					if (source.language === 'css')
						return `&lt;style&gt;\n${source.marked}\n&lt;/style&gt;`;
					if (source.language === 'javascript') {
						const setup =
							example.live.behavior?.file === source.file
								? `\n<mark>${escapeHTML(example.live.behavior.export)}(document);</mark>`
								: '';
						return `&lt;script type="module"&gt;\n${source.marked}${setup}\n&lt;/script&gt;`;
					}
					return source.marked;
				})
				.join('\n\n');
			return `<section class="demo-section" id="${example.id}">
<h${level}>${escapeHTML(example.title)}</h${level}>
${example.description}
<div class="code-demo-pair">${codeLiveTabs ? `<tabbed-interface data-demo-tabs presentation="linear">\n<h${level + 1} data-demo-tab="code" hidden>Code</h${level + 1}>` : ''}
<micro-lighter class="code-panel" language="html" controls="copy" data-label="HTML"${controlLang}>
<pre tabindex="0" aria-label="${escapeHTML(example.labels.code)}"${codeLang} data-language="html"><code>${code}</code></pre>
</micro-lighter>
${codeLiveTabs ? `<h${level + 1} data-demo-tab="live" hidden>Live example</h${level + 1}>` : ''}
<div class="demo" data-demo-label="${escapeHTML(example.labels.live)}"${lang}${dir}>${live}</div>
${codeLiveTabs ? '</tabbed-interface>' : ''}</div></section>`;
		};
		const sections = page.sections.map((section) =>
			section.example ? render(examples.get(section.example), 2) : null,
		);
		for (let i = 0; i < page.sections.length; i++) {
			const section = page.sections[i];
			if (section.example) continue;
			sections[i] =
				`<section class="demo-section" id="${escapeHTML(section.id)}"><h2>${escapeHTML(section.title)}</h2>${await read(section.description)}${section.examples.map((file) => render(examples.get(file), 3)).join('\n')}</section>`;
		}
		const values = {
			title: escapeHTML(page.title),
			eyebrow: escapeHTML(page.eyebrow),
			head: page.head ? await read(page.head) : '',
			tabsControls:
				codeLiveTabs && shell.includes('{{tabsControls}}')
					? (await read('tabs-controls.html')).trim()
					: '',
			introduction: page.introduction
				? await read(page.introduction)
				: `<a href="https://github.com/${index.repository}#readme">README and API documentation</a>`,
			navigation: index.pages
				.filter((candidate) => candidate !== page)
				.map(
					(candidate) =>
						`<a href="./${basename(candidate.output)}">${escapeHTML(navigationLabels[candidate.output] ?? candidate.title)}</a>`,
				)
				.join('\n'),
			content: `${page.notice ? await read(page.notice) : ''}\n${sections.join('\n')}`,
			registration: versioned(await read(page.registration)),
			behavior: page.sections.some((section) =>
				(section.examples ?? [section.example]).some(
					(file) =>
						examples.get(file).behavior &&
						!examples.get(file).documentPath,
				),
			)
				? '<script type="module" src="./example-behaviors.js"></script>'
				: '',
		};
		outputs.set(
			page.output,
			await pretty(
				shell.replace(/\{\{(\w+)\}\}/g, (_, key) => {
					if (!(key in values))
						throw new Error(`Unknown page placeholder: ${key}`);
					return values[key];
				}),
				'html',
			),
		);
	}
	const behaviors = [...examples.values()].filter(
		(example) => example.behavior && !example.documentPath,
	);
	for (const example of examples.values()) {
		if (!example.documentPath) continue;
		const documentOutput = packageRelativePath(
			cwd,
			resolve(cwd, 'demo', example.documentPath),
		);
		if (outputs.has(documentOutput))
			throw new Error(
				`Document output destination collision: ${documentOutput}`,
			);
		let behaviorImport = example.behavior
			? packageRelativePath(
					resolve(cwd, dirname(documentOutput)),
					resolve(cwd, 'demo', example.behaviorPath),
				)
			: null;
		if (behaviorImport && !behaviorImport.startsWith('.'))
			behaviorImport = `./${behaviorImport}`;
		const html = await pretty(
			`<!doctype html>
<html lang="${escapeHTML(example.lang)}" dir="${escapeHTML(example.dir)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(example.frame.title)}</title>
${example.head ? `${example.head}\n` : ''}<style>${commonStyles}\n${example.styles}</style></head>
<body data-demo-page="embedded"><main>${example.html}</main>${example.footer ? `\n${example.footer}` : ''}
${example.registration}
${behaviorImport ? `<script type="module">import { ${example.live.behavior.export} } from ${JSON.stringify(behaviorImport)};\n${example.live.behavior.export}(document.body);</script>` : ''}
</body></html>`,
			'html',
		);
		// Normalize embedded styles in their final HTML indentation context.
		outputs.set(documentOutput, await pretty(html, 'html'));
	}
	outputs.set(
		'demo/example-behaviors.js',
		await pretty(
			behaviors.length
				? [
						'const mounts = [];',
						...behaviors.map(
							(example, i) =>
								`const root${i} = document.getElementById(${JSON.stringify(example.id)})?.querySelector(':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo');
if (root${i}) {
	mounts.push(import(${JSON.stringify(example.behaviorPath)})
		.then(({ ${example.live.behavior.export}: mount${i} }) => {
			if (root${i}.isConnected) mount${i}(root${i});
		})
		.catch((error) => console.error('Example behavior could not load:', ${JSON.stringify(example.id)}, error)));
}`,
						),
						'await Promise.all(mounts);',
					].join('\n')
				: '',
			'babel',
		),
	);
	outputs.set(
		'demo/styles.css',
		await pretty(
			`/* Generated by npm run examples:build. Edit examples/ instead. */\n${commonStyles}\n${[
				...examples.values(),
			]
				.filter((example) => !example.documentPath)
				.map((example) => example.styles)
				.filter(Boolean)
				.join('\n')}`,
			'css',
		),
	);
	outputs.set(
		'examples/catalog.json',
		await pretty(
			JSON.stringify({
				schemaVersion: 1,
				repository: index.repository,
				component: { ...index.component, version: pkg.version },
				styles: commonStyles,
				publicFiles: index.publicFiles,
				examples: [...examples.values()],
				...(index.assets?.length ? { assets: index.assets } : {}),
			}),
			'json',
		),
	);
	const assetSources = new Map();
	for (const asset of index.assets ?? []) {
		const source = packageRelativePath(cwd, within(base, asset.file));
		if (
			typeof asset.output !== 'string' ||
			!/^examples\/assets\/[\w./-]+$/.test(asset.output) ||
			asset.output
				.split('/')
				.some((part) => !part || part === '.' || part === '..') ||
			(outputs.has(asset.output) &&
				assetSources.get(asset.output) !== source)
		)
			throw new Error(
				`Invalid asset output or destination collision: ${asset.output}`,
			);
		assetSources.set(asset.output, source);
		inputPaths.add(source);
		outputs.set(
			asset.output,
			(await readPackageFiles(cwd, [source])).get(source),
		);
	}
	for (const file of outputs.keys())
		if (inputPaths.has(file) && assetSources.get(file) !== file)
			throw new Error(
				`Example input/output destination collision: ${file}`,
			);
	assertFileDestinations(outputs.keys());
	const packageRoot = await realpath(cwd);
	const destinations = new Map();
	for (const file of outputs.keys())
		destinations.set(
			file,
			await packageFile(packageRoot, file, { allowMissing: true }),
		);
	if (write) {
		for (const [file, contents] of outputs) {
			const target = destinations.get(file);
			await mkdir(dirname(target), { recursive: true });
			await writeFile(target, contents);
		}
	}
	if (stage) execFileSync('git', ['add', '--', ...outputs.keys()], { cwd });
	return outputs;
}

if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const args = process.argv.slice(2);
	if (
		args.length > 1 ||
		(args.length && !['--check', '--stage'].includes(args[0]))
	)
		throw new Error(
			'Usage: node scripts/build-examples.js [--check|--stage]',
		);
	const check = args[0] === '--check';
	const outputs = await buildExamples({
		write: !check,
		stage: args[0] === '--stage',
	});
	if (check) {
		for (const [file, contents] of outputs) {
			if (
				!existsSync(resolve(root, file)) ||
				!Buffer.from(await readFile(resolve(root, file))).equals(
					Buffer.from(contents),
				)
			)
				throw new Error(
					`${file} is stale; run npm run examples:build.`,
				);
		}
	}
	console.log(
		`${check ? 'Verified' : 'Built'} ${outputs.size} generated example outputs.`,
	);
}
