# Contributing to form-saver

## Editing examples

Edit [the authored examples](examples/README.md), then run
`npm run examples:build`. Commit generated demos and the catalog alongside their
sources. `npm run examples:check` detects stale outputs; `npm run pages:build`
stages the public site under `_site/` without deploying it.
Use context-independent links in inline example descriptions so they work in
both static demos and Storybook Docs.

The catalog contains ten examples, eight eligible for inline Storybook use.
Keep CDN registration examples excluded. Preserve every example's distinct
storage key and native submission behavior; use invented details for testing.
`examples/feedback.js` exports `mount(root)` with listener cleanup. Static pages
mount recovery listeners before registering the component; inline examples
mount only their own root. Its module-relative asset URLs allow the same
application scripts to work on static pages and in a bundled workbench.
The optional `live.behavior.prepare` export captures initial errors at the
inline root before queued initialization; normal mounting displays the authored
recovery text without repeating storage operations.
Keep application modules in `examples/assets/` and declare them in the index
and package file list. Do not copy the repository or dependencies into Pages.

Thank you for your interest in contributing! This document provides guidelines for contributing to this project.

## Code of Conduct

Please be respectful and constructive in all interactions. We want this to be a welcoming community for everyone.

## How Can I Contribute?

### Reporting Bugs

Before creating bug reports, please check existing issues to avoid duplicates. When creating a bug report, include as many details as possible:

- Clear and descriptive title
- Steps to reproduce the problem
- Expected behavior vs actual behavior
- Browser and OS information
- Component version
- Screenshots if applicable

### Suggesting Enhancements

Enhancement suggestions are tracked as GitHub issues. When creating an enhancement suggestion, include:

- Clear and descriptive title
- Detailed description of the proposed functionality
- Explanation of why this enhancement would be useful
- Possible implementation approach if you have ideas

### Pull Requests

1. Fork the repository
2. Create a new branch from `main`: `git checkout -b feature/my-feature`
3. Make your changes
4. Run tests: `npm run test:run`
5. Run linter: `npm run lint`
6. Format code: `npm run format`
7. Commit your changes with a clear commit message
8. Push to your fork
9. Open a Pull Request

#### Pull Request Guidelines

- Follow the existing code style
- Write tests for new features
- Update documentation as needed
- Keep PRs focused on a single concern
- Write clear commit messages
- Ensure all tests pass
- Ensure code is properly formatted and linted

## Development Setup

1. Clone the repository
2. Use Node.js 26.
3. Install the tested npm version: `npm install -g npm@12.2.3 --ignore-scripts`
4. Install dependencies: `npm ci --strict-allow-scripts --allow-git=none --allow-remote=none`
5. Make your changes
6. Run tests: `npm test`
7. Run linter: `npm run lint`

### Dependency install scripts

CI checks a clean install with npm 12 on Linux, and on macOS ARM when requested
through the manual workflow option. It rejects
unreviewed dependency install scripts and disallows Git and remote URL
dependencies. npm 12 requires Node.js 22.22.2, 24.15.0, or newer compatible
releases; CI uses Node.js 26. The `packageManager` field records the tested
npm version; it doesn't install that version for you. This development
toolchain doesn't change the component's runtime requirements.

macOS ARM checks run only when you select **Run the optional macOS ARM npm 12
checks** under **Actions > CI > Run workflow**. The option is off by default.
Opting in adds macOS alongside Linux, with the same strict install, lint, and
unit checks. Failures still fail the run; an unrequested macOS check is not a
passing result.

Other CI jobs, Pages builds, and npm publishing use `npm ci --ignore-scripts`
so older npm versions cannot run dependency install scripts by ignoring
the npm 12 policy.

Workflow regressions accept a small set of reviewed commands, not arbitrary
shell programs. When you add a command form, update its explicit contract and
focused tests. These checks verify the authored workflows; they are not a
general-purpose shell security analyzer. Keep dependency installs and commands
that use them at the repository root, and pin npm again after changing Node.js.

Keep the reviewed tag check before production publishing. Metadata scripts
must retain their exact quoting, conditions, and failure handling. Diagnostics
cannot redirect output, except for the reviewed README conversion; literal
heredocs must use quoted delimiters. Changes to authored environment variables
also need an explicit reviewed contract.

These checks cover action-step environments and diagnostic shells too. Do not
interpolate Actions expressions into run blocks. Keep diagnostics output-only;
`printf` accepts the reviewed `%s\n` format. Retain the automatic Linux and
opt-in macOS npm 12 runner selection without matrix exclusions, and keep both
explicit dependency script denials.

Keep manual publishing dry-run by default, and set up Node.js 26 before npm
runs in the npm 12 job. Use a literal checkout-root working directory or
`${{ github.workspace }}`, without parent traversal or other expressions.

Release checks protect both `v*` tags and the `dry-run`/`publish` choices.
Keep script approvals package-specific and command syntax portable to container
`sh`. Changes to the legacy README conversion need an updated literal contract.

Publishing skips the automatic npm download cache and still installs the locked
dependencies. CI keeps its existing cache settings.

The lint plugins have scoped dependency overrides until their upstream parser
ranges include the security fixes. The HTML override selects
`eslint-plugin-html` 8.2.1 or newer for ESLint 10 compatibility and
`htmlparser2` 12 for patched `domutils`. The `eslint-plugin-lit-a11y` override
replaces only `parse5` 7 with patched 8.1.1 or newer. Keep its version selector:
the plugin's older tree adapters still need their unaffected parser majors.

Both parser overrides are outside the plugins' declared ranges. Keep
`test/lint-compatibility.test.js` passing when updating them, and remove each
override once a compatible upstream release no longer needs it. The shared
Open WC preset includes Lit template lint plugins, but the components don't
use Lit at runtime. These dependencies and overrides affect development tooling
only.

When dependencies change, run `npm install-scripts ls`.
Review each script before allowing it with
`npm install-scripts approve <package>` or denying it with
`npm install-scripts deny <package>`,
and commit the resulting `allowScripts` policy. Approvals are version-pinned
by default; denials apply to every version, so revisit them when updating those
packages. Do not approve all scripts without reviewing them. npm 12 normally
skips unapproved scripts without failing the install; CI uses
`--strict-allow-scripts` to make unreviewed scripts fail instead.

This project denies `fsevents` and `unrs-resolver` install scripts. The former
ships a prebuilt macOS binary, while the latter's postinstall attempts to
recover missing optional native bindings by downloading them. Install optional
dependencies normally rather than relying on that recovery; a platform without
the required binding may need a separately reviewed solution.

## Testing

- Write tests for all new features
- Ensure existing tests still pass
- Aim for high test coverage
- Use `npm run test:coverage` to check coverage

## Coding Style

This project uses:

- ESLint for code quality
- Prettier for code formatting
- Vitest for testing

Run `npm run format` before committing to ensure consistent formatting.

## Documentation

Read [the demo editing guide](demo/README.md) before changing demo assets or tests.

- Update README.md if you change functionality
- Add JSDoc comments to new public APIs
- Update custom-elements.json if you add/change attributes, events, or properties

## License

By contributing, you agree that your contributions will be licensed under the MIT License.

<!-- native-attribute-guidance:start f993ea9cba69b3bd285b0896205c9c6c41228cca -->

## Native attribute provenance

Document native attributes only when the component implementation gives them a
specific behavioral role. Do not enumerate every global HTML attribute.
When a documented attribute comes from a native interface, set
`inheritedFrom` to that defining interface. For `lang`, use:

<!-- prettier-ignore -->
```json
"inheritedFrom": {
  "name": "HTMLElement",
  "package": "global:"
}
```

Describe the component-specific effect and, where applicable, precedence,
inheritance or lookup, defaults, invalid values, and update or refresh behavior.
This provenance identifies the API origin; it does not describe DOM inheritance
of language or direction.

Keep component APIs, rich configuration properties, source/JSDoc comments,
README documentation, and manifest descriptions in sync. Translation-object
configuration remains a component API; document `lang` only when runtime code
actually consults it. Keep plural selection, dictionary selection, and automatic
translation distinct rather than treating every language feature as one behavior.

Apply the same provenance rule to other native attributes that affect behavior,
using the correct defining interface. Review class-member provenance separately
when a component overrides an inherited accessor. Keep manifests framework-neutral.

When manifest metadata changes, add or update a focused contract test covering
the relevant attribute or member. Verify that source/JSDoc behavior and the
manifest agree; do not rely on a generated inventory or broad snapshot to replace
the focused regression.

<!-- native-attribute-guidance:end -->

## CI while drafting

Draft pull requests run lint, unit tests, and declared type checks on Node.js 24.
Marking a pull request ready for review runs the full supported Node.js matrix,
coverage, and browser checks. Later pushes to a ready pull request, pushes to
`main`, and manual CI runs also receive full verification.

Lint runs once in the Node.js matrix. Node.js 22 runs the unit suite with coverage
instead of running it twice. Superseded PR runs are cancelled, including when a
pull request returns to draft; publication and deployment are unchanged. Skipped
draft checks do not establish browser or release readiness. Wait for full checks
on the final revision before merging.

Non-PR CI runs use a unique group for each run. GitHub can replace pending runs
in a shared group even when cancellation of running jobs is disabled.

Only first attempts share a pull-request concurrency group. Retried runs use
their own run ID so an older draft retry cannot cancel newer full verification.
Matrix fail-fast is disabled so a failing Node version cannot cancel the other
versions or suppress the only lint run.
