import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { forEachChild, parse as parseShell } from 'unbash';
import { expect, it } from 'vitest';
import { parse as parseYaml, stringify } from 'yaml';

const pullRequestEvent = (event) =>
	new RegExp(`(?:\\[|,)\\s*${event}\\s*(?=,|\\])`);
const draftJobGate =
	/^ {8}if: github\.event_name != 'pull_request' \|\| !github\.event\.pull_request\.draft$/m;

const strictNpmInstall = [
	'npm',
	'ci',
	'--strict-allow-scripts',
	'--allow-git=none',
	'--allow-remote=none',
];
const npmRunnerSelection = `\${{ fromJSON(github.event_name == 'workflow_dispatch' && inputs.run_macos && '["ubuntu-latest", "macos-latest"]' || '["ubuntu-latest"]') }}`;
const assertNpmRunnerSelection = (workflow) => {
	expect(workflow.on.workflow_dispatch.inputs.run_macos).toMatchObject({
		type: 'boolean',
		default: false,
	});
	const job = workflow.jobs['npm-12'];
	expect(job.strategy.matrix).toEqual({ os: npmRunnerSelection });
	expect(job['runs-on']).toBe('${{ matrix.os }}');
	expect(job['continue-on-error']).toBeUndefined();
};
const reviewedRunCommands = [
	['npm', 'run', 'lint'],
	['npm', 'run', 'test:run'],
	['npm', 'run', 'test:coverage'],
	['npm', 'run', 'test:types'],
	['npm', 'run', 'pages:build'],
	[
		'npm',
		'run',
		'test:browser',
		'--',
		'--workers=1',
		'--global-timeout=600000',
	],
	[
		'npm',
		'run',
		'test:browser',
		'--',
		'--workers=1',
		'--global-timeout=600000',
		'--reporter=dot,json',
	],
];
const matrixRunConditions = {
	lint: "matrix.node-version == '24.x'",
	'test:run': "matrix.node-version != '22.x'",
	'test:coverage': "matrix.node-version == '22.x'",
};
const dryRunPublishCondition =
	"github.event_name == 'workflow_dispatch' && github.event.inputs.publish_mode != 'publish'";
const publishCondition =
	"github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && github.event.inputs.publish_mode == 'publish')";
const reviewedTagScript = `expected_tag="v$(node -p "require('./package.json').version")"
test "$GITHUB_REF_NAME" = "$expected_tag"`;
const reviewedVersionScript = `package_name="$(node -p "require('./package.json').name")"
package_version="$(node -p "require('./package.json').version")"
if npm view "$package_name@$package_version" version >/dev/null 2>&1; then
  echo "published=true" >> "$GITHUB_OUTPUT"
else
  echo "published=false" >> "$GITHUB_OUTPUT"
fi`;
const reviewedReadmeCommands = [
	[
		'echo',
		'<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>list-filter</title><style>body{max-width:800px;margin:2rem auto;padding:0 1rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}code{background:#f4f4f4;padding:2px 6px;border-radius:3px}pre{background:#f4f4f4;padding:1rem;border-radius:5px;overflow-x:auto}pre code{background:none;padding:0}</style></head><body>',
	],
	['npm', 'exec', '--no', '--', 'marked', 'README.md'],
	['echo', '</body></html>'],
];
const shellCommands = (script) => {
	expect(script).not.toContain('${{');
	const reviewedScript = script.replace(/\n$/, '');
	if (reviewedScript === reviewedTagScript) return [['tag-check']];
	if (reviewedScript === reviewedVersionScript) return [['package-version']];
	const commands = [];
	const root = parseShell(script);
	expect(root.errors ?? []).toEqual([]);
	for (const statement of root.commands) {
		expect(statement.type).toBe('Statement');
		expect(statement.command.type).toBe('Command');
	}
	const conversion =
		root.commands.length === 3 &&
		root.commands[0].command.name?.value === 'echo' &&
		root.commands[2].command.name?.value === 'echo' &&
		script.slice(
			root.commands[1].command.pos,
			root.commands[1].command.end,
		) === 'npm exec --no -- marked README.md >> index.html';
	if (conversion)
		expect(
			root.commands.map(({ command }) => [
				command.name.value,
				...command.suffix
					.filter((node) => node.type === 'Word')
					.map((word) => word.value),
			]),
		).toEqual(reviewedReadmeCommands);
	const statements = [];
	forEachChild(root, (node) => {
		if (node.type === 'Statement') statements.push(node);
	});
	const visit = (node, ancestors = []) => {
		if (node.errors) expect(node.errors).toEqual([]);
		expect(['AnsiCQuoted', 'LocaleString']).not.toContain(node.type);
		if (node.type === 'Command') {
			expect(node.name).toBeDefined();
			const words = [
				node.name,
				...node.suffix.filter((item) => item.type === 'Word'),
			].map((word) => word.value);
			expect(node.prefix).toEqual([]);
			expect(['npm', 'echo', 'printf', 'cat', 'rm']).toContain(words[0]);
			if (words[0] === 'printf') expect(words[1]).toBe('%s\\n');
			expect(ancestors.map((node) => node.type)).toEqual([
				'Script',
				'Statement',
			]);
			expect(ancestors[1].background).toBeUndefined();
			const redirects = node.suffix.filter(
				(node) => node.type !== 'Word',
			);
			if (words[0] === 'cat') {
				expect(words).toEqual(['cat']);
				expect(statements).toHaveLength(1);
				expect(redirects).toHaveLength(1);
				expect(redirects[0]).toMatchObject({
					type: 'HereDoc',
					operator: '<<',
					descriptor: undefined,
					delimiter: { quoted: true },
				});
			} else if (conversion && ['npm', 'echo'].includes(words[0])) {
				expect(
					redirects.map((node) => script.slice(node.pos, node.end)),
				).toEqual([
					node === root.commands[0].command
						? '> index.html'
						: '>> index.html',
				]);
			} else expect(redirects).toEqual([]);
			if (words[0] === 'rm')
				expect(words).toEqual(['rm', '-r', 'node_modules']);
			if (['npm', 'rm'].includes(words[0])) {
				if (words[1] === 'exec' && conversion)
					expect(statements).toHaveLength(3);
				else expect(statements).toHaveLength(1);
				commands.push(words);
			}
		}
		forEachChild(node, (child) => visit(child, [...ancestors, node]));
	};
	visit(root);
	return commands;
};
const assertCiInstallPolicy = (
	workflow,
	manifest = JSON.parse(readFileSync('package.json', 'utf8')),
	publishing = false,
) => {
	const { packageManager, allowScripts } = manifest;
	expect(packageManager).toMatch(/^npm@12\.\d+\.\d+$/);
	expect(allowScripts).toMatchObject({
		fsevents: false,
		'unrs-resolver': false,
	});
	for (const [name, approved] of Object.entries(allowScripts))
		if (approved === true) expect(name).not.toContain('*');
	const parsed = parseYaml(workflow);
	if (publishing) {
		expect(parsed.on?.push?.tags).toEqual(['v*']);
		expect(
			parsed.on?.workflow_dispatch?.inputs?.publish_mode?.default,
		).toBe('dry-run');
		expect(
			parsed.on?.workflow_dispatch?.inputs?.publish_mode?.options,
		).toEqual(['dry-run', 'publish']);
	}
	let hasProductionPublish = false;
	for (const [name, job] of Object.entries(parsed.jobs)) {
		if (publishing) expect(job.if).toBeUndefined();
		if (['npm-12', 'browser'].includes(name))
			expect(job.if).toBe(
				"github.event_name != 'pull_request' || !github.event.pull_request.draft",
			);
		let nodeReady = false;
		let pinned = false;
		let installed = false;
		let hasInstall = false;
		let tagChecked = false;
		let versionChecked = false;
		let requiresInstall = job.steps.some((step) =>
			step.uses?.startsWith('actions/setup-node@'),
		);
		if (name === 'npm-12') {
			assertNpmRunnerSelection(parsed);
		}
		for (const step of job.steps) {
			if (step.uses?.startsWith('actions/setup-node@')) {
				pinned = false;
				installed = false;
				if (name === 'npm-12') {
					expect(step.with['node-version']).toBe('26.x');
					expect(step.if).toBeUndefined();
					expect(step['continue-on-error']).toBeUndefined();
					nodeReady = true;
				}
			}
			for (const entry of Object.entries({
				...parsed.env,
				...job.env,
				...step.env,
			})) {
				expect(entry).toEqual([
					'PLAYWRIGHT_JSON_OUTPUT_NAME',
					'playwright-report/browser-results.json',
				]);
				expect(step.run).toBe(
					'npm run test:browser -- --workers=1 --global-timeout=600000 --reporter=dot,json',
				);
			}
			if (step.run === undefined) continue;
			expect(typeof step.run).toBe('string');
			expect(step['continue-on-error']).toBeUndefined();
			expect(job['continue-on-error']).toBeUndefined();
			expect(step.shell).toBeUndefined();
			expect(job.defaults?.run?.shell).toBeUndefined();
			expect(parsed.defaults?.run?.shell).toBeUndefined();
			const directory =
				step['working-directory'] ??
				job.defaults?.run?.['working-directory'] ??
				parsed.defaults?.run?.['working-directory'] ??
				'.';
			expect(typeof directory).toBe('string');
			const rootDirectory = directory.replace(
				/^\$\{\{\s*github\.workspace\s*\}\}(?=\/|$)/,
				'.',
			);
			expect(rootDirectory).not.toContain('${{');
			expect(rootDirectory.split('/')).not.toContain('..');
			expect(resolve(rootDirectory)).toBe(resolve());
			for (const command of shellCommands(step.run)) {
				if (name === 'npm-12') expect(nodeReady).toBe(true);
				if (command[0] === 'tag-check') {
					expect(step.if).toBe("github.event_name == 'push'");
					tagChecked = true;
					continue;
				}
				if (command[0] === 'package-version') {
					expect(step.if).toBeUndefined();
					expect(step.id).toBe('package-version');
					versionChecked = true;
					continue;
				}
				if (command[0] === 'rm') {
					expect(step.if).toBeUndefined();
					installed = false;
					continue;
				}
				if (['run', 'publish', 'exec'].includes(command[1]))
					expect(installed).toBe(true);
				if (command[1] === 'run') {
					expect(reviewedRunCommands).toContainEqual(command);
					expect(step.if).toBe(
						name === 'test'
							? matrixRunConditions[command[2]]
							: undefined,
					);
					requiresInstall = true;
					continue;
				}
				if (command[1] === 'publish') {
					if (command[2] === '--dry-run') {
						expect(command).toEqual([
							'npm',
							'publish',
							'--dry-run',
							'--access',
							'public',
						]);
						expect(step.if).toBe(dryRunPublishCondition);
					} else {
						expect(tagChecked).toBe(true);
						expect(command).toEqual([
							'npm',
							'publish',
							'--provenance',
							'--access',
							'public',
						]);
						expect([
							publishCondition,
							`(${publishCondition}) && steps.package-version.outputs.published != 'true'`,
						]).toContain(step.if);
						if (step.if !== publishCondition)
							expect(versionChecked).toBe(true);
						hasProductionPublish = true;
					}
					requiresInstall = true;
					continue;
				}
				expect(step.if).toBeUndefined();
				if (command[1] === 'exec') {
					requiresInstall = true;
					expect(command).toEqual([
						'npm',
						'exec',
						'--no',
						'--',
						'marked',
						'README.md',
					]);
					continue;
				}
				if (name === 'npm-12' && command[1] === 'install') {
					expect(command).toEqual([
						'npm',
						'install',
						'-g',
						packageManager,
						'--ignore-scripts',
					]);
					pinned = true;
				} else if (name === 'npm-12') {
					expect(pinned).toBe(true);
					expect(command).toEqual(strictNpmInstall);
					installed = true;
					hasInstall = true;
				} else {
					expect(command).toEqual(['npm', 'ci', '--ignore-scripts']);
					installed = true;
					hasInstall = true;
				}
			}
		}
		if (requiresInstall || name === 'npm-12') expect(hasInstall).toBe(true);
		if (name === 'npm-12') expect(nodeReady).toBe(true);
	}
	if (publishing) expect(hasProductionPublish).toBe(true);
};

const isProductionPublishStep = (step) =>
	typeof step.run === 'string' &&
	shellCommands(step.run).some(
		(command) =>
			command[0] === 'npm' &&
			command[1] === 'publish' &&
			command[2] === '--provenance',
	);
const publishingFixture = () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/publish.yml', 'utf8'),
	);
	const entry = Object.entries(workflow.jobs).find(([, job]) =>
		job.steps.some(isProductionPublishStep),
	);
	expect(entry, 'A production publishing job is required.').toBeDefined();
	const [id, job] = entry;
	workflow.jobs[`${id}-fixture`] = job;
	delete workflow.jobs[id];
	return {
		workflow,
		job,
		assertPolicy: () =>
			assertCiInstallPolicy(stringify(workflow), undefined, true),
	};
};

it('runs CI for pull requests targeting any branch, including stacked PRs', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const trigger = workflow.match(
		/^ {4}pull_request:([^\n]*(?:\n {8}[^\n]*)*)/m,
	);
	expect(trigger).not.toBeNull();
	expect(trigger[1]).not.toMatch(/branches(?:-ignore)?:/);
	expect(trigger[1]).toContain('types:');
	for (const event of [
		'opened',
		'synchronize',
		'reopened',
		'ready_for_review',
		'converted_to_draft',
	])
		expect(trigger[1]).toMatch(pullRequestEvent(event));
});

it('keeps draft checks small without dropping full ready, main, or manual checks', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const triggers = workflow.match(/^on:\n(?:[ \t].*\n|\n)*/m)?.[0];
	expect(triggers).toBeDefined();
	expect(triggers).toMatch(/^ {4}push:\n {8}branches: \[main\]$/m);
	expect(triggers).toMatch(/^ {4}workflow_dispatch:$/m);
	expect(workflow).toContain(
		`node-version: \${{ fromJSON(github.event_name == 'pull_request' && github.event.pull_request.draft && '["24.x"]' || '["22.x", "24.x", "26.x"]') }}`,
	);
	const jobs = ['browser'];
	if (workflow.includes('\n    npm-12:\n')) jobs.push('npm-12');
	for (const job of jobs) {
		const body = workflow
			.split(new RegExp(`^    ${job}:\\s*$`, 'm'))[1]
			?.split(/^    [\w-]+:\s*$/m)[0];
		expect(body, job).toMatch(draftJobGate);
	}
	expect(workflow).toContain(
		"group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.run_attempt == 1 && github.event.pull_request.number || github.run_id }}",
	);
	expect(workflow).toContain(
		"cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
	);
});

it('runs lint once and uses coverage instead of a duplicate unit run', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const testJob = workflow
		.split(/^    test:\s*$/m)[1]
		.split(/^    [\w-]+:\s*$/m)[0];
	expect(testJob).toMatch(
		/name: Run linter\n\s+if: matrix\.node-version == '24\.x'\n\s+run: npm run lint/,
	);
	expect(testJob).toMatch(
		/name: Run tests\n\s+if: matrix\.node-version != '22\.x'\n\s+run: npm run test:run/,
	);
	expect(testJob).toMatch(
		/run: npm run test:coverage\n\s+if: matrix\.node-version == '22\.x'/,
	);
	expect(testJob).toMatch(/^ {8}timeout-minutes: 10$/m);
	expect(testJob).toMatch(/^ {12}fail-fast: false$/m);
	const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
	if (Object.hasOwn(scripts, 'test:types')) {
		expect(testJob).toMatch(/^ {14}run: npm run test:types$/m);
		expect(testJob.indexOf('run: npm run test:coverage')).toBeLessThan(
			testJob.indexOf('run: npm run test:types'),
		);
	}
});

it('does not mistake reopened for the opened event', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const withoutOpened = workflow.replace(/^\s+opened,\r?\n/m, '');
	expect(withoutOpened).not.toMatch(pullRequestEvent('opened'));
});

it('does not mistake a step-level draft guard for a job-level guard', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const body = workflow
		.split(/^    browser:\s*$/m)[1]
		.split(/^    [\w-]+:\s*$/m)[0];
	const gate = body.match(/^ {8}if: .+$/m)[0].trim();
	const stepGated = body
		.replace(/^ {8}if: .+\n/m, '')
		.replace(/^( {12}- uses: .+)$/m, `$1\n              ${gate}`);
	expect(stepGated).not.toMatch(draftJobGate);
});

it('checks a clean npm 12 install with unreviewed scripts rejected', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const job = parseYaml(workflow).jobs['npm-12'];
	expect(job, 'A separate npm 12 job is required.').toBeDefined();
	assertNpmRunnerSelection(parseYaml(workflow));
	expect(job['runs-on']).toBe('${{ matrix.os }}');
	const node = job.steps.find((step) =>
		step.uses?.startsWith('actions/setup-node@'),
	);
	expect(node.with['node-version']).toBe('26.x');
	const commands = job.steps.flatMap((step) =>
		step.run ? shellCommands(step.run) : [],
	);
	const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(commands).toContainEqual([
		'npm',
		'install',
		'-g',
		packageManager,
		'--ignore-scripts',
	]);
	expect(commands).toContainEqual(strictNpmInstall);
	expect(commands).toContainEqual(['npm', 'run', 'lint']);
	expect(commands).toContainEqual(['npm', 'run', 'test:run']);
	assertCiInstallPolicy(workflow);
});

it('keeps Linux npm 12 automatic and macOS explicitly opt-in for manual runs', () => {
	assertNpmRunnerSelection(
		parseYaml(readFileSync('.github/workflows/ci.yml', 'utf8')),
	);
});

it.each([
	'default enabled',
	'untyped input',
	'automatic macOS',
	'ignored failures',
])('rejects optional macOS policy regressions: %s', (mode) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.on.workflow_dispatch = {
		inputs: { run_macos: { type: 'boolean', default: false } },
	};
	workflow.jobs['npm-12'].strategy.matrix = { os: npmRunnerSelection };
	if (mode === 'default enabled')
		workflow.on.workflow_dispatch.inputs.run_macos.default = true;
	if (mode === 'untyped input')
		delete workflow.on.workflow_dispatch.inputs.run_macos.type;
	if (mode === 'automatic macOS')
		workflow.jobs['npm-12'].strategy.matrix.os = [
			'ubuntu-latest',
			'macos-latest',
		];
	if (mode === 'ignored failures')
		workflow.jobs['npm-12']['continue-on-error'] = true;
	expect(() => assertNpmRunnerSelection(workflow)).toThrow();
});

it('enforces the install policy in CI, Pages, and publishing workflows', () => {
	for (const name of ['ci', 'pages', 'publish'])
		assertCiInstallPolicy(
			readFileSync(`.github/workflows/${name}.yml`, 'utf8'),
			undefined,
			name === 'publish',
		);
});

it('keeps dependency caching disabled in privileged publishing jobs', () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/publish.yml', 'utf8'),
	);
	const setup = Object.values(workflow.jobs).flatMap((job) =>
		job.steps.filter((step) =>
			step.uses?.startsWith('actions/setup-node@'),
		),
	);
	expect(setup.length).toBeGreaterThan(0);
	for (const step of setup) {
		expect(step.with['package-manager-cache']).toBe(false);
		expect(step.with.cache ?? '').toBe('');
	}
});

it('checks installs even when YAML run values are quoted', () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	expect(() =>
		assertCiInstallPolicy(
			stringify(workflow, { defaultStringType: 'QUOTE_DOUBLE' }),
		),
	).not.toThrow();
	workflow.jobs['npm-12'].steps.push({ run: 'npm ci' });
	expect(() =>
		assertCiInstallPolicy(
			stringify(workflow, { defaultStringType: 'QUOTE_DOUBLE' }),
		),
	).toThrow();
});

it.each([
	['before pinned npm', 'npm ci', 0],
	['after pinned npm', 'npm ci', -1],
	['strict before pinned npm', strictNpmInstall.join(' '), 0],
	['local npm install', 'npm install', -1],
	['continued subcommand', 'npm c\\\ni', -1],
	['add alias', 'npm add example', -1],
	['in alias', 'npm in', -1],
	['ins alias', 'npm ins', -1],
	['clean-install alias', 'npm clean-install', -1],
	['leading npm option', 'npm --prefix . ci', -1],
	['script-enabling npm option', 'npm --ignore-scripts=false ci', -1],
	['shell assignment', 'NPM_CONFIG_IGNORE_SCRIPTS=false npm ci', -1],
	['env wrapper', 'env npm ci', -1],
	['sudo wrapper', 'sudo npm ci', -1],
	['shell payload', "sh -c 'npm ci'", -1],
	['Bash payload', "bash -lc 'npm ci'", -1],
	['wrapped shell payload', "env bash -c 'npm ci'", -1],
	['absolute shell payload', "/bin/bash -c 'npm ci'", -1],
	['unreviewed npx download', 'npx --yes --package=example example', -1],
	['nested diagnostic command', 'echo "$(npm ci)"', -1],
	['eval payload', "eval 'npm ci'", -1],
	['builtin eval payload', "builtin eval 'npm ci'", -1],
	['command eval payload', "command eval 'npm ci'", -1],
	['shell stdin string', "bash <<< 'npm ci'", -1],
	['shell stdin document', "bash <<'SH'\nnpm ci\nSH", -1],
	[
		'Node evaluation',
		`node -e "require('child_process').execSync('npm ci')"`,
		-1,
	],
	['Python evaluation', `python -c "import os; os.system('npm ci')"`, -1],
	['unreviewed executable', 'unreviewed-workflow-command', -1],
	['unreviewed npm task', 'npm run unreviewed-task', -1],
	['unreviewed npm query', 'npm view example dist.tarball', -1],
	['diagnostic file output', 'printf data > package.json', -1],
	['persistent environment output', 'echo data >> "$GITHUB_ENV"', -1],
	['redirected heredoc', "cat <<'TEXT' > package.json\ndata\nTEXT\n", -1],
	['unquoted heredoc', 'cat <<TEXT\n$GITHUB_ENV\nTEXT\n', -1],
	['standalone redirection', '> package.json', -1],
	['assignment-only redirection', 'A=1 > package.json', -1],
	['Actions expression', "echo '${{ env.COMMAND }}'", -1],
	[
		'Actions expression in a quoted heredoc',
		"cat <<'TEXT'\n${{ env.COMMAND }}\nTEXT\n",
		-1,
	],
	[
		'printf variable assignment',
		"printf -v 'items[$(npm ci)]' '%s' value",
		-1,
	],
	['background consumer', 'npm run lint &', -1],
	['piped consumer', 'npm run lint | cat', -1],
	['conditional consumer', 'if printf ready; then npm run lint; fi', -1],
	['ignored consumer failure', 'npm run lint || printf ignored', -1],
	['piped local tool', 'npm exec --no -- marked README.md | cat', -1],
	[
		'prefixed metadata reader',
		`NODE_OPTIONS='--import=data:text/javascript,console.log(1)' node -p "require('./package.json').version"`,
		-1,
	],
	['shell control flow', 'if true; then npm ci; fi', -1],
	['multiline install', 'echo preparing\nnpm ci', -1],
	['chained install', 'echo preparing && npm ci', -1],
	['continued install', 'npm \\\n ci', -1],
	['comment before install', '# preparing \\\nnpm ci', -1],
	[
		'escaped backslash before install',
		['echo \\\\', 'npm ci'].join('\n'),
		-1,
	],
])('rejects an unsafe install: %s', (_label, run, index) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.jobs['npm-12'].steps.splice(index, 0, { run });
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it.each([
	['echo npm', []],
	['echo npm setup skipped', []],
	["printf '%s\\n' npm", []],
	["printf '%s\\n' 'informational text\nnpm ci'", []],
	["cat <<'TEXT'\nnpm ci\nTEXT\n", []],
	[strictNpmInstall.join(' \\\n '), [strictNpmInstall]],
])(
	'accepts shell text and valid continued strict commands: %s',
	(run, expected) => {
		expect(shellCommands(run)).toEqual(expected);
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		workflow.jobs['npm-12'].steps.push({ run });
		expect(() => assertCiInstallPolicy(stringify(workflow))).not.toThrow();
	},
);

it.each(['npm install -g ', 'npm ci '])(
	'requires an unconditional install step: %s',
	(command) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const step = workflow.jobs['npm-12'].steps.find((item) =>
			item.run?.startsWith(command),
		);
		step.if = '${{ false }}';
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each([
	[
		'conditional bootstrap',
		'npm install -g ',
		(run) => `if false; then ${run}; fi`,
	],
	[
		'conditional strict install',
		'npm ci ',
		(run) => `if false; then ${run}; fi`,
	],
	['ignored install failure', 'npm ci ', (run) => `${run} || true`],
	['background install', 'npm ci ', (run) => `${run} &`],
	['piped install', 'npm ci ', (run) => `${run} | cat`],
	[
		'disabled shell errors',
		'npm ci ',
		(run) => `set +e; ${run}; echo ignored`,
	],
	['printed bootstrap', 'npm install -g ', (run) => `env echo ${run}`],
])(
	'requires an executed, failure-propagating install: %s',
	(_label, prefix, replace) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const step = workflow.jobs['npm-12'].steps.find((step) =>
			step.run?.startsWith(prefix),
		);
		step.run = replace(step.run);
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each([
	['deleted install', null],
	['unlisted wrapper', 'timeout 5 npm ci'],
	['absolute npm path', '/usr/bin/npm ci'],
	['nested npm exec', 'npm exec --no -- npm ci'],
	['shell npm exec', 'npm exec --no -- sh -c "npm ci"'],
])('requires the approved deployment install: %s', (_label, replacement) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/pages.yml', 'utf8'),
	);
	const job = Object.values(workflow.jobs).find((job) =>
		job.steps.some((step) => step.run === 'npm ci --ignore-scripts'),
	);
	if (replacement === null)
		job.steps = job.steps.filter(
			(step) => step.run !== 'npm ci --ignore-scripts',
		);
	else job.steps.push({ run: replacement });
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it.each(['job error tolerance', 'custom error-tolerant shell'])(
	'requires normal install failure handling: %s',
	(mode) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const job = workflow.jobs['npm-12'];
		if (mode === 'job error tolerance') job['continue-on-error'] = true;
		else
			job.steps.find((step) => step.run?.startsWith('npm ci ')).shell =
				'bash {0}';
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each([
	['npm run pages:build', undefined],
	[
		'npm publish --dry-run --access public',
		"github.event_name == 'workflow_dispatch' && github.event.inputs.publish_mode != 'publish'",
	],
	['npm exec --no -- marked README.md', undefined],
])('requires dependencies before a consuming command: %s', (run, condition) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/pages.yml', 'utf8'),
	);
	const job = Object.values(workflow.jobs).find((job) =>
		job.steps.some((step) => step.run === 'npm ci --ignore-scripts'),
	);
	const install = job.steps.findIndex(
		(step) => step.run === 'npm ci --ignore-scripts',
	);
	const step = condition === undefined ? { run } : { run, if: condition };
	job.steps.splice(install + 1, 0, step);
	expect(() => assertCiInstallPolicy(stringify(workflow))).not.toThrow();
	job.steps.splice(install + 1, 1);
	job.steps.splice(install, 0, step);
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it.each([
	['if', '${{ false }}'],
	['continue-on-error', true],
	['shell', 'bash {0}'],
])('requires reviewed consumer execution settings: %s', (setting, value) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	const step = workflow.jobs['npm-12'].steps.find(
		(step) => step.run === 'npm run lint',
	);
	step[setting] = value;
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it('retains the dry-run flag in the manual publishing command', () => {
	const { job, assertPolicy } = publishingFixture();
	const step = job.steps.find(
		(step) => step.run === 'npm publish --dry-run --access public',
	);
	step.run = 'npm publish --access public';
	expect(assertPolicy).toThrow();
});

it.each(['workflow', 'job', 'step'])(
	'requires repository-root dependency commands with %s directory settings',
	(scope) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const job = workflow.jobs['npm-12'];
		if (scope === 'workflow')
			workflow.defaults = {
				run: { 'working-directory': 'other-package' },
			};
		else if (scope === 'job')
			job.defaults = { run: { 'working-directory': 'other-package' } };
		else
			job.steps.find((step) => step.run?.startsWith('npm ci '))[
				'working-directory'
			] = 'other-package';
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each(['.', './', '${{ github.workspace }}'])(
	'honors repository-root step directory overrides: %s',
	(directory) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const job = workflow.jobs['npm-12'];
		job.defaults = { run: { 'working-directory': 'other-package' } };
		for (const step of job.steps)
			if (step.run) step['working-directory'] = directory;
		expect(() => assertCiInstallPolicy(stringify(workflow))).not.toThrow();
	},
);

it.each(['22.x', '26.x'])(
	'requires re-pinning npm after another Node setup: %s',
	(version) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const steps = workflow.jobs['npm-12'].steps;
		const install = steps.findIndex((step) =>
			step.run?.startsWith('npm ci '),
		);
		steps.splice(install, 0, {
			uses: 'actions/setup-node@v6',
			with: { 'node-version': version },
		});
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it('does not use dependencies after the approved artifact cleanup', () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.jobs['npm-12'].steps.push(
		{ run: 'rm -r node_modules' },
		{ run: 'npm run lint' },
	);
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it('rejects commented flags and downgraded or missing npm setup in valid workflows', () => {
	const source = readFileSync('.github/workflows/ci.yml', 'utf8');
	for (const flag of strictNpmInstall.slice(2)) {
		const workflow = parseYaml(source);
		const step = workflow.jobs['npm-12'].steps.find((item) =>
			item.run?.startsWith('npm ci '),
		);
		step.run = step.run.replace(` ${flag}`, '');
		expect(() =>
			assertCiInstallPolicy(
				`# ${strictNpmInstall.join(' ')}\n${stringify(workflow)}`,
			),
		).toThrow();
	}
	for (const replacement of [
		'echo npm setup skipped',
		'npm install -g npm@11.2.3 --ignore-scripts',
	]) {
		const workflow = parseYaml(source);
		const step = workflow.jobs['npm-12'].steps.find((item) =>
			item.run?.startsWith('npm install -g '),
		);
		step.run = replacement;
		expect(() =>
			assertCiInstallPolicy(
				stringify(workflow, { defaultStringType: 'QUOTE_DOUBLE' }),
			),
		).toThrow();
	}
	for (const name of ['pages', 'publish']) {
		const workflow = parseYaml(
			readFileSync(`.github/workflows/${name}.yml`, 'utf8'),
		);
		const job = Object.values(workflow.jobs).find((item) =>
			item.steps.some((step) => step.run === 'npm ci --ignore-scripts'),
		);
		job.steps.find((step) => step.run === 'npm ci --ignore-scripts').run =
			'npm ci';
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	}
});

it.each([
	'missing',
	'disabled',
	'ignored failure',
	'custom shell',
	'background',
	'literal variable',
])('requires the executed publishing tag guard: %s', (mode) => {
	const { job, assertPolicy } = publishingFixture();
	const index = job.steps.findIndex((step) =>
		step.run?.includes('test "$GITHUB_REF_NAME"'),
	);
	const step = job.steps[index];
	if (mode === 'missing') job.steps.splice(index, 1);
	if (mode === 'disabled') step.if = '${{ false }}';
	if (mode === 'ignored failure') step['continue-on-error'] = true;
	if (mode === 'custom shell') step.shell = 'bash {0}';
	if (mode === 'background') step.run = `${step.run.trimEnd()} &`;
	if (mode === 'literal variable')
		step.run = step.run.replace('"$expected_tag"', "'$expected_tag'");
	expect(assertPolicy).toThrow();
});

it('retains the production publish invocation', () => {
	const { job, assertPolicy } = publishingFixture();
	job.steps = job.steps.filter((step) => !isProductionPublishStep(step));
	expect(assertPolicy).toThrow();
});

it.each(['disabled', 'ignored failure', 'custom shell', 'literal package'])(
	'requires the reviewed metadata lookup execution: %s',
	(mode) => {
		const { job, assertPolicy } = publishingFixture();
		let step = job.steps.find((step) => step.id === 'package-version');
		if (!step) {
			step = {
				id: 'package-version',
				run: `package_name="$(node -p "require('./package.json').name")"
package_version="$(node -p "require('./package.json').version")"
if npm view "$package_name@$package_version" version >/dev/null 2>&1; then
  echo "published=true" >> "$GITHUB_OUTPUT"
else
  echo "published=false" >> "$GITHUB_OUTPUT"
fi`,
			};
			job.steps.push(step);
		}
		expect(assertPolicy).not.toThrow();
		if (mode === 'disabled') step.if = '${{ false }}';
		if (mode === 'ignored failure') step['continue-on-error'] = true;
		if (mode === 'custom shell') step.shell = 'bash {0}';
		if (mode === 'literal package')
			step.run = step.run.replace(
				'"$package_name@$package_version"',
				"'$package_name@$package_version'",
			);
		expect(assertPolicy).toThrow();
	},
);

it.each(['workflow', 'job', 'step'])(
	'rejects unreviewed effective environment configuration: %s',
	(level) => {
		const { workflow, job, assertPolicy } = publishingFixture();
		const step = job.steps.find((step) =>
			step.run?.includes('test "$GITHUB_REF_NAME"'),
		);
		const target =
			level === 'workflow' ? workflow : level === 'job' ? job : step;
		target.env = { NODE_OPTIONS: '--no-warnings' };
		expect(assertPolicy).toThrow();
	},
);

it.each(['echo ready', ''])(
	'checks custom shells even without tracked commands: %j',
	(run) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		workflow.jobs['npm-12'].steps.push({
			run,
			shell: 'bash -c "npm ci" {0}',
		});
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it('checks authored environments on action steps', () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.jobs['npm-12'].steps.find((step) =>
		step.uses?.startsWith('actions/setup-node@'),
	).env = { NODE_OPTIONS: '--no-warnings' };
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it.each(['fsevents', 'unrs-resolver'])(
	'keeps the explicit dependency script denial: %s',
	(name) => {
		const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
		manifest.allowScripts[name] = true;
		expect(() =>
			assertCiInstallPolicy(
				readFileSync('.github/workflows/ci.yml', 'utf8'),
				manifest,
			),
		).toThrow();
	},
);

it('rejects matrix exclusions that bypass npm 12 runner selection', () => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.jobs['npm-12'].strategy.matrix.exclude = [{ os: 'macos-latest' }];
	expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
});

it('keeps manual production publishing explicitly opt-in', () => {
	const { workflow, assertPolicy } = publishingFixture();
	workflow.on.workflow_dispatch.inputs.publish_mode.default = 'publish';
	expect(assertPolicy).toThrow();
});

it.each(['missing', 'after the first bootstrap'])(
	'requires Node 26 setup before npm runs: %s',
	(mode) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		const steps = workflow.jobs['npm-12'].steps;
		const index = steps.findIndex((step) =>
			step.uses?.startsWith('actions/setup-node@'),
		);
		const [setup] = steps.splice(index, 1);
		if (mode !== 'missing') {
			const bootstrap = steps.findIndex((step) =>
				step.run?.startsWith('npm install -g '),
			);
			steps.splice(bootstrap + 1, 0, setup, { ...steps[bootstrap] });
		}
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it('requires production publishing independently of its job name', () => {
	const { job, assertPolicy } = publishingFixture();
	expect(assertPolicy).not.toThrow();
	job.steps = job.steps.filter((step) => !isProductionPublishStep(step));
	expect(assertPolicy).toThrow();
});

it.each(['${{ runner.temp }}/..', 'intermediate/..'])(
	'rejects noncanonical root directory spellings: %s',
	(directory) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		workflow.jobs['npm-12'].steps.find((step) =>
			step.run?.startsWith('npm ci '),
		)['working-directory'] = directory;
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each(['missing tag trigger', 'missing publish choice', 'missing events'])(
	'protects the publishing entry points: %s',
	(mode) => {
		const { workflow, assertPolicy } = publishingFixture();
		if (mode === 'missing tag trigger') delete workflow.on.push;
		if (mode === 'missing publish choice')
			workflow.on.workflow_dispatch.inputs.publish_mode.options = [
				'dry-run',
			];
		if (mode === 'missing events') workflow.on = {};
		expect(assertPolicy).toThrow();
	},
);

it.each(["npm ci $'--ignore-scripts'", 'npm ci $"--ignore-scripts"'])(
	'rejects Bash-only quoting in container installs: %s',
	(run) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		workflow.jobs.browser.steps.find((step) =>
			step.run?.startsWith('npm ci '),
		).run = run;
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each(['*', '@scope/*'])(
	'rejects blanket approvals without rejecting package-specific approvals: %s',
	(pattern) => {
		const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
		const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
		manifest.allowScripts['reviewed-helper'] = true;
		expect(() => assertCiInstallPolicy(workflow, manifest)).not.toThrow();
		manifest.allowScripts[pattern] = true;
		expect(() => assertCiInstallPolicy(workflow, manifest)).toThrow();
	},
);

it.each(['opening markup', 'closing markup', 'echo options'])(
	'keeps the complete reviewed README conversion: %s',
	(mode) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/pages.yml', 'utf8'),
		);
		const job = Object.values(workflow.jobs).find((job) =>
			job.steps.some((step) => step.run === 'npm ci --ignore-scripts'),
		);
		const install = job.steps.findIndex(
			(step) => step.run === 'npm ci --ignore-scripts',
		);
		const step = {
			run: `echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>list-filter</title><style>body{max-width:800px;margin:2rem auto;padding:0 1rem;font-family:system-ui,-apple-system,sans-serif;line-height:1.6}code{background:#f4f4f4;padding:2px 6px;border-radius:3px}pre{background:#f4f4f4;padding:1rem;border-radius:5px;overflow-x:auto}pre code{background:none;padding:0}</style></head><body>' > index.html
npm exec --no -- marked README.md >> index.html
echo '</body></html>' >> index.html`,
		};
		job.steps.splice(install + 1, 0, step);
		expect(() => assertCiInstallPolicy(stringify(workflow))).not.toThrow();
		if (mode === 'opening markup')
			step.run = step.run.replace(
				'<!DOCTYPE html>',
				'<!DOCTYPE altered>',
			);
		if (mode === 'closing markup')
			step.run = step.run.replace(
				"echo '</body></html>'",
				"echo 'changed'",
			);
		if (mode === 'echo options')
			step.run = step.run.replace(/^echo /, 'echo -e ');
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it.each(['npm-12', 'browser'])(
	'requires the reviewed ready-job condition: %s',
	(name) => {
		const workflow = parseYaml(
			readFileSync('.github/workflows/ci.yml', 'utf8'),
		);
		workflow.jobs[name].if = '${{ false }}';
		expect(() => assertCiInstallPolicy(stringify(workflow))).toThrow();
	},
);

it('does not let a job condition disable publishing', () => {
	const { job, assertPolicy } = publishingFixture();
	job.if = '${{ false }}';
	expect(assertPolicy).toThrow();
});
