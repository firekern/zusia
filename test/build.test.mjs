// The .xpi is a function of the tree: a rebuild of the same files gives the same bytes.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const found = name => process.env.PATH.split(delimiter).map(dir => join(dir, name)).find(path => statSync(path, { throwIfNoEntry: false })?.isFile());

// Builds a copy of the tree twice, changing in between what a checkout can change
// without changing a file: mtimes, group permissions and the time zone.
function buildTwice(t, env) {
	const tmp = mkdtempSync(join(tmpdir(), "zusia-build-"));
	t.after(() => rmSync(tmp, { recursive: true, force: true }));
	cpSync(join(repo, "build.sh"), join(tmp, "build.sh"));
	cpSync(join(repo, "src"), join(tmp, "src"), { recursive: true });
	const files = readdirSync(join(tmp, "src"), { recursive: true }).map(name => join(tmp, "src", name)).filter(path => statSync(path).isFile());
	const build = (date, mode, TZ, out) => {
		for (const file of files) {
			chmodSync(file, mode);
			utimesSync(file, date, date);
		}
		execFileSync(env.BASH_PATH, [join(tmp, "build.sh"), out], { cwd: tmp, env: { ...env, TZ }, stdio: "pipe" });
		assert.equal(statSync(files[0]).mtimeMs, date.getTime(), "the build leaves src/ as it found it");
		return createHash("sha256").update(readFileSync(join(tmp, out))).digest("hex");
	};
	const first = build(new Date("2001-02-03T04:05:06Z"), 0o644, "UTC", "first.xpi");
	const second = build(new Date("2024-05-06T07:08:09Z"), 0o664, "Asia/Tokyo", "second.xpi");
	assert.equal(second, first);
}

test("building the same tree twice gives the same .xpi", t => {
	buildTwice(t, { ...process.env, BASH_PATH: found("bash") });
});

test("so does the python3 fallback, on a machine without zip", { skip: !found("python3") && "no python3" }, t => {
	const bin = mkdtempSync(join(tmpdir(), "zusia-bin-"));
	t.after(() => rmSync(bin, { recursive: true, force: true }));
	for (const tool of ["basename", "chmod", "cp", "dirname", "find", "mkdir", "mktemp", "mv", "python3", "rm", "touch"]) {
		symlinkSync(found(tool), join(bin, tool));
	}
	buildTwice(t, { ...process.env, PATH: bin, BASH_PATH: found("bash") });
});
