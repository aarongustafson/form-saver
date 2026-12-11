import { expect, test } from '@playwright/test';

test('live retention labels keep opt-in, focus, native reset and post-submit policy', async ({
	page,
}) => {
	await page.route('**/retention-fixture', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: `<!doctype html><html lang="en"><body>
			<form-saver storage-key="retention-test" retain-choice>
				<form><label>Email<input name="email" value="demo@example.test"></label>
					<label>Message<input name="message" value="Draft"></label>
					<button type="submit">Send</button></form>
			</form-saver><script type="module" src="/define.js"></script></body></html>`,
		}),
	);
	await page.goto('/retention-fixture');
	await page.evaluate(() => customElements.whenDefined('form-saver'));
	const saver = page.locator('form-saver');
	await saver.evaluate((element) => {
		element.retain = 'email';
	});
	const checkbox = saver.getByRole('checkbox');
	await expect(checkbox).toBeVisible();
	await checkbox.focus();
	await page.keyboard.press('Space');
	await expect(checkbox).toBeChecked();
	await saver.evaluate((element) => {
		window.retainedCheckbox = element.querySelector(
			'[name="form-saver-retain"]',
		);
		window.retentionEvents = [];
		for (const name of ['input', 'change'])
			window.retainedCheckbox.addEventListener(name, () =>
				window.retentionEvents.push(name),
			);
		element.retainChoiceLabel = 'Conserver mes coordonnées';
	});
	await expect(checkbox).toHaveAccessibleName('Conserver mes coordonnées');
	await expect(checkbox).toBeFocused();
	await expect(checkbox).toBeChecked();
	expect(
		await checkbox.evaluate((input) => input === window.retainedCheckbox),
	).toBe(true);
	await saver.evaluate((element) => {
		const form = element.querySelector('form');
		form.addEventListener('submit', (event) => event.preventDefault(), {
			once: true,
		});
		form.dispatchEvent(
			new Event('submit', { bubbles: true, cancelable: true }),
		);
		window.dispatchEvent(new Event('pagehide'));
	});
	expect(
		await page.evaluate(() =>
			JSON.parse(localStorage.getItem('retention-test')),
		),
	).toEqual({
		email: [{ type: 'text', value: 'demo@example.test' }],
	});
	await saver.evaluate((element) => element.querySelector('form').reset());
	await expect(checkbox).not.toBeChecked();
	await page.keyboard.press('Space');
	await expect(checkbox).toBeChecked();
	expect(await page.evaluate(() => window.retentionEvents)).toEqual([
		'input',
		'change',
	]);
	await saver.evaluate((element) => {
		element.retain = '';
	});
	await expect(checkbox).toHaveCount(0);
});
