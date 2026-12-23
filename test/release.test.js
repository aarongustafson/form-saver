import { execFileSync } from 'node:child_process';
import {
	cpSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file) => readFileSync(file, 'utf8');

describe('retained publishing contracts', () => {
	it('keeps the version updater, staging, and push automation', () => {
		const pkg = JSON.parse(read('package.json'));
		expect(pkg.scripts.version).toBe(
			'node scripts/update-demo-versions.js && npm run examples:build -- --stage && git add examples/esm/registration.html',
		);
		expect(pkg.scripts.postversion).toBe('git push --follow-tags');
		expect(read('examples/esm/registration.html')).toContain(
			`${pkg.name}@${pkg.version}/form-saver.js`,
		);
		expect(read('.github/workflows/publish.yml')).toContain('npm publish');
	});

	it.each(['9.8.7', '10.0.0-rc.1+build.2'])(
		'%s updates authored CDN pins and stages all generated outputs',
		(version) => {
			const root = resolve('.');
			const fixture = mkdtempSync(join(tmpdir(), 'saver-release-'));
			try {
				const index = JSON.parse(read('examples/index.json'));
				for (const file of [
					'scripts',
					'examples',
					'demo',
					...index.publicFiles,
				])
					cpSync(join(root, file), join(fixture, file), {
						recursive: true,
					});
				const pkg = JSON.parse(read('package.json'));
				pkg.version = version;
				writeFileSync(
					join(fixture, 'package.json'),
					JSON.stringify(pkg),
				);
				symlinkSync(
					join(root, 'node_modules'),
					join(fixture, 'node_modules'),
					'dir',
				);
				execFileSync('git', ['init', '-q'], { cwd: fixture });
				execFileSync('npm', ['run', 'version', '--ignore-scripts'], {
					cwd: fixture,
					stdio: 'pipe',
				});
				const pin = `form-saver@${version}/`;
				expect(
					readFileSync(
						join(fixture, 'examples/esm/registration.html'),
						'utf8',
					).split(pin),
				).toHaveLength(2);
				expect(
					readFileSync(join(fixture, 'demo/esm.html'), 'utf8').split(
						pin,
					),
				).toHaveLength(3);
				const staged = execFileSync(
					'git',
					['diff', '--cached', '--name-only'],
					{ cwd: fixture, encoding: 'utf8' },
				)
					.trim()
					.split('\n');
				for (const file of [
					'demo/index.html',
					'demo/esm.html',
					'demo/unpkg.html',
					'demo/behavior.html',
					'demo/encrypted.html',
					'demo/styles.css',
					'demo/example-behaviors.js',
					'examples/catalog.json',
					'examples/esm/registration.html',
					'examples/assets/writing-help.js',
					'examples/assets/draft-storage.js',
				])
					expect(staged).toContain(file);
			} finally {
				rmSync(fixture, { recursive: true, force: true });
			}
		},
	);

	it('keeps package exports and the published runtime/API files aligned', () => {
		const pkg = JSON.parse(read('package.json'));
		for (const file of [
			'form-saver.js',
			'form-saver.d.ts',
			'index.js',
			'define.js',
			'custom-elements.json',
		]) {
			expect(pkg.files).toContain(file);
			expect(read(file).length).toBeGreaterThan(0);
		}
		expect(pkg.exports['.'].import).toBe('./index.js');
		expect(pkg.exports['./form-saver.js'].import).toBe('./form-saver.js');
		expect(pkg.exports['.'].types).toBe('./form-saver.d.ts');
	});
});
