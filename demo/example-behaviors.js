const mounts = [];
const root0 = document
	.getElementById('basic-usage')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root0) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount0 }) => {
				if (root0.isConnected) mount0(root0);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'basic-usage',
					error,
				),
			),
	);
}
const root1 = document
	.getElementById('retain-selected-fields')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root1) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount1 }) => {
				if (root1.isConnected) mount1(root1);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'retain-selected-fields',
					error,
				),
			),
	);
}
const root2 = document
	.getElementById('retention-opt-in')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root2) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount2 }) => {
				if (root2.isConnected) mount2(root2);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'retention-opt-in',
					error,
				),
			),
	);
}
const root3 = document
	.getElementById('retention-label')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root3) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount3 }) => {
				if (root3.isConnected) mount3(root3);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'retention-label',
					error,
				),
			),
	);
}
const root4 = document
	.getElementById('translated-retention')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root4) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount4 }) => {
				if (root4.isConnected) mount4(root4);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'translated-retention',
					error,
				),
			),
	);
}
const root5 = document
	.getElementById('retention-placement')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root5) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount5 }) => {
				if (root5.isConnected) mount5(root5);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'retention-placement',
					error,
				),
			),
	);
}
const root6 = document
	.getElementById('writing-help')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root6) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount6 }) => {
				if (root6.isConnected) mount6(root6);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'writing-help',
					error,
				),
			),
	);
}
const root7 = document
	.getElementById('encrypted-draft')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root7) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount7 }) => {
				if (root7.isConnected) mount7(root7);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'encrypted-draft',
					error,
				),
			),
	);
}
const root8 = document
	.getElementById('esm-class-import')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root8) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount8 }) => {
				if (root8.isConnected) mount8(root8);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'esm-class-import',
					error,
				),
			),
	);
}
const root9 = document
	.getElementById('unpkg-registration')
	?.querySelector(
		':scope > .code-demo-pair > .demo, :scope > .code-demo-pair > tabbed-interface[data-demo-tabs] > .demo',
	);
if (root9) {
	mounts.push(
		import('../examples/./feedback.js')
			.then(({ mount: mount9 }) => {
				if (root9.isConnected) mount9(root9);
			})
			.catch((error) =>
				console.error(
					'Example behavior could not load:',
					'unpkg-registration',
					error,
				),
			),
	);
}
await Promise.all(mounts);
