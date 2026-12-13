import { test, expect } from '@playwright/test';
import { serveDemo } from './demo-fixture.js';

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
