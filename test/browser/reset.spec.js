import { expect, test } from '@playwright/test';

test('native user reset persists defaults after the default action and skips canceled resets', async ({
	page,
}) => {
	await page.route('**/reset-fixture', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: `<!doctype html><html lang="en"><body>
			<form-saver storage-key="reset-test"><form>
				<label>Message<input name="message" value="default"></label>
				<label><input name="choice" type="checkbox" checked>Choice</label>
				<button type="reset">Reset</button>
			</form></form-saver><script type="module" src="/define.js"></script></body></html>`,
		}),
	);
	await page.goto('/reset-fixture');
	await page.evaluate(() => customElements.whenDefined('form-saver'));
	const message = page.getByRole('textbox', { name: 'Message' });
	await message.fill('edited');
	await page.getByRole('checkbox').uncheck();
	await page.getByRole('button', { name: 'Reset' }).click();
	await expect(message).toHaveValue('default');
	await expect
		.poll(() =>
			page.evaluate(() => JSON.parse(localStorage.getItem('reset-test'))),
		)
		.toEqual({
			message: [{ type: 'text', value: 'default' }],
			choice: [{ type: 'checkbox', checked: true, value: 'on' }],
		});
	await page.evaluate(() => {
		const saver = document.querySelector('form-saver');
		const form = saver.querySelector('form');
		form.elements.message.value = 'kept on canceled reset';
		localStorage.setItem('reset-test', 'sentinel');
		form.addEventListener('reset', (event) => event.preventDefault(), {
			once: true,
		});
	});
	await page.getByRole('button', { name: 'Reset' }).click();
	await expect(message).toHaveValue('kept on canceled reset');
	await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
	expect(await page.evaluate(() => localStorage.getItem('reset-test'))).toBe(
		'sentinel',
	);
	await page.evaluate(() => {
		const saver = document.querySelector('form-saver');
		saver.querySelector('form').reset();
		saver.clearSavedData();
	});
	await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
	expect(
		await page.evaluate(() => localStorage.getItem('reset-test')),
	).toBeNull();
	await page.evaluate(() => {
		document.querySelector('form-saver form').reset();
		window.dispatchEvent(new Event('pagehide'));
	});
	expect(
		await page.evaluate(
			() =>
				JSON.parse(localStorage.getItem('reset-test')).message[0].value,
		),
	).toBe('default');
	for (const flush of ['debounce', 'pagehide']) {
		await page.evaluate((mode) => {
			const form = document.querySelector('form-saver form');
			localStorage.removeItem('reset-test');
			form.elements.message.value = `pending ${mode}`;
			form.elements.message.dispatchEvent(
				new Event('input', { bubbles: true }),
			);
			form.addEventListener('reset', (event) => event.preventDefault(), {
				once: true,
			});
			form.reset();
			if (mode === 'pagehide')
				window.dispatchEvent(new Event('pagehide'));
		}, flush);
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						JSON.parse(localStorage.getItem('reset-test'))
							?.message[0].value,
				),
			)
			.toBe(`pending ${flush}`);
	}
	for (const source of ['edit', 'reset']) {
		await page.evaluate((mode) => {
			const saver = document.querySelector('form-saver');
			const form = saver.querySelector('form');
			saver.removeAttribute('data-save-pending');
			saver.removeAttribute('data-storage-at-checkpoint');
			saver.beforeSave = (state) =>
				new Promise((resolve) => {
					form.addEventListener('reset', () => resolve(state), {
						once: true,
					});
					form.addEventListener(
						'reset',
						(event) => {
							event.preventDefault();
							window.dispatchEvent(new Event('pagehide'));
							queueMicrotask(() => {
								saver.setAttribute(
									'data-storage-at-checkpoint',
									localStorage.getItem('reset-test')
										? 'saved'
										: 'pending',
								);
							});
						},
						{
							once: true,
						},
					);
					saver.setAttribute('data-save-pending', '');
				});
			localStorage.removeItem('reset-test');
			form.elements.message.value = 'async edit';
			if (mode === 'edit') {
				form.elements.message.dispatchEvent(
					new Event('input', { bubbles: true }),
				);
			} else {
				form.reset();
			}
		}, source);
		await expect(page.locator('form-saver')).toHaveAttribute(
			'data-save-pending',
			'',
		);
		await page.getByRole('button', { name: 'Reset' }).click();
		await expect(page.locator('form-saver')).toHaveAttribute(
			'data-storage-at-checkpoint',
			'saved',
		);
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						JSON.parse(localStorage.getItem('reset-test'))
							?.message[0].value,
				),
			)
			.toBe(source === 'edit' ? 'async edit' : 'default');
	}
});
