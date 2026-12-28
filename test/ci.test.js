import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const pullRequestEvent = (event) =>
	new RegExp(`(?:\\[|,)\\s*${event}\\s*(?=,|\\])`);
const draftJobGate =
	/^ {8}if: github\.event_name != 'pull_request' \|\| !github\.event\.pull_request\.draft$/m;

const strictNpmInstall =
	/^ {14}run: npm ci --strict-allow-scripts --allow-git=none --allow-remote=none$/m;
const pinnedNpmInstall =
	/^ {14}run: npm install -g npm@(12\.\d+\.\d+) --ignore-scripts$/m;

const assertCiInstallPolicy = (workflow) => {
	const jobs = workflow.split(/^ {4}([\w-]+):\s*$/m);
	for (let index = 1; index < jobs.length; index += 2) {
		const name = jobs[index];
		const job = jobs[index + 1];
		const pin = job.match(pinnedNpmInstall);
		for (const command of job.matchAll(
			/^[ \t]+(?:- )?run: (npm ci[^\n]*)$/gm,
		)) {
			if (name === 'npm-12') {
				expect(command[0]).toMatch(strictNpmInstall);
				expect(pin).not.toBeNull();
				expect(command.index).toBeGreaterThan(pin.index);
			} else {
				expect(command[1]).toBe('npm ci --ignore-scripts');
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
	const job = workflow.split(/^ {4}npm-12:\s*$/m)[1]?.split(/^ {4}\w/m)[0];
	expect(job, 'A separate npm 12 job is required.').toBeDefined();
	expect(job).toMatch(/os:\s*\[ubuntu-latest, macos-latest\]/);
	expect(job).toMatch(/^ {8}runs-on: \$\{\{ matrix\.os \}\}$/m);
	expect(job).toMatch(/node-version:\s*['"]?26/);
	expect(job).toMatch(pinnedNpmInstall);
	const npmVersion = job.match(pinnedNpmInstall)[1];
	const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(packageManager).toBe(`npm@${npmVersion}`);
	expect(job).toMatch(strictNpmInstall);
	expect(job).toMatch(/npm run lint/);
	expect(job).toMatch(/npm run test:run/);
});

it('disables dependency install scripts in CI jobs without the npm 12 policy', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	assertCiInstallPolicy(workflow);
});

it('rejects extra unrestricted installs and strict installs before pinned npm', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const strict = workflow.match(strictNpmInstall)[0];
	for (const changed of [
		workflow.replace(
			pinnedNpmInstall,
			(pin) => `              run: npm ci\n${pin}`,
		),
		workflow.replace(
			strictNpmInstall,
			(install) => `${install}\n              run: npm ci`,
		),
		workflow.replace(pinnedNpmInstall, (pin) => `${strict}\n${pin}`),
	])
		expect(() => assertCiInstallPolicy(changed)).toThrow();
});

it('rejects policy bypasses through comments or older npm versions', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const job = workflow.split(/^ {4}npm-12:\s*$/m)[1].split(/^ {4}\w/m)[0];
	expect(job.replace('npm@12.', 'npm@11.')).not.toMatch(pinnedNpmInstall);
	for (const flag of [
		'--strict-allow-scripts',
		'--allow-git=none',
		'--allow-remote=none',
	]) {
		const commented = job
			.replace(/^ {14}run: npm ci .+$/m, '              # $&')
			.concat(
				'\n',
				job.match(strictNpmInstall)[0].replace(` ${flag}`, ''),
			);
		expect(commented).not.toMatch(strictNpmInstall);
	}
	expect(job.replace(pinnedNpmInstall, '              # $&')).not.toMatch(
		pinnedNpmInstall,
	);
});
