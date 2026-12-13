import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { serveDemo } from './demo-fixture.js';

const root = new URL('../../', import.meta.url);
const tabsModule =
	'https://cdn.jsdelivr.net/npm/@aarongustafson/tabbed-interface@3.2.0/define.js';

for (const delayed of [false, true]) {
	for (const [file, section, key] of [
		['index.html', '#retention-opt-in', 'demo:retain-choice-basic'],
		['behavior.html', '#writing-help', 'demo:behavior'],
		['encrypted.html', '#encrypted-draft', 'demo:encrypted'],
	]) {
		test(`${file}: tabs preserve draft, native state, and focus${delayed ? ' on delayed arrival' : ''}`, async ({
			page,
		}) => {
			await serveDemo(page, { tabs: true });
			// Keep Web Crypto on the real localhost origin; optional CDN
			// enhancements still use the shared, installed distributions.
			await page.route('http://127.0.0.1:*/**', (route) =>
				route.continue(),
			);
			let release;
			const loading = new Promise((resolve) => {
				release = resolve;
			});
			if (delayed) {
				await page.route(tabsModule, async (route) => {
					await loading;
					await route.fallback();
				});
			}
			await page.goto(`/demo/${file}`, {
				waitUntil: 'domcontentloaded',
			});
			const example = page.locator(section);
			const toggle = page.locator('#demo-tabs-controls button');
			await expect(page.locator('#demo-tabs-controls')).toHaveCount(1);
			if (!delayed) {
				await expect(toggle).toHaveAttribute('aria-pressed', 'true');
				await example
					.getByRole('tab', { name: 'Live example', exact: true })
					.click();
			}
			const saver = example.locator('form-saver');
			const field = saver.locator('[name="message"]');
			if (file === 'behavior.html') {
				await saver.locator('[data-toggle-help]').click();
				await expect(page.locator('#writing-tips')).toBeVisible();
			} else {
				await saver.getByRole('checkbox').check();
			}
			await field.fill('Saved invented draft');
			await saver.evaluate((element) => element.saveFormState());
			const stored = await page.evaluate(
				(key) => localStorage.getItem(key),
				key,
			);
			expect(stored).toBeTruthy();
			if (file === 'encrypted.html') {
				expect(JSON.parse(stored).algorithm).toBe('AES-GCM');
				expect(stored).not.toContain('Saved invented draft');
			}
			await saver.evaluate((element) => {
				window.demoSaver = element;
				window.demoField = element.querySelector('[name="message"]');
				window.demoChoice = element.querySelector(
					'[name="form-saver-retain"]',
				);
				window.demoHook = element.beforeSave;
				window.demoField.value = 'Unsaved native edit';
				window.demoField.focus();
				window.demoField.setSelectionRange(2, 8);
			});
			release();
			await expect(toggle).toHaveAttribute('aria-pressed', 'true');
			for (let cycle = 0; cycle < 2; cycle++) {
				for (const on of [false, true]) {
					await expect(field).toBeVisible();
					await expect(field).toBeFocused();
					await expect(field).toHaveValue('Unsaved native edit');
					expect(
						await saver.evaluate((element) => ({
							saver: element === window.demoSaver,
							field:
								element.querySelector('[name="message"]') ===
								window.demoField,
							choice:
								element.querySelector(
									'[name="form-saver-retain"]',
								) === window.demoChoice,
							hook: element.beforeSave === window.demoHook,
							selection: [
								window.demoField.selectionStart,
								window.demoField.selectionEnd,
							],
						})),
					).toEqual({
						saver: true,
						field: true,
						choice: true,
						hook: true,
						selection: [2, 8],
					});
					if (file === 'behavior.html')
						await expect(
							page.locator('#writing-tips'),
						).toBeVisible();
					else
						await expect(saver.getByRole('checkbox')).toBeChecked();
					expect(
						await page.evaluate(
							(key) => localStorage.getItem(key),
							key,
						),
					).toBe(stored);
					await toggle.evaluate((button) => button.click());
					await expect(toggle).toHaveAttribute(
						'aria-pressed',
						String(on),
					);
				}
			}
			await expect(field).toBeFocused();
			await saver.evaluate((element) => element.saveFormState());
			await page.reload({ waitUntil: 'domcontentloaded' });
			await example
				.getByRole('tab', { name: 'Live example', exact: true })
				.click();
			await expect(field).toHaveValue('Unsaved native edit');
			await expect(saver.getByRole('status')).toBeEmpty();
		});
	}
}

for (const file of ['esm.html', 'unpkg.html']) {
	test(`${file}: registration and native values survive tabs changes`, async ({
		page,
	}) => {
		await serveDemo(page, { tabs: true });
		await page.route('https://esm.sh/**', async (route) =>
			route.fulfill({
				contentType: 'text/javascript',
				body: await readFile(new URL('form-saver.js', root), 'utf8'),
			}),
		);
		await page.route('https://unpkg.com/**', async (route) => {
			const filename = new URL(route.request().url()).pathname
				.split('/')
				.at(-1);
			await route.fulfill({
				contentType: 'text/javascript',
				body: await readFile(new URL(filename, root), 'utf8'),
			});
		});
		await page.goto(`http://code-demo.test/demo/${file}`);
		const toggle = page.locator('#demo-tabs-controls button');
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await page
			.getByRole('tab', { name: 'Live example', exact: true })
			.click();
		const field = page.getByLabel('Name', { exact: true });
		await field.fill('Invented Person');
		await toggle.evaluate((button) => button.click());
		await toggle.evaluate((button) => button.click());
		await expect(field).toBeFocused();
		await expect(field).toHaveValue('Invented Person');
		await page
			.locator('form-saver')
			.evaluate((saver) => saver.saveFormState());
		expect(
			await page.evaluate(
				(key) => JSON.parse(localStorage.getItem(key)),
				`demo:${file === 'esm.html' ? 'esm' : 'unpkg'}`,
			),
		).toMatchObject({ name: [{ type: 'text', value: 'Invented Person' }] });
	});
}

test('preserves the form, entered draft, and focus across demo presentations', async ({
	page,
}) => {
	await serveDemo(page, { tabs: true });
	await page.goto('http://code-demo.test/demo/index.html');
	const pair = page.locator('.code-demo-pair').first();
	await pair.getByRole('tab', { name: 'Live example', exact: true }).click();
	const saver = pair.locator('form-saver');
	const original = await saver.elementHandle();
	const name = saver.getByLabel('Name', { exact: true });
	await name.fill('Invented draft');
	for (const enabled of [false, true, false, true]) {
		await page
			.locator('#demo-tabs-controls button')
			.evaluate((button) => button.click());
		await expect(
			page.locator('#demo-tabs-controls button'),
		).toHaveAttribute('aria-pressed', String(enabled));
		await expect(name).toBeFocused();
		await expect(name).toHaveValue('Invented draft');
		expect(
			await saver.evaluate(
				(element, saved) => element === saved,
				original,
			),
		).toBe(true);
	}
	await saver.evaluate((element) => element.saveFormState());
	expect(
		await page.evaluate(
			() => JSON.parse(localStorage.getItem('demo:basic')).name[0].value,
		),
	).toBe('Invented draft');
});
