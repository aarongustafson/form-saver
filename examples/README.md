# Author examples once

Edit the files in this directory, then run `npm run examples:build`. The compiler
generates the main, esm.sh, and unpkg demos, their example stylesheet and behavior
entry point, and `catalog.json`. Commit the generated files too;
`npm run examples:check` reports stale output without changing it.

The generated pages keep useful native HTML and code samples without JavaScript.
They use the existing shared Code-first demo shell. Read
[the demo guide](../demo/README.md) for shared assets, keyboard behavior,
localization, and ownership. Do not edit generated demo HTML or styles directly.

## Keep markup and display code together

`index.json` selects pages and their ordered sections. Its `repository` names the
actual GitHub `owner/repository` used for documentation links, independently of
the npm package name. Setup replaces the starter value for a new component.
Each example JSON file
references a complete live HTML fragment, explanatory HTML, and the source
excerpts to show. File references are relative to that JSON file.

Pages use Code/Live tabs by default. Set `codeLiveTabs` to `false` on a page
to keep its code panels and live examples together without outer tabs, as in
`tabbed-interface`’s own demos. The common shell’s `{{tabsControls}}` placeholder
includes the authored controls from `tabs-controls.html` only on pages that use
tabs. Static pages omit both the controls and their status message, so one shell
can support both layouts. The live component’s configuration is unchanged.
Custom shells can use the same placeholder or omit the controls entirely;
don’t hardcode shared tabs controls into a shell that also serves static pages.
Page outputs use `demo/<name>.html`, with lowercase letters, digits, and hyphens.
Pages staging includes the pages declared in `index.json`; it does not require
all three starter page names or copy undeclared pages from an older build.
Additional pages use their authored title as the navigation label.
For setup that must precede styles or registration, a page may name a `head`
HTML file relative to `examples/`. Add `{{head}}` before stylesheet links in
its authored shell. The compiler confines and tracks that input like other
source files; pages without it emit nothing. Use this for early stylesheet
load tracking or document-wide configuration, not example behavior. Keep examples
that require document-wide configuration excluded from inline Storybook use.

```json
{
  "id": "basic-example",
  "title": "Preserve authored content",
  "description": "description.html",
  "lang": "en",
  "dir": "ltr",
  "labels": {
    "code": "Preserve authored content code",
    "live": "Live example"
  },
  "live": { "html": "example.html" },
  "sources": [{ "file": "example.html", "language": "html" }]
}
```

Keep stable example IDs, translated labels, and useful native fallbacks. For
displayed source, optional `include` and `highlight` arrays accept original
one-based line ranges such as `["L2-L5", "L9"]`. Include only the configuration
and dependencies the example teaches, not every live node. The compiler marks
component tags and selected emphasis, escapes displayed code, converts
indentation tabs to two spaces, and removes common indentation. It does not
rewrite authored files or live markup.

Set each example's `lang` and `dir` in its metadata. The generated code and live
containers inherit the page's language; the live container also inherits its
direction. The compiler adds attributes only when those values differ from the
root in `page.html` (whose default direction is `ltr`). Translated examples keep
their language on the code and live containers, outside the displayed snippet
and surrounding explanations. Independent child documents declare their own
language and direction.

Put example-local styles in files listed by `live.styles`. Shared example
styles come from the index's `styles` array. Keep selectors scoped to their
examples; shared demo layout and controls belong in the demo shell.
To reuse a published runtime stylesheet, list it in `publicFiles` and reference
it from `styles` as `"../component.css"`. The compiler includes its contents in
the generated stylesheet and catalog without another authored copy. Only declared
public CSS files can use this package-root lookup; other inputs stay inside
`examples/`. CSS URLs are not rewritten, so check their generated locations.

For behavior, set `live.behavior` to `{ "file": "behavior.js", "export": "mount" }`.
Export a function `mount(root)` that queries only inside that example and returns
a cleanup function for listeners, timers, and other resources. Document-level
registration is separate from mounting. Displayed source is not executed.
Static pages load each present example’s behavior independently, after finding
its own Code/Live pair. A delayed or failed module does not prevent other
examples from initializing. Failed imports or mounts report the example ID in
the console; keep useful native markup while enhancement is unavailable.

## Declare public runtime files

The index's `publicFiles` is an explicit package-root-relative allowlist for
runtime modules, their local dependencies, and API metadata needed by the site.
Each declaration names one file, not a URL, glob, or directory. Destinations keep
the same package-relative layout under the public root. Catalog and manifest
paths use `/` separators on every platform; native relative paths are normalized
before validation and emission. Paths must resolve to
confined ordinary files, not symlinks, development dependencies, package metadata,
authoring inputs, or scripts/tests. Missing files and symlinked path segments are
errors.

An absent `publicFiles` remains valid in a legacy build-time catalog, but the
generic Pages builder refuses to stage it. An explicit empty array declares no
additional static files; use it only when the generated demos need no undeclared
runtime files or resources. The compiler does not discover dependencies. Cover
transitive local imports and resources through declarations or generated files,
and verify the actual staged demos in a browser. Bare npm imports or dependencies
outside the package need an explicitly supported bundling, import-map, or vendor
strategy; do not copy `node_modules` or widen package confinement.

`npm run pages:build` verifies generated output, then stages those files,
README/license, the shared shell, generated demos, compiled documents/assets,
and referenced behavior modules under ignored `_site/`. It preflights this whole
file union before replacing a previous stage. The compiler also checks its inputs
and output destinations before writes. Conflicting source/destination mappings
cannot overwrite authored behavior or managed outputs; repeated declarations of
the same file can be deduplicated. It never deploys the checkout or `node_modules`.
Update Pages workflow path triggers when adding runtime dependencies.
Staged README links stay local only when their targets are included in the site;
editing guides and other source documents link to the declared repository.
Wide README tables sit in named, keyboard-focusable scroll regions on narrow
screens rather than widening the landing page. Tab to a region, then use the
arrow keys to scroll; its visible focus outline identifies the active region.
The table keeps its native semantics, and scrolling works without JavaScript.
The README uses native system colors in light and dark modes. Code blocks are
keyboard-focusable so their overflow can be scrolled without a pointer.

The version lifecycle rebuilds and stages every compiler output, including child
documents and assets, along with the updated authored CDN registration. The pin
updater edits that source, not a generated `demo/esm.html`; renaming or omitting
the page does not change the template's authored pin source. The compiler's
`--stage` option is for this explicit release workflow; normal builds
do not stage Git files or change versions.

The public-site allowlist is not the npm package file list. The starter publishes
its generated catalog through `./examples/catalog.json`; add runtime assets or
behavior modules to package `files`/exports deliberately when consumers need
them. The catalog is build-time input, not automatically deployed. CEM may stay
build-only too unless the public site needs it and explicitly declares it.
Keep class-only imports separate from automatic registration.

## Assets and independent documents

Declare binary assets on the index as:

```json
{
  "assets": [
    { "file": "images/detail.png", "output": "examples/assets/detail.png" }
  ]
}
```

Inputs are relative to this directory. Outputs stay under `examples/assets/`
and retain their bytes. Use URLs relative to the generated demo page when
authoring inline examples.

Set `live.context` to `"document"` when an example needs independent
document-level configuration, navigation, or scrolling. Supply `live.registration`
and `frame.title`, `frame.openLabel`, and a positive integer `frame.height`.
The generated child has its own language, direction, registration, styles, and
behavior, with `data-demo-page="embedded"` on its body so authored embedded
styles apply. Parent pages use a permanent iframe with a stable URL and a standalone
link; they do not mount child styles or behavior in the parent.

Children default to `examples/documents/<id>.html`. To retain an existing public
URL, set `live.output` to a named HTML file under `demo/` or `examples/documents/`,
such as `"demo/no-script.html"`. Outputs cannot replace another page or document.
For a script-free native fallback, point `live.registration` at an empty authored
file and omit behavior; the compiler adds no registration script.

For work that must happen before styles load, set optional `live.head` to an
authored HTML file beside the example metadata. The compiler reads and confines
this path like `live.registration`, rejects missing or invalid sources before
writing outputs, and emits its content in the child’s head before the generated
styles. A classic script here can restore a saved theme before its first styled
paint. Registration still runs after the child’s main content, followed by
behavior mounting. Omit `live.head` to retain the existing document output;
inline examples cannot declare it.

Author document HTML, embedded CSS, and registration URLs for the generated
child's output location, not for the metadata file or parent
demo page. For example, an image emitted at `examples/assets/detail.png` uses
`../assets/detail.png` in the child, while an inline demo uses
`../examples/assets/detail.png`. Local registration from the child can use
`../../define.js`. The compiler preserves these authored URLs; it does not rebase
them or discover missing resources. Relative imports in behavior modules still
resolve from the module's own URL. Check actual staged image, CSS-resource, and
module loads in a browser; compilation alone cannot establish that they resolve.

Omitted context or `"inline"` uses a normal live fragment. Unknown contexts and
invalid metadata are errors. Set `storybook: false` for CDN-only examples or
contexts the adapter does not yet support.

## Catalog contract

`catalog.json` uses `schemaVersion: 1`. It records:

- `repository`: the explicit GitHub identity used for documentation links.
- `component`: package, tag name, registration export, and current version.
- `styles`: shared example CSS.
- `publicFiles`: the optional runtime/API-metadata file declarations above;
  required explicitly by the generic Pages builder, not by inline adapters.
- `assets`: optional authored input/compiled output mappings.
- `examples`: ordered metadata plus compiled `html`, `description`, `styles`,
  source excerpts, and optional behavior.

Each source has plain `code` and escaped, semantically highlighted `marked`
text. `behavior` contains module source for inspection, not dynamic evaluation.
Import the module at `behaviorPath`, resolving it against the generated
`demo/` base, and call its named export with the example root. Call the returned
cleanup before disposing or remounting an inline example.

Document examples add `documentPath`, also relative to the generated `demo/`
base, and compiled `registration`. Serve that child with its expected directory
layout. Never substitute its fragment into the parent or use `srcdoc`.
Preserve iframe identity across presentation changes.
An authored `live.head` also adds compiled `head` content to the catalog for
inspection. Like displayed source, it is data, not text for adapters to evaluate
or inject into the parent. Document contexts remain excluded from inline
Storybook use until an adapter supports isolated documents.

Adapters must explicitly enroll components with catalog, demo-base, runtime,
registration, and Custom Elements Manifest locations. Do not assume every
package publishes this catalog export. Missing enrolled catalogs, unsupported
schema versions, unsafe/missing dependencies, and unsupported eligible contexts
need actionable diagnostics. Honor `storybook: false`.

The Custom Elements Manifest remains the API reference; this catalog describes
use cases. Asset mapping and document-context support require their own adapter
validation before enabling those examples. Browser tests do not establish
screen-reader compatibility or accessibility conformance.

## Draft recovery integration

These examples name `prepareFeedback` through `live.behavior.prepare` for the
Storybook adapter's optional early-setup phase. It records error targets within
that root before queued component initialization. `mount(root)` then displays
authored recovery text and attaches normal listeners; it does not retry
restoration or expose stored values. Both phases return cleanup functions.
Static registration still calls `mount(document)` before defining the tag.
