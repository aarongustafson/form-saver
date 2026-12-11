import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

function browserJob() {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const job = workflow.match(/^( +)browser:[^\S\n]*\n/m);
	expect(job, 'A dedicated browser CI job is required.').not.toBeNull();
	return workflow
		.slice(job.index + job[0].length)
		.split(new RegExp('^' + job[1] + '\\S', 'm'))[0];
}

it('matches the CI browser image to all locked Playwright packages', () => {
	const image = browserJob().match(
		/image: mcr\.microsoft\.com\/playwright:v([\d.]+)-noble\b/,
	);
	expect(
		image,
		'A version-matched browser image is required.',
	).not.toBeNull();
	const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
	for (const name of ['@playwright/test', 'playwright', 'playwright-core'])
		expect(image[1], name).toBe(
			lock.packages['node_modules/' + name].version,
		);
});

it('allows browser diagnostics to finish before the CI job timeout', () => {
	const job = browserJob();
	const jobMinutes = job.match(/timeout-minutes: (\d+)/);
	const suiteMs = job.match(/--global-timeout=(\d+)/);
	expect(jobMinutes, 'The browser job needs a timeout.').not.toBeNull();
	expect(suiteMs, 'The browser suite needs a timeout.').not.toBeNull();
	expect(Number(suiteMs[1])).toBeGreaterThan(0);
	expect(Number(suiteMs[1])).toBeLessThan(Number(jobMinutes[1]) * 60 * 1000);
});

it('runs CI for pull requests targeting stack branches', () => {
	const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
	const event = workflow.match(
		/^    pull_request:[^\n]*\n(?: {8}[^\n]*\n)*/m,
	);
	expect(event, 'Pull request CI is required.').not.toBeNull();
	expect(event[0]).not.toMatch(/\bbranches(?:-ignore)?:/);
});
