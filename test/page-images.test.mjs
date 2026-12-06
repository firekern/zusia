import test from "node:test";
import assert from "node:assert/strict";
import { loadPlugin } from "./load-plugin.mjs";

const plain = value => JSON.parse(JSON.stringify(value));
const page = n => ("Page " + n + " text. The sparse autoencoder minimises the reconstruction error.").padEnd(400, "x");

// A reader whose pdf.js has drawn `drawn` (0-based page -> canvas size), and a recorder in
// place of the canvas copy, which jsdom cannot encode.
function readerWith(env, { drawn = {}, pagesCount = 30, pageIndex = 17, popup = null } = {}) {
	const viewer = {
		pagesCount,
		getPageView: i => (i in drawn ? { canvas: drawn[i] } : { canvas: null }),
	};
	const frame = { PDFViewerApplication: { pdfViewer: viewer } };
	const reader = {
		type: "pdf", itemID: 7, tabID: "tab-1",
		_internalReader: {
			_primaryView: { _iframeWindow: frame },
			_state: { primaryViewStats: { pageIndex }, primaryViewSelectionPopup: popup },
		},
	};
	const saved = [];
	env.plugin.savePageCanvas = async (doc, source, path, scale) => {
		saved.push({ path, scale, width: Math.round(source.width * scale) });
		env.files.set(path, "png");
	};
	return { reader, viewer, saved };
}

test("pages are copied once per file version, capped at 1600 px on the long side", async () => {
	const env = loadPlugin();
	const { reader, saved } = readerWith(env, { drawn: { 17: { width: 3000, height: 4000 }, 18: { width: 816, height: 1056 } } });
	const out = await env.plugin.pageImages("/d", reader, [17, 18], "1:100", env.document);
	assert.deepEqual(plain(out), [{ page: 17, file: "pages/page-018.png" }, { page: 18, file: "pages/page-019.png" }]);
	assert.deepEqual(saved.map(s => [s.path, s.width]), [["/d/pages/page-018.png", 1200], ["/d/pages/page-019.png", 816]]);
	assert.equal(saved[0].scale, 0.4);
	assert.equal(saved[1].scale, 1, "a page smaller than the cap is not enlarged");

	await env.plugin.pageImages("/d", reader, [17, 18], "1:100", env.document);
	assert.equal(saved.length, 2, "an unchanged page is not copied again");

	await env.plugin.pageImages("/d", reader, [17], "2:100", env.document);
	assert.equal(saved.length, 3, "a new version of the file is copied again");
	assert.equal(env.files.has("/d/pages/page-019.png"), false, "copies of the old version are deleted");
	assert.deepEqual(Object.keys(JSON.parse(env.files.get("/d/cache/page-images.json")).pages), ["17"]);
});

test("a page drawn much sharper than its copy (zoomed in since) is copied again", async () => {
	const env = loadPlugin();
	const drawn = { 3: { width: 400, height: 520 } };
	const { reader, saved } = readerWith(env, { drawn });
	await env.plugin.pageImages("/d", reader, [3], "s", env.document);
	drawn[3] = { width: 450, height: 585 };
	await env.plugin.pageImages("/d", reader, [3], "s", env.document);
	assert.equal(saved.length, 1, "a little sharper is not worth a copy");
	drawn[3] = { width: 1200, height: 1560 };
	await env.plugin.pageImages("/d", reader, [3], "s", env.document);
	assert.equal(saved.length, 2);
});

test("a page not drawn keeps its saved copy, or is skipped; the least recently used copies go", async () => {
	const env = loadPlugin();
	const drawn = {};
	for (let i = 0; i < 12; i++) {
		drawn[i] = { width: 800, height: 1000 };
	}
	const { reader, viewer } = readerWith(env, { drawn, pagesCount: 12 });
	let clock = 0;
	const realNow = Date.now;
	env.window.Date.now = () => ++clock;
	try {
		for (let i = 0; i < 10; i++) {
			await env.plugin.pageImages("/d", reader, [i], "s", env.document);
		}
	}
	finally {
		env.window.Date.now = realNow;
	}
	const kept = Object.keys(JSON.parse(env.files.get("/d/cache/page-images.json")).pages).map(Number).sort((a, b) => a - b);
	assert.deepEqual(kept, [2, 3, 4, 5, 6, 7, 8, 9]);
	assert.equal(env.files.has("/d/pages/page-001.png"), false);
	assert.equal(env.files.has("/d/pages/page-010.png"), true);

	viewer.getPageView = () => ({ canvas: null });
	const out = await env.plugin.pageImages("/d", reader, [9, 10, 12], "s", env.document);
	assert.deepEqual(plain(out), [{ page: 9, file: "pages/page-010.png" }], "the saved copy stands in; page 11 was never drawn, 13 does not exist");
});

test("only Claude Code and Codex are pointed at page images", () => {
	const { plugin } = loadPlugin();
	assert.equal(plugin.readsPageImages("claude"), true);
	assert.equal(plugin.readsPageImages("codex"), true);
	for (const backend of ["agy", "ollama", "openai"]) {
		assert.equal(plugin.readsPageImages(backend), false, backend);
	}
	assert.deepEqual(plain(plugin.imagedPages({ selectedPage: 4, currentPage: 4 })), [4, 5]);
	assert.deepEqual(plain(plugin.imagedPages({ selectedPage: 2, currentPage: null })), [2]);
	assert.match(plugin.systemPrompt(), /pages\/page-NNN\.png/);
	assert.doesNotMatch(plugin.systemPrompt({ inline: true }), /page-NNN|page image/, "Antigravity has no files");
});

// The paper open in a reader tab, as fulltext.test.mjs sets it up, with the backend stubbed.
function openPaper(env, readerOptions = {}) {
	const { window, plugin } = env;
	const pages = Array.from({ length: 30 }, (_, i) => page(i + 1));
	window.Zotero.PDFWorker = { getFullText: async () => ({ text: pages.join("\f") }) };
	const attachment = {
		id: 7, isAttachment: () => true, parentItemID: 1,
		isFileAttachment: () => true, isPDFAttachment: () => true, fileExists: async () => true,
		get attachmentModificationTime() { return Promise.resolve(1); },
		getFilePathAsync: async () => "/storage/7.pdf",
		getAnnotations: () => [],
	};
	const item = { id: 1, getField: f => (f === "title" ? "SAEs" : ""), getCreators: () => [] };
	window.Zotero.Items = { get: id => (id === 7 ? attachment : id === 1 ? item : null) };
	const made = readerWith(env, readerOptions);
	window.Zotero.Reader = { getByTabID: id => (id === "tab-1" ? made.reader : null), _readers: [made.reader] };
	window.Zotero_Tabs = { selectedID: readerOptions.selectedTab || "tab-1" };
	const requests = [];
	plugin.loadHistory = async () => [];
	plugin.appendHistory = async () => {};
	plugin.loadSessions = async () => ({});
	plugin.saveSessions = async () => {};
	plugin.runBackend = async (backend, request) => {
		requests.push(request);
		return { text: "ok", sessionId: "s" };
	};
	const errors = [];
	plugin.logError = (where, e) => errors.push(where + ": " + e.message);
	return { ctx: { paperItem: item, attachmentItem: null, dir: "/d" }, requests, errors, ...made };
}

const pending = (backend, extra = {}) => ({ backend, partial: "", progress() {}, ...extra });

test("ask: Claude is told where the image of the page on screen and the next one is", async () => {
	const env = loadPlugin();
	const { ctx, requests, saved } = openPaper(env, { drawn: { 17: { width: 1600, height: 2000 }, 18: { width: 1600, height: 2000 } } });
	await env.plugin.ask(ctx, "What is the green square in Figure 3?", pending("claude"));
	const note = env.plugin.questionPrompt(requests[0]);
	assert.match(note, /an image of PDF page 18 is pages\/page-018\.png, an image of PDF page 19 is pages\/page-019\.png; Read it for figures, colours, tables and any equation the text garbled/);
	assert.equal(saved.length, 2);
});

test("ask: a page that cannot be copied is logged and the question still goes", async () => {
	const env = loadPlugin();
	const { ctx, reader, requests, errors } = openPaper(env, { drawn: { 17: { width: 800, height: 1000 } } });
	env.plugin.savePageCanvas = async () => { throw new Error("the page could not be copied"); };
	assert.deepEqual(plain(await env.plugin.ask(ctx, "Why?", pending("claude"))), {});
	assert.deepEqual(errors, ["pageImages: the page could not be copied"]);
	assert.doesNotMatch(env.plugin.questionPrompt(requests[0]), /image of PDF page/);

	reader._internalReader._primaryView = null;
	await env.plugin.ask(ctx, "Again?", pending("claude"));
	assert.equal(errors[1], "pageImages: the PDF view is not ready");
	assert.equal(requests.length, 2);
});

test("ask: Antigravity gets no page images", async () => {
	const env = loadPlugin();
	const { ctx, saved } = openPaper(env, { drawn: { 17: { width: 800, height: 1000 } } });
	await env.plugin.ask(ctx, "Why?", pending("agy"));
	assert.equal(saved.length, 0);
});

const popup = { annotation: { text: "The sparse autoencoder\nminimises the reconstruction error.", pageLabel: "18", position: { pageIndex: 17, rects: [[0, 0, 1, 1]] } } };

test("ask: a message without a quote takes the text selected in the reader, with its page", async () => {
	const env = loadPlugin();
	const { ctx, requests } = openPaper(env, { popup });
	const asked = pending("claude");
	await env.plugin.ask(ctx, "traduci questa frase", asked);
	assert.equal(asked.question, "About this passage (p. 18):\n\n> The sparse autoencoder minimises the reconstruction error.\n\ntraduci questa frase");
	assert.equal(asked.selection.text, "The sparse autoencoder\nminimises the reconstruction error.");
	const note = env.plugin.questionPrompt(requests[0]);
	assert.match(note, /^About this passage \(p\. 18\):/m);
	assert.match(note, /the quoted passage is on PDF page 18, starting at line \d+ of fulltext\.md/);
});

test("ask: a quote already in the message, a passage sent from the popup or a background tab keep the message as typed", async () => {
	const env = loadPlugin();
	const { ctx } = openPaper(env, { popup });
	const quoted = pending("claude");
	await env.plugin.ask(ctx, "About this:\n\n> something else\n\nwhy?", quoted);
	assert.equal(quoted.selection, undefined);
	assert.equal(quoted.question, undefined);

	const explained = pending("claude", { selection: { text: "earlier", position: { pageIndex: 2 } } });
	await env.plugin.ask(ctx, "Explain this passage", explained);
	assert.equal(explained.selection.text, "earlier");

	const env2 = loadPlugin();
	const other = openPaper(env2, { popup, selectedTab: "zotero-pane" });
	const background = pending("claude");
	await env2.plugin.ask(other.ctx, "why?", background);
	assert.equal(background.selection, undefined);
});
