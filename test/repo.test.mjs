// Repository hygiene: docs, licences of bundled files, versions and CI stay in step with the code.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const exists = path => existsSync(new URL("../" + path, import.meta.url));
const moduleFiles = () => readdirSync(new URL("../src/content/modules/", import.meta.url)).sort();
const pluginSource = () => [read("src/content/zusia.js"), ...moduleFiles().map(name => read("src/content/modules/" + name))].join("\n");

test("README explains install, build, test and opens with the illustration", () => {
	const readme = read("README.md");
	assert.ok(readme.trimStart().startsWith('<p align="center"><img src="docs/zusia-hero.jpg"'), "the wide illustration is the first thing");
	for (const heading of ["## Install", "## Build", "## Test", "## Privacy"]) {
		assert.ok(readme.includes(heading), "README section " + heading);
	}
	for (const image of readme.matchAll(/\]\((docs\/[^)]+)\)|src="(docs\/[^"]+)"/g)) {
		assert.ok(exists(image[1] || image[2]), "missing " + (image[1] || image[2]));
	}
});

test("the README videos are recorded in Zotero and shown with their full-quality copies", () => {
	const readme = read("README.md");
	for (const video of ["zusia-chat", "zusia-style", "zusia-proof", "zusia-explain-better", "zusia-figure"]) {
		assert.ok(readme.includes(`docs/videos/${video}.gif`), video + ".gif shown");
		assert.ok(readme.includes(`docs/videos/${video}.mp4`), video + ".mp4 linked");
	}
	assert.ok(exists("test/videos/zotero/record.sh"));
});

test("the videos can be made without any permission, and the README says how and that they were", () => {
	const readme = read("README.md");
	const record = read("test/videos/zotero/record.sh");
	assert.ok(readme.includes("INSIDE=1 ZUSIA_BACKGROUND="), "the command is in the README");
	assert.ok(!/recordings on this page were made with the chat in Zotero's item pane/.test(readme), "the videos show the panel, not the item pane");
	assert.ok(!readme.includes("open the side pane"), "no video opens a side pane any more");
	// Each mode of record.sh, and the files the one from inside is made of.
	for (const mode of ["INSIDE", "REHEARSE", "RECUT"]) {
		assert.ok(record.includes("${" + mode + ":-0}"), mode + " is a mode of record.sh");
	}
	for (const file of ["camera.js", "compose.py", "cursors.swift", "forget.js"]) {
		assert.ok(exists("test/videos/zotero/" + file), file);
	}
	// The pointers are Apple's images: made on the machine that records, never kept here.
	assert.ok(!readdirSync(new URL("./videos/zotero/", import.meta.url)).some(name => name.endsWith(".png")));
});

test("every bundled third-party file is credited with its licence", () => {
	const notices = read("THIRD_PARTY_NOTICES.md");
	const bundled = [
		["eventsource-parser", "src/content/lib/EVENTSOURCE-PARSER-LICENSE"],
		["KaTeX", "src/content/lib/KATEX-LICENSE"],
		["Latin Modern Math", "src/content/lib/LATINMODERN-MATH-LICENSE.txt"],
		["Phosphor Icons", "src/content/icons/PHOSPHOR-LICENSE"],
	];
	for (const [name, licence] of bundled) {
		assert.ok(notices.includes(name), name + " credited");
		assert.ok(exists(licence), licence + " shipped");
	}
	const icons = readdirSync(new URL("../src/content/icons/", import.meta.url)).filter(f => f.endsWith(".svg"));
	const own = icons.filter(f => f.startsWith("mascot-"));
	assert.deepEqual(own.sort(), ["mascot-cat.svg", "mascot-owl.svg", "mascot-robot.svg"], "only the mascots are the plugin's own drawings");
});

test("the extension is called Zusia everywhere a user sees its name", () => {
	const manifest = JSON.parse(read("src/manifest.json"));
	assert.equal(manifest.name, "Zusia");
	assert.equal(JSON.parse(read("package.json")).name, "zusia");
	assert.match(read("src/locale/en-US/zusia.ftl"), /\.label = Zusia/);
	assert.match(pluginSource(), /label: "Zusia"/);
	assert.match(read("build.sh"), /zusia\.xpi/);
	assert.match(read("README.md"), /Zusia/);
	assert.equal(manifest.applications.zotero.id, "zusia@firekern.github.io");
});

test("nothing but the Claude Code backend itself is named after Claude", () => {
	// Zusia drives three assistants. Naming its own files, globals, preferences or
	// data directory after one of them was a leftover from when Claude was the only
	// backend, and it misleads anyone reading the source.
	for (const path of ["src", "test"]) {
		const stray = readdirSync(new URL("../" + path + "/", import.meta.url), { recursive: true })
			.filter(name => /claude/i.test(name));
		assert.deepEqual(stray, [], "no file under " + path + "/ is named after an assistant");
	}
	const sidebar = pluginSource();
	for (const identity of ["ClaudeSidebar", "claude-sidebar"]) {
		assert.ok(!sidebar.includes(identity), identity + " is gone from the sidebar");
	}
	// What is left must be the backend entry, symmetric with codex and agy.
	assert.match(sidebar, /BACKENDS: \{\s*claude: \{/);
	for (const backend of ["claude", "codex", "agy"]) {
		assert.ok(sidebar.includes("run" + backend[0].toUpperCase()), "run helper for " + backend);
	}
});

test("package and manifest versions match", () => {
	const pkg = JSON.parse(read("package.json"));
	const manifest = JSON.parse(read("src/manifest.json"));
	assert.equal(pkg.version, manifest.version);
	assert.equal(pkg.scripts.build, "bash build.sh");
	// A promise that never settles would otherwise hold npm test, and CI, for ever.
	assert.match(pkg.scripts.test, /--test-timeout=\d+/);
});

test("CI runs the tests and builds the plugin", () => {
	const ci = read(".github/workflows/ci.yml");
	assert.match(ci, /npm ci/);
	assert.match(ci, /npm test/);
	assert.match(ci, /npm run build/);
	assert.match(ci, /zusia\.xpi/);
	for (const file of [".github/ISSUE_TEMPLATE/bug_report.yml", ".github/ISSUE_TEMPLATE/feature_request.yml",
		".github/pull_request_template.md", "CONTRIBUTING.md", ".editorconfig"]) {
		assert.ok(exists(file), file);
	}
});

test("a tag is the only thing that publishes a release, and it is checked against the versions", () => {
	const release = read(".github/workflows/release.yml");
	assert.match(release, /tags: \["v\*"\]/, "only tags release");
	assert.doesNotMatch(release, /branches:/, "no branch ever publishes");
	assert.match(release, /node scripts\/updates\.mjs/);
	assert.match(release, /gh release create/);
	assert.match(release, /exit 1/, "a tag that disagrees with the versions fails the job");
	// The release runs all of CI and publishes the .xpi CI built: the tests, the build and
	// the run inside Zotero gate it, and what ships is what was checked.
	assert.match(release, /uses: \.\/\.github\/workflows\/ci\.yml/);
	assert.match(release, /release:\n\s+needs: checks\n/, "nothing is published before the checks pass");
	assert.doesNotMatch(release, /npm run build/, "no second build of the same commit");
	const ci = read(".github/workflows/ci.yml");
	assert.match(ci, /workflow_call:/, "the release can call it");
	assert.match(ci, /zotero:\n\s+needs: test-and-build\n/, "the plugin runs inside Zotero once it is built");
	assert.match(ci, /XPI: 1/, "as the packaged .xpi a user installs");
	for (const version of ["7.", "8.", "9.", "10.", "11."]) {
		assert.ok(new RegExp('zotero: \\[.*"' + version.replace(".", "\\.")).test(ci), "Zotero " + version + "x is checked");
	}
});

test("every manifest accepts the same Zotero versions, up to the newest one CI runs", () => {
	const range = path => JSON.parse(read(path)).applications.zotero.strict_max_version;
	const newest = /zotero: \[.*"(\d+)\.[\d.]+"\]/.exec(read(".github/workflows/ci.yml"))[1];
	for (const path of ["src/manifest.json", "test/integration/tester/manifest.json", "test/integration/api-probe/manifest.json",
		"test/integration/live-api-probe/manifest.json", "test/integration/windows/probe/manifest.json"]) {
		assert.equal(range(path), newest + ".*", path);
	}
});

test("the update manifest points at the release the tag will create", async () => {
	const manifest = JSON.parse(read("src/manifest.json"));
	assert.match(manifest.applications.zotero.update_url, /^https:\/\/github\.com\/firekern\/zusia\/releases\/latest\/download\/updates\.json$/);
	const { execFileSync } = await import("node:child_process");
	execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/updates.mjs", import.meta.url))]);
	const updates = JSON.parse(read("updates.json")).addons[manifest.applications.zotero.id].updates[0];
	assert.equal(updates.version, manifest.version);
	assert.equal(updates.update_link, `https://github.com/firekern/zusia/releases/download/v${manifest.version}/zusia.xpi`);
});

test("the repository takes donations through GitHub Sponsors, and the README says where", () => {
	// GitHub draws the Sponsor button from this file, on the default branch only.
	assert.match(read(".github/FUNDING.yml"), /^github: firekern$/m);
	const readme = read("README.md");
	assert.ok(readme.includes("## Support"), "README section ## Support");
	assert.ok(readme.includes("https://github.com/sponsors/firekern"), "the README links the Sponsors page");
});

test("the project is MIT licensed, so a fork is allowed to exist", () => {
	assert.match(read("LICENSE"), /^MIT License/);
	assert.match(read("LICENSE"), /Copyright \(c\) \d{4} .+/);
});

test("every file in src/content/styles is in Zusia.STYLES, and nothing else is", () => {
	// A stylesheet left out of the list is never linked, and its rules are silently missing.
	const listed = /STYLES: \[([^\]]*)\]/.exec(read("src/content/zusia.js"))[1].match(/[\w-]+/g);
	const files = readdirSync(new URL("../src/content/styles/", import.meta.url)).map(name => name.replace(/\.css$/, ""));
	assert.deepEqual([...listed].sort(), files.sort());
});

test("every file a stylesheet points at exists", () => {
	// A relative url() resolves against the stylesheet's own folder, not content/.
	for (const name of readdirSync(new URL("../src/content/styles/", import.meta.url))) {
		for (const [, target] of read("src/content/styles/" + name).matchAll(/url\("?(?!data:)([^")]+)"?\)/g)) {
			assert.ok(existsSync(new URL(target, new URL("../src/content/styles/" + name, import.meta.url))), name + " → " + target);
		}
	}
});

test("every file in src/content/modules is in Zusia.MODULES, and nothing else is", () => {
	// A module left out of the list is never loaded: its members are silently missing in Zotero.
	const listed = /MODULES: \[([^\]]*)\]/.exec(read("src/content/zusia.js"))[1].match(/[\w-]+/g);
	assert.deepEqual([...listed].sort(), moduleFiles().map(name => name.replace(/\.js$/, "")).sort());
	assert.equal(new Set(listed).size, listed.length, "no module listed twice");
});

test("the publish step can be run again after a run that stopped half way", async () => {
	const release = read(".github/workflows/release.yml");
	assert.match(release, /concurrency:\n\s+group: release-\$\{\{ github\.ref \}\}\n\s+cancel-in-progress: false\n/);
	const script = release.slice(release.lastIndexOf("run: |\n") + "run: |\n".length).replace(/^ {10}/gm, "");
	const { execFileSync } = await import("node:child_process");
	// gh is a shell function here: no release, a published one, or the draft an interrupted create leaves.
	const calls = draft => execFileSync("bash", ["-euo", "pipefail", "-c",
		`gh() { if [ "$2" = view ]; then ${draft === null ? "return 1" : "echo " + draft}; else echo "$*"; fi; }\n` + script,
	], { env: { PATH: process.env.PATH, GITHUB_REF_NAME: "v1.2.3" }, encoding: "utf8" }).trim().split("\n");
	assert.deepEqual(calls(null), ["release create v1.2.3 zusia.xpi updates.json --verify-tag --title Zusia v1.2.3 --generate-notes"]);
	const upload = "release upload v1.2.3 zusia.xpi updates.json --clobber";
	assert.deepEqual(calls(false), [upload]);
	assert.deepEqual(calls(true), [upload, "release edit v1.2.3 --draft=false"]);
});

test("every action is pinned to a commit, so a moved tag cannot change what CI runs", () => {
	for (const name of readdirSync(new URL("../.github/workflows/", import.meta.url))) {
		for (const [, action] of read(".github/workflows/" + name).matchAll(/^\s*(?:- )?uses:\s*["']?([^\s"'#]+)/gm)) {
			// A path is this repository's own workflow, at the commit being run.
			if (action.startsWith("./")) continue;
			assert.match(action, /@[0-9a-f]{40}$/, name + ": " + action);
		}
	}
});
