import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('publishes the complete walkthrough with isolated draft keys and translated feedback', () => {
	const catalog = JSON.parse(readFileSync('examples/catalog.json', 'utf8'));
	expect(catalog.examples.map(({ id }) => id)).toEqual([
		'basic-usage',
		'retain-selected-fields',
		'retention-opt-in',
		'retention-label',
		'translated-retention',
		'retention-placement',
		'writing-help',
		'encrypted-draft',
		'esm-class-import',
		'unpkg-registration',
	]);
	expect(
		catalog.examples.filter(({ storybook }) => storybook !== false),
	).toHaveLength(8);
	const keys = [];
	for (const example of catalog.examples) {
		const fragment = document.createElement('template');
		fragment.innerHTML = example.html;
		const saver = fragment.content.querySelector('form-saver');
		keys.push(saver.getAttribute('storage-key'));
		expect(saver.querySelector('form').getAttribute('method')).toBe('post');
		expect(saver.querySelector('[role="status"]').dataset.error).not.toBe(
			'',
		);
		expect(example.live.behavior.export).toBe('mount');
	}
	expect(new Set(keys).size).toBe(10);
	const french = catalog.examples.find(
		({ id }) => id === 'translated-retention',
	);
	expect(french.lang).toBe('fr');
	expect(french.labels.code).toBe(
		'Code de conservation et de récupération du brouillon',
	);
	for (const source of french.sources)
		expect(source.code).not.toContain('lang=');
	for (const id of ['esm-class-import', 'unpkg-registration'])
		expect(
			catalog.examples.find((example) => example.id === id).storybook,
		).toBe(false);
	const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(pkg.exports['./examples/catalog.json']).toBe(
		'./examples/catalog.json',
	);
	for (const file of [
		'examples/catalog.json',
		'examples/feedback.js',
		'examples/assets/',
	])
		expect(pkg.files).toContain(file);
});

it('keeps inline description links pointed at the same resources in demos and Storybook Docs', () => {
	const catalog = JSON.parse(readFileSync('examples/catalog.json', 'utf8'));
	for (const example of catalog.examples.filter(
		({ storybook }) => storybook !== false,
	)) {
		const description = document.createElement('template');
		description.innerHTML = example.description;
		for (const link of description.content.querySelectorAll('a[href]')) {
			const href = link.getAttribute('href');
			expect(
				new URL(
					href,
					'https://aarongustafson.github.io/form-saver/demo/behavior.html',
				).href,
			).toBe(new URL(href, 'https://workbench.invalid/iframe.html').href);
		}
	}
});

it('keeps recovery local and removes listeners without clearing entered data', async () => {
	const { mount, prepareFeedback } = await import('../examples/feedback.js');
	const roots = [
		document.createElement('div'),
		document.createElement('div'),
	];
	for (const root of roots)
		root.innerHTML =
			'<form-saver><form><input value="Keep this draft"></form><p role="status" data-error="Keep a copy"></p></form-saver>';
	const releasePreparation = prepareFeedback(roots[0]);
	const saver = roots[0].querySelector('form-saver');
	saver.dispatchEvent(new CustomEvent('form-saver-error', { bubbles: true }));
	expect(roots[0].querySelector('[role="status"]').textContent).toBe('');
	const cleanup = mount(roots[0]);
	const cleanupOther = mount(roots[1]);
	expect(roots[0].querySelector('[role="status"]').textContent).toBe(
		'Keep a copy',
	);
	expect(roots[1].querySelector('[role="status"]').textContent).toBe('');
	cleanup();
	releasePreparation();
	roots[0].querySelector('[role="status"]').textContent = '';
	saver.dispatchEvent(new CustomEvent('form-saver-error', { bubbles: true }));
	expect(roots[0].querySelector('[role="status"]').textContent).toBe('');
	expect(saver.querySelector('input').value).toBe('Keep this draft');
	const remount = mount(roots[0]);
	expect(roots[0].querySelector('[role="status"]').textContent).toBe('');
	remount();
	cleanupOther();
});
