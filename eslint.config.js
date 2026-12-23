import eslintConfig from '@open-wc/eslint-config';
import eslintConfigPrettier from 'eslint-config-prettier';

export default [
	...eslintConfig,
	eslintConfigPrettier,
	{
		ignores: [
			'node_modules/**',
			'coverage/**',
			'demo/**',
			'_site/**',
			'test/types*.ts',
		],
	},
	{
		files: ['scripts/*.js'],
		rules: {
			'import-x/no-extraneous-dependencies': [
				'error',
				{ devDependencies: true },
			],
		},
	},
];
