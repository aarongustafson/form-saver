import { ESLint } from 'eslint';
import eslintConfig from '@open-wc/eslint-config';
import { expect, it } from 'vitest';

const createLinter = (fix = false) =>
	new ESLint({
		overrideConfigFile: true,
		fix,
		overrideConfig: [
			...eslintConfig,
			{
				files: ['**/*.html'],
				languageOptions: { sourceType: 'script' },
				rules: { 'no-undef': 'error', 'no-extra-semi': 'error' },
			},
		],
	});

it('reports inline script diagnostics at their original HTML location', async () => {
	const [result] = await createLinter().lintText(
		'<h1>Unchanged</h1>\n<script>\n  missingName();\n</script>\n',
		{ filePath: 'test/inline-script.html' },
	);
	expect(
		result.messages.map(({ ruleId, line, column }) => ({
			ruleId,
			line,
			column,
		})),
	).toEqual([{ ruleId: 'no-undef', line: 3, column: 3 }]);
});

it('fixes inline scripts without changing HTML or losing shared script scope', async () => {
	const source = [
		'<h1 data-value="a > b">&amp; unchanged</h1>',
		'<script>',
		'var sharedValue = 1;;',
		'</script>',
		'<script>',
		'document.title = String(sharedValue);',
		'</script>',
		'',
	].join('\n');
	const [result] = await createLinter(true).lintText(source, {
		filePath: 'test/inline-script.html',
	});
	expect(result.messages).toEqual([]);
	expect(result.output).toBe(source.replace('1;;', '1;'));
});

it.each([
	{
		name: 'accepts descriptive image alternatives',
		image: '<img src="orchid.png" alt="A purple orchid">',
		rules: [],
	},
	{
		name: 'reports missing image alternatives',
		image: '<img src="orchid.png">',
		rules: ['lit-a11y/alt-text'],
	},
])(
	'$name when template text contains unpaired surrogates',
	async ({ image, rules }) => {
		const [result] = await createLinter().lintText(
			'html`<span>\uDC00\uDC00</span>' + image + '`;',
			{ filePath: 'test/lint-template.js' },
		);
		expect(result.messages.map(({ ruleId }) => ruleId)).toEqual(rules);
	},
);
