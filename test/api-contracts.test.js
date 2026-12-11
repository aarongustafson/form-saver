import { readFileSync, existsSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { FormSaverElement } from '../form-saver.js';

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

it.each([
	['read', '_readFromStorage', 'restoreFormState'],
	['write', '_saveToStorage', 'saveFormState'],
	['remove', '_removeFromStorage', 'clearSavedData'],
])(
	'delivers one canonical and legacy %s error without changing native fields',
	async (operation, method, command) => {
		const element = document.createElement('form-saver');
		element.storageKey = 'error-contract';
		element.innerHTML =
			'<form><input name="message" value="keep this"></form>';
		document.body.append(element);
		await Promise.resolve();
		const input = element.querySelector('input');
		input.focus();
		const error = new Error('Storage unavailable');
		const legacy = vi.fn();
		const canonical = vi.fn();
		document.body.addEventListener('form-saver-error', legacy, {
			once: true,
		});
		document.body.addEventListener('form-saver:error', canonical, {
			once: true,
		});
		vi.spyOn(FormSaverElement, method).mockImplementation(() => {
			throw error;
		});
		element[command]();
		for (const listener of [legacy, canonical]) {
			expect(listener).toHaveBeenCalledOnce();
			const event = listener.mock.calls[0][0];
			expect(event.target).toBe(element);
			expect(event.detail).toEqual({ operation, error });
			expect(event.bubbles).toBe(true);
			expect(event.composed).toBe(true);
			expect(event.cancelable).toBe(false);
		}
		expect(input.value).toBe('keep this');
		expect(document.activeElement).toBe(input);
	},
);

it('describes class-only root and automatic registration exports with published declarations', async () => {
	const manifest = JSON.parse(readFileSync('custom-elements.json', 'utf8'));
	const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(manifest.readme ?? '').not.toMatch(/^[^\n]+\.md$/iu);
	const root = manifest.modules.find((module) => module.path === 'index.js');
	const define = manifest.modules.find(
		(module) => module.path === 'define.js',
	);
	expect(root?.exports).toEqual([
		{
			kind: 'js',
			name: 'FormSaverElement',
			declaration: { name: 'FormSaverElement', module: 'form-saver.js' },
		},
	]);
	expect(define?.exports).toContainEqual({
		kind: 'custom-element-definition',
		name: 'form-saver',
		declaration: { name: 'FormSaverElement', module: 'form-saver.js' },
	});
	expect(pkg.exports['./define.js'].types).toBe('./define.d.ts');
	expect(pkg.files).toContain('define.d.ts');
	expect(existsSync('define.d.ts')).toBe(true);
	expect((await import('../index.js')).FormSaverElement).toBe(
		FormSaverElement,
	);
});
