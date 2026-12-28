import { readFileSync } from 'node:fs';
import { parse as parseShell } from 'shell-quote';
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
const shellCommands = (script) =>
	script
		.replace(/\\\r?\n/g, ' ')
		.split(/\r?\n/)
		.flatMap((line) => {
			const commands = [[]];
			for (const token of parseShell(line)) {
				if (typeof token === 'string') commands.at(-1).push(token);
				else if (token.op) commands.push([]);
			}
			return commands.filter((command) => command.length);
		});
const assertCiInstallPolicy = (workflow) => {
	const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(packageManager).toMatch(/^npm@12\.\d+\.\d+$/);
	for (const [name, job] of Object.entries(parseYaml(workflow).jobs)) {
		let pinned = false;
		for (const step of job.steps) {
			if (!step.run) continue;
			for (const command of shellCommands(step.run)) {
				if (
					command[0] !== 'npm' ||
					!['ci', 'install', 'i'].includes(command[1])
				)
					continue;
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
				} else {
					expect(command).toEqual(['npm', 'ci', '--ignore-scripts']);
				}
			}
		}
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
	['multiline install', 'echo preparing\nnpm ci', -1],
	['chained install', 'echo preparing && npm ci', -1],
	['continued install', 'npm \\\n ci', -1],
])('rejects an unsafe install: %s', (_label, run, index) => {
	const workflow = parseYaml(
		readFileSync('.github/workflows/ci.yml', 'utf8'),
	);
	workflow.jobs['npm-12'].steps.splice(index, 0, { run });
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
