"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// PDF reader: ask about a selection, capture the current page
	// ---------------------------------------------------------------------

	// A page image's long side: enough to read a subscript, and about what an image
	// model scales a page to anyway.
	PAGE_IMAGE_MAX_SIDE: 1600,
	PAGE_IMAGES_KEPT: 8,

	registerReaderHooks() {
		Zotero.Reader.registerEventListener("renderTextSelectionPopup", (event) => {
			try {
				this.renderSelectionButtons(event);
			}
			catch (e) {
				this.logError("renderSelectionButtons", e);
			}
		}, this.id);
	},

	// Two buttons in the reader's text selection popup, styled like its own "Add to Note".
	renderSelectionButtons({ reader, doc, params, append }) {
		let annotation = params && params.annotation;
		if (!annotation || !String(annotation.text || "").trim()) {
			return;
		}
		let label = this.BACKENDS[this.getBackend()].label;
		let container = doc.createElement("div");
		container.className = "zs-selection-actions";
		container.style.cssText = "display: flex; flex-direction: column; gap: 2px;";
		let button = (text, send) => {
			let el = doc.createElement("button");
			el.className = "toolbar-button wide-button";
			el.setAttribute("data-tabstop", "1");
			el.textContent = text;
			el.addEventListener("click", () => {
				try {
					this.askAboutSelection(reader, annotation, send);
				}
				catch (e) {
					this.logError("askAboutSelection", e);
				}
			});
			return el;
		};
		container.append(button("Ask " + label + " about this", false), button("Explain this", true));
		append(container);
	},

	selectionPrompt(text, pageLabel, explain) {
		// PDF text arrives with hard line breaks and runs of spaces; quote it as one line.
		let quote = "> " + String(text).trim().replace(/\s+/g, " ");
		// The label is the PDF's own, and what is written here is sent as the user's words.
		let label = ZusiaMap.cleanLabel(pageLabel);
		let where = label ? " (p. " + label + ")" : "";
		return explain
			? "Explain this passage" + where + ":\n\n" + quote
			: "About this passage" + where + ":\n\n" + quote + "\n\n";
	},

	contextDirFor(item) {
		let paper = item.isAttachment() && item.parentItem ? item.parentItem : item;
		return OS.Path.join(this.getDataDir(), paper.libraryID + "-" + paper.key);
	},

	askAboutSelection(reader, annotation, send) {
		let item = Zotero.Items.get(reader.itemID);
		if (!item) {
			return;
		}
		let dir = this.contextDirFor(item);
		this._drafts.set(dir, {
			text: this.selectionPrompt(annotation.text, annotation.pageLabel, send),
			send,
			selection: {
				text: String(annotation.text).trim(),
				pageLabel: ZusiaMap.cleanLabel(annotation.pageLabel),
				position: annotation.position || null,
				attachmentID: item.id,
			},
		});
		let win = reader._window || Zotero.getMainWindow();
		// The dock is not in Zotero's context pane, which then stays as the reader left it.
		let pane = this._docks.has(win) ? null : win.ZoteroContextPane;
		if (pane && pane.collapsed) {
			pane.togglePane();
		}
		this.revealChat(win);
		for (let root of win.document.querySelectorAll(".zs-root")) {
			let view = this._views.get(root);
			if (view && view.ctx.dir === dir) {
				this.applyDraft(view);
			}
		}
	},

	applyDraft(view) {
		let draft = this._drafts.get(view.ctx.dir);
		if (!draft) {
			return;
		}
		this._drafts.delete(view.ctx.dir);
		if (draft.send && !this._pending.has(view.ctx.dir)) {
			this.startRequest(view, draft.text, [], undefined, { selection: draft.selection });
			return;
		}
		// Ask: the selection is attached when the message is sent with its quote still in it.
		view.draftSelection = draft.selection ? { selection: draft.selection, quote: draft.text.trim() } : null;
		let existing = view.input.value.trim();
		view.input.value = draft.text + (existing ? existing : "");
		this.autoGrow(view.input);
		if (!this._pending.has(view.ctx.dir)) {
			view.root.querySelector(".zs-send").disabled = !this.canSend(view);
		}
		view.input.focus();
		view.input.setSelectionRange(view.input.value.length, view.input.value.length);
	},

	// The open PDF reader showing this paper: the selected tab first, then any other.
	readerFor(ctx, win) {
		if (!ctx || !ctx.paperItem || typeof Zotero.Reader === "undefined") {
			return null;
		}
		let matches = (reader) => {
			if (!reader || reader.type !== "pdf") {
				return false;
			}
			let item = Zotero.Items.get(reader.itemID);
			return !!item && (item.id === ctx.paperItem.id || item.parentItemID === ctx.paperItem.id);
		};
		let tabs = win && win.Zotero_Tabs;
		let selected = tabs && Zotero.Reader.getByTabID(tabs.selectedID);
		if (matches(selected)) {
			return selected;
		}
		return (Zotero.Reader._readers || []).find(matches) || null;
	},

	// The pdf.js viewer of the view the user last worked in (either half of a split view).
	pdfViewer(reader) {
		let internal = reader && reader._internalReader;
		let pdfView = internal && (internal._lastView || internal._primaryView);
		let frame = pdfView && pdfView._iframeWindow;
		frame = frame && (frame.wrappedJSObject || frame);
		return (frame && frame.PDFViewerApplication && frame.PDFViewerApplication.pdfViewer) || null;
	},

	// The canvas pdf.js drew 0-based page `i` on, or null: pdf.js draws only the pages
	// near the view and frees the others.
	drawnPage(viewer, i) {
		let pageView = viewer.getPageView(i);
		let source = pageView && (pageView.canvas || pageView.div?.querySelector("canvas"));
		return source && source.width ? source : null;
	},

	// The text selected in the reader right now, as the annotation its selection popup
	// holds (text, pageLabel, position), or null. The reader clears the popup with the
	// selection, so an old selection is never picked up.
	liveSelection(reader) {
		let state = reader && reader._internalReader && reader._internalReader._state;
		let popup = state && (state.primaryViewSelectionPopup || state.secondaryViewSelectionPopup);
		let annotation = popup && popup.annotation;
		return annotation && String(annotation.text || "").trim() ? annotation : null;
	},

	// PNGs of the 0-based PDF `pages`, copied from pdf.js's canvases into pages/ of the paper
	// folder, for the agents that can open an image: extraction loses figures, colours and
	// tables, and garbles equations. cache/page-images.json records each copy; a page is
	// copied again only for a new version of the file (`stamp`) or a canvas drawn much
	// sharper than the saved copy, which was taken zoomed out. Pages not drawn and never
	// saved are skipped. Past PAGE_IMAGES_KEPT, the least recently used copies are deleted.
	async pageImages(dir, reader, pages, stamp, doc) {
		let viewer = this.pdfViewer(reader);
		if (!viewer) {
			throw new Error("the PDF view is not ready");
		}
		let manifestPath = OS.Path.join(dir, "cache", "page-images.json");
		let manifest = await this.readJSON(manifestPath, { stamp, pages: {} });
		let entries = manifest.stamp === stamp ? manifest.pages : {};
		let doomed = manifest.stamp === stamp ? [] : Object.values(manifest.pages).map(e => e.file);
		await this.ensureCacheDir(dir);
		await Zotero.File.createDirectoryIfMissingAsync(OS.Path.join(dir, "pages"));
		let now = Date.now();
		let out = [];
		for (let i of pages) {
			let file = "pages/page-" + String(i + 1).padStart(3, "0") + ".png";
			let path = OS.Path.join(dir, ...file.split("/"));
			let saved = entries[i] && (await OS.File.exists(path)) ? entries[i] : null;
			let source = i < viewer.pagesCount ? this.drawnPage(viewer, i) : null;
			if (source) {
				let scale = Math.min(1, this.PAGE_IMAGE_MAX_SIDE / Math.max(source.width, source.height));
				let width = Math.round(source.width * scale);
				if (!saved || width > saved.width * 1.25) {
					await this.savePageCanvas(doc, source, path, scale);
					saved = { file, width };
				}
			}
			if (!saved) {
				if (i < viewer.pagesCount) {
					this.log("pageImages: PDF page " + (i + 1) + " is not drawn in the reader, so it has no image");
				}
				continue;
			}
			entries[i] = { file, width: saved.width, used: now };
			out.push({ page: i, file });
		}
		let byUse = Object.keys(entries).sort((a, b) => entries[b].used - entries[a].used);
		for (let key of byUse.slice(this.PAGE_IMAGES_KEPT)) {
			doomed.push(entries[key].file);
			delete entries[key];
		}
		let kept = new Set(Object.values(entries).map(e => e.file));
		for (let file of doomed.filter(f => !kept.has(f))) {
			let path = OS.Path.join(dir, ...file.split("/"));
			if (await OS.File.exists(path)) {
				await OS.File.remove(path);
			}
		}
		await this.writeAtomic(manifestPath, JSON.stringify({ stamp, pages: entries }));
		return out;
	},

	// pdf.js's canvas at `scale`, on white (its pages are transparent), as a PNG at `path`.
	async savePageCanvas(doc, source, path, scale) {
		let canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
		canvas.width = Math.round(source.width * scale);
		canvas.height = Math.round(source.height * scale);
		let context = canvas.getContext("2d");
		context.fillStyle = "#ffffff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(source, 0, 0, canvas.width, canvas.height);
		let blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
		if (!blob) {
			throw new Error("the page could not be copied");
		}
		await Zotero.File.putContentsAsync(path, blob);
	},

	// Copies the page on screen from pdf.js's own canvas (already rendered at the
	// current zoom), on white, into an attachment.
	async captureReaderPage(view, reader) {
		let viewer = this.pdfViewer(reader);
		if (!viewer) {
			throw new Error("the PDF view is not ready");
		}
		let pageView = viewer.getPageView(viewer.currentPageNumber - 1);
		let source = this.drawnPage(viewer, viewer.currentPageNumber - 1);
		if (!source) {
			throw new Error("the page has not been drawn yet; scroll to it and try again");
		}
		let path = this.attachmentPath(view.ctx.dir, "png");
		if (!this.admitImages(view, [path]).length) {
			return;
		}
		await Zotero.File.createDirectoryIfMissingAsync(OS.Path.join(view.ctx.dir, "attachments"));
		await this.savePageCanvas(view.doc, source, path, 1);
		await this.stagePath(view, path);
		if (!view.input.value.trim()) {
			view.input.value = "Page " + (ZusiaMap.cleanLabel(pageView.pageLabel) || viewer.currentPageNumber) + ": ";
			this.autoGrow(view.input);
		}
		view.input.focus();
	},
});
