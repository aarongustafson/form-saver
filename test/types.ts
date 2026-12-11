import {
	FormSaverElement,
	type FormSaverErrorDetail,
	type FormSaverState,
	type FormSaverPayload,
	type FormSaverBehaviorModule,
} from '@aarongustafson/form-saver';

const saver = new FormSaverElement();
saver.retain = 'email';
saver.retainChoice = true;
saver.retainChoiceLabel = 'Remember';
saver.retainChoiceContainer = null;
saver.storageKey = undefined;
saver.script = null;
saver.beforeSave = async function (state) {
	const instance: FormSaverElement = this;
	console.log(instance);
	return { wrapped: state };
};
saver.beforeRestore = async function (_payload: FormSaverPayload) {
	const state: FormSaverState = { email: [{ type: 'text', value: '' }] };
	return state;
};
const result: void | Promise<void> = saver.saveFormState();
const restored: void | Promise<void> = saver.restoreFormState();
const listener = (event: CustomEvent<FormSaverErrorDetail>) => {
	const operation: FormSaverErrorDetail['operation'] = event.detail.operation;
	const error: unknown = event.detail.error;
	console.log(operation, error);
};
saver.addEventListener('form-saver:error', listener);
saver.removeEventListener('form-saver:error', listener);
saver.addEventListener('form-saver-error', listener);
saver.removeEventListener('form-saver-error', listener);
document.querySelector('form-saver')?.clearSavedData();
class CustomLoader extends FormSaverElement {
	override async loadModule(_url: string): Promise<FormSaverBehaviorModule> {
		return {
			initialize: (_element, { signal }) => {
				console.log(signal.aborted);
			},
		};
	}
}
console.log(result, restored, CustomLoader);
