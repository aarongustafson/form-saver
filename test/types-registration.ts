import { defineComponentName } from '@aarongustafson/form-saver/define.js';

const defined: boolean = defineComponentName();
const saver = document.createElement('form-saver');
saver.retainChoiceLabel = 'Remember';
const result: void | Promise<void> = saver.restoreFormState();
saver.addEventListener('form-saver:error', (event) => {
	const operation: string = event.detail.operation;
	const error: unknown = event.detail.error;
	console.log(operation, error);
});
console.log(defined, result);
