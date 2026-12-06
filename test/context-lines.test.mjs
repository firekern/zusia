import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin } from "./load-plugin.mjs";

const FILE = [
	"# Full text",
	"",
	"--- page 1 ---",
	"Title and abstract.",
	"",
	"--- page 2 (printed 18) ---",
	"The sparse autoencoder minimises the",
	"reconstruction error plus an L1 penalty",
	"on the code.",
	"",
	"",
	"--- page 3 ---",
	"Results.",
	"",
].join("\n");

test("page line ranges run from the marker to the last line of text before the next one", () => {
	const { plugin } = loadPlugin();
	assert.deepEqual(JSON.parse(JSON.stringify(plugin.pageLineRanges(FILE))), {
		0: { first: 3, last: 4 },
		1: { first: 6, last: 9 },
		2: { first: 12, last: 13 },
	});
	assert.deepEqual({ ...plugin.pageLineRanges("no markers at all") }, {});
});

test("a quoted passage is found across the file's line breaks, on its own page only", () => {
	const { plugin } = loadPlugin();
	assert.equal(plugin.quoteStartLine(FILE, "minimises the reconstruction error plus an L1 penalty", 6, 9), 7);
	assert.equal(plugin.quoteStartLine(FILE, "reconstruction error plus an L1 penalty on the code", 6, 9), 8);
	// The selection runs on past what the extraction kept: the first four words still place it.
	assert.equal(plugin.quoteStartLine(FILE, "plus an L1 penalty on every feature that fires", 6, 9), 8);
	assert.equal(plugin.quoteStartLine(FILE, "Title and abstract.", 6, 9), null, "another page's text is not a match");
	assert.equal(plugin.quoteStartLine(FILE, "the code", 6, 9), null, "two words place nothing");
	assert.equal(plugin.quoteStartLine(FILE, "a (b) [c] $d", 1, 13), null, "regex characters in the quote are literal");
});

test("the context note gives the page's lines and the quote's line to the backends with files", () => {
	const { plugin } = loadPlugin();
	const files = {
		fullText: { status: "ok", paged: true, pages: ["a", "b", "c"], file: { name: "fulltext.md", paged: true, complete: true, total: 3 } },
		structure: null,
		selectedPage: 1,
		currentPage: 1,
		textLines: { 1: { file: "fulltext.md", first: 6, last: 9 } },
		quoteLine: { file: "fulltext.md", line: 7 },
	};
	let note = plugin.contextNote(files);
	assert.match(note, /the quoted passage is on PDF page 2, starting at line 7 of fulltext\.md;/);
	assert.match(note, /the user is viewing PDF page 2, lines 6–9 of fulltext\.md/);
	files.quoteLine = null;
	assert.match(plugin.contextNote(files), /the quoted passage is on PDF page 2, lines 6–9 of fulltext\.md;/, "no match: the page's lines");
	assert.doesNotMatch(plugin.contextNote(files, null, { withFiles: false }), /lines|line \d/, "no files, no line numbers");
});

test("locateInText reads the page's lines from the file written for it", async () => {
	const { plugin, files } = loadPlugin();
	files.set("/d/fulltext.md", FILE);
	const pages = ["Title and abstract.", "x", "Results."];
	const located = await plugin.locateInText("/d", {
		fullText: { status: "ok", paged: true, pages }, structure: null,
		selectedPage: 1, selectionText: "The sparse autoencoder minimises the reconstruction",
	}, [1, 2]);
	assert.deepEqual(JSON.parse(JSON.stringify(located)), {
		textLines: { 1: { file: "fulltext.md", first: 6, last: 9 }, 2: { file: "fulltext.md", first: 12, last: 13 } },
		quoteLine: { file: "fulltext.md", line: 6 + 1 },
	});
	assert.deepEqual(JSON.parse(JSON.stringify(await plugin.locateInText("/d", { fullText: { status: "off" } }, [1]))), { textLines: {}, quoteLine: null });
});

test("a book's section file is named by placeOf, so the lines follow it without the name again", () => {
	const { plugin } = loadPlugin();
	const pages = Array.from({ length: plugin.BOOK_MIN_PAGES }, () => "p");
	const structure = { files: [{ name: "02-signals.md", start: 0, end: pages.length - 1 }], outline: [], outlineMethod: "chunks", labels: [] };
	const files = { fullText: { status: "ok", paged: true, pages }, structure };
	assert.equal(plugin.textFileOf(files, 3), "text/02-signals.md");
	files.textLines = { 3: { file: "text/02-signals.md", first: 40, last: 61 } };
	assert.equal(plugin.linesOf(files, 3, true, true), ", lines 40–61");
	assert.equal(plugin.linesOf(files, 3, true, false), ", lines 40–61 of text/02-signals.md");
});
