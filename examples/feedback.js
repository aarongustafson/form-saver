const bindings = new WeakMap();
const preparations = new WeakMap();
// The component accepts HTTP module URLs, not bundler-inlined data URLs.
const modules = new Map([
	[
		'../examples/assets/writing-help.js',
		new URL('./assets/writing-help.js?no-inline', import.meta.url),
	],
	[
		'../examples/assets/draft-storage.js',
		new URL('./assets/draft-storage.js?no-inline', import.meta.url),
	],
]);
for (const url of modules.values()) url.search = '';

export function prepareFeedback(root) {
	const errors = new WeakSet();
	const remember = (event) => {
		if (event.target.localName === 'form-saver') errors.add(event.target);
	};
	preparations.set(root, errors);
	root.addEventListener('form-saver-error', remember);
	return () => {
		root.removeEventListener('form-saver-error', remember);
		preparations.delete(root);
	};
}

export function mount(root) {
	const cleanups = [];
	for (const saver of root.querySelectorAll('form-saver')) {
		if (bindings.has(saver)) continue;
		const feedback = saver.querySelector('[role="status"]');
		if (!feedback?.dataset.error)
			throw new TypeError(
				'Draft feedback needs an authored recovery message.',
			);
		const report = () => {
			feedback.textContent = feedback.dataset.error;
		};
		saver.addEventListener('form-saver-error', report);
		bindings.set(saver, report);
		if (preparations.get(root)?.has(saver)) report();
		const module = modules.get(saver.getAttribute('script'));
		if (module) saver.setAttribute('script', module.href);
		cleanups.push(() => {
			saver.removeEventListener('form-saver-error', report);
			bindings.delete(saver);
		});
	}
	return () => cleanups.forEach((cleanup) => cleanup());
}
