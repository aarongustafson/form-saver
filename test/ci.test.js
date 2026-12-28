import { readFileSync } from 'node:fs';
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
const shellCommands = (script) => {
	const commands = [];
	const root = parseShell(script);
	const statements = [];
	forEachChild(root, (node) => {
		if (node.type === 'Statement') statements.push(node);
	});
	const visit = (node, ancestors = []) => {
		if (node.errors) expect(node.errors).toEqual([]);
		if (node.type === 'Command' && node.name) {
			const words = [
				node.name,
				...node.suffix.filter((item) => item.type === 'Word'),
			].map((word) => word.value);
			const executable =
				typeof words[0] === 'string'
					? words[0].split('/').at(-1)
					: undefined;
			const diagnostic = ['echo', 'printf'].includes(executable);
			if (!diagnostic) {
				const shell = words.findIndex(
					(word) =>
						typeof word === 'string' &&
						/(?:^|\/)(?:sh|bash|dash|ksh|zsh)$/.test(word),
				);
				if (shell !== -1)
					expect(
						words
							.slice(shell + 1)
							.some(
								(word) =>
									typeof word === 'string' &&
									/^-[^-]*c/.test(word),
							),
					).toBe(false);
			}
			const npm = diagnostic
				? -1
				: words.findIndex(
						(word) =>
							typeof word === 'string' &&
							/(?:^|\/)(?:npm|npx)$/.test(word),
					);
			if (npm !== -1) {
				expect(npm).toBe(0);
				expect(words[0]).toBe('npm');
				if (!['run', 'publish', 'view', 'exec'].includes(words[1])) {
					expect(ancestors.map((node) => node.type)).toEqual([
						'Script',
						'Statement',
					]);
					expect(ancestors[1].background).toBeUndefined();
					expect(statements).toHaveLength(1);
					expect(node.prefix).toEqual([]);
					expect(
						node.suffix.every((node) => node.type === 'Word'),
					).toBe(true);
				}
				commands.push(words);
			}
		}
		forEachChild(node, (child) => visit(child, [...ancestors, node]));
	};
	visit(root);
	return commands;
};
const assertCiInstallPolicy = (workflow) => {
	const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(packageManager).toMatch(/^npm@12\.\d+\.\d+$/);
	const parsed = parseYaml(workflow);
	for (const [name, job] of Object.entries(parsed.jobs)) {
		let pinned = false;
		let installed = false;
		let requiresInstall = job.steps.some((step) =>
			step.uses?.startsWith('actions/setup-node@'),
		);
		for (const step of job.steps) {
			if (!step.run) continue;
			for (const command of shellCommands(step.run)) {
				if (['run', 'publish', 'exec'].includes(command[1]))
					expect(installed).toBe(true);
				if (['run', 'publish'].includes(command[1])) {
					requiresInstall = true;
					continue;
				}
				if (command[1] === 'view') continue;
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
				expect(step.if).toBeUndefined();
				expect(step['continue-on-error']).toBeUndefined();
				expect(job['continue-on-error']).toBeUndefined();
				expect(step.shell).toBeUndefined();
				expect(job.defaults?.run?.shell).toBeUndefined();
				expect(parsed.defaults?.run?.shell).toBeUndefined();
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
				} else {
					expect(command).toEqual(['npm', 'ci', '--ignore-scripts']);
					installed = true;
				}
			}
		}
		if (requiresInstall || name === 'npm-12') expect(installed).toBe(true);
	}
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
	expect(job.strategy.matrix.os).toEqual(['ubuntu-latest', 'macos-latest']);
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

it('enforces the install policy in CI, Pages, and publishing workflows', () => {
	for (const name of ['ci', 'pages', 'publish'])
		assertCiInstallPolicy(
			readFileSync(`.github/workflows/${name}.yml`, 'utf8'),
		);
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
	'npm run pages:build',
	'npm publish',
	'npm exec --no -- marked README.md',
])('requires dependencies before a consuming command: %s', (run) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/pages.yml', 'utf8'),
	);
	const job = Object.values(workflow.jobs).find((job) =>
		job.steps.some((step) => step.run === 'npm ci --ignore-scripts'),
	);
	const install = job.steps.findIndex(
		(step) => step.run === 'npm ci --ignore-scripts',
	);
	job.steps.splice(install, 0, { run });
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
