"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Clarifications: what was asked about highlighted text, and the answer
	// ---------------------------------------------------------------------

	loadClarifications(dir) {
		return this.readJSON(OS.Path.join(dir, "clarifications.json"), []);
	},

	saveClarifications(dir, list) {
		return this.writeAtomic(OS.Path.join(dir, "clarifications.json"), JSON.stringify(list, null, 2));
	},

	// Read and rewritten under the folder's lock, like the chat.
	updateClarifications(dir, change) {
		return this.withDirLock(dir, async () => this.saveClarifications(dir, change(await this.loadClarifications(dir))));
	},

	appendClarification(dir, record) {
		return this.updateClarifications(dir, list => [...list, record]);
	},

	// Scrolls to the question a clarification came from. Its index holds for the chat it
	// was asked in, and only until an earlier exchange goes: the question itself decides,
	// in the chat on screen and then in the ones put away, which is opened as a search
	// result would be.
	async showClarification(view, entry) {
		let { dir } = view.ctx;
		let place = questions => (questions[entry.messageIndex] === entry.question ? entry.messageIndex : questions.indexOf(entry.question));
		let index = place([...view.logEl.children].filter(n => n.matches(".zs-user, .zs-turn"))
			.map(n => (n.matches(".zs-user") ? n.dataset.text : null)));
		if (index < 0 && !this._pending.has(dir)) {
			for (let { path } of await this.listArchives(dir)) {
				let found = place((await this.readJSON(path, [])).map(m => (m.role === "user" ? m.text : null)));
				let restored = found < 0 ? null : await this.swapChat(dir, path);
				if (restored) {
					this.renderMessages(view, restored);
					index = found;
					break;
				}
			}
		}
		if (index < 0) {
			this.appendMemo(view, this._pending.has(dir)
				? "That question is in another chat of this paper. Open it once the answer is done."
				: "That question is no longer in any chat of this paper.");
			return;
		}
		this._jump = { dir, index };
		this.applyJump(view);
	},

	// A panel over the chat: the list of clarifications, or one of them in full.
	async openClarifications(root) {
		let view = this._views.get(root);
		if (!view) {
			return;
		}
		let doc = root.ownerDocument;
		let { panel, head, body, close } = this.openPanel(root, { label: "Clarifications", icon: "clarifications" });
		let back = this.iconButton(doc, "zs-small zs-panel-back", "All clarifications", "previous", () => showList());
		head.prepend(back);
		let closePanel = () => panel.remove();

		let list = (await this.loadClarifications(view.ctx.dir)).sort((a, b) => (b.ts || 0) - (a.ts || 0));

		let showList = () => {
			back.hidden = true;
			body.textContent = "";
			if (!list.length) {
				let empty = this.el(doc, "div", "zs-clar-empty");
				let mascot = this.MASCOTS[this.getAppearance().mascot].icon;
				empty.append(this.svgIcon(doc, mascot || "clarifications", mascot ? "zs-mascot" : "zs-clar-empty-icon"),
					this.el(doc, "div", "zs-clar-empty-title", "Nothing saved yet"),
					this.el(doc, "div", "zs-clar-empty-sub", "Select text in the PDF, then Ask or Explain."));
				body.appendChild(empty);
				return;
			}
			for (let entry of list) {
				let item = this.el(doc, "button", "zs-clar-item");
				item.type = "button";
				item.title = "Open this clarification";
				let top = this.el(doc, "div", "zs-clar-item-top");
				top.append(this.svgIcon(doc, "quote", "zs-clar-quote-icon"), this.el(doc, "span", "zs-clar-passage", entry.passage || ""));
				let meta = this.el(doc, "div", "zs-clar-meta");
				if (entry.pageLabel) {
					meta.appendChild(this.el(doc, "span", "zs-clar-page", "p. " + entry.pageLabel));
				}
				meta.appendChild(this.el(doc, "span", "zs-clar-when", this.formatWhen(entry.ts)));
				let backendIcon = this.svgIcon(doc, this.BACKEND_ICONS[entry.backend] || "sparkle", "zs-clar-backend");
				backendIcon.title = (this.BACKENDS[entry.backend] || {}).label || "";
				meta.appendChild(backendIcon);
				item.append(top, meta);
				item.addEventListener("click", () => showDetail(entry));
				body.appendChild(item);
			}
		};

		let showDetail = (entry) => {
			back.hidden = false;
			body.textContent = "";
			let detail = this.el(doc, "div", "zs-clar-detail");
			let section = (icon, label, content, className) => {
				let box = this.el(doc, "section", "zs-clar-section " + (className || ""));
				let heading = this.el(doc, "div", "zs-clar-heading");
				heading.append(this.svgIcon(doc, icon), this.el(doc, "span", null, label));
				box.append(heading, content);
				detail.appendChild(box);
				return box;
			};
			let passage = this.el(doc, "blockquote", "zs-clar-passage-full", entry.passage || "");
			let passageBox = section("quote", entry.pageLabel ? "Passage · p. " + entry.pageLabel : "Passage", passage);
			passageBox.classList.add("zs-clar-passage-box");

			let prompt = this.el(doc, "pre", "zs-clar-prompt", entry.prompt || entry.question || "");
			section("prompt", "Prompt sent", prompt);
			if (entry.instructions) {
				let details = doc.createElement("details");
				details.className = "zs-clar-instructions";
				let summary = doc.createElement("summary");
				summary.textContent = "Instructions given to the assistant";
				details.append(summary, this.el(doc, "pre", null, entry.instructions));
				detail.appendChild(details);
			}
			let answer = this.el(doc, "div", "zs-msg zs-rich zs-clar-answer");
			this.renderRich(doc, answer, entry.answer || "");
			let run = [(this.BACKENDS[entry.backend] || {}).label, entry.model && this.modelLabel(entry.backend, entry.model), this.cutShort(entry)].filter(Boolean).join(" · ");
			section("answer", run ? "Answer · " + run : "Answer", answer);

			let actions = this.el(doc, "div", "zs-clar-actions");
			let chat = this.iconButton(doc, "zs-clar-chat", "Show in the chat", "newChat", () => {
				closePanel();
				this.showClarification(view, entry).catch(e => this.logError("showClarification", e));
			});
			let pdf = this.iconButton(doc, "zs-clar-pdf", "Open the passage in the PDF", "openPdf", () => {
				let location = entry.position ? { position: entry.position } : entry.pageLabel ? { pageLabel: entry.pageLabel } : undefined;
				Promise.resolve(Zotero.Reader.open(entry.attachmentID, location)).catch(e => this.logError("open PDF", e));
			});
			pdf.disabled = !entry.attachmentID;
			let copy = this.iconButton(doc, "zs-clar-copy", "Copy the prompt", "copy", () => {
				Zotero.Utilities.Internal.copyTextToClipboard(entry.prompt || entry.question || "");
				copy.title = "Copied";
			});
			let remove = this.iconButton(doc, "zs-clar-delete", "Delete this clarification", "trash", async () => {
				list = list.filter(e => e !== entry);
				showList();
				await this.updateClarifications(view.ctx.dir, stored => stored.filter(e => e.id !== entry.id));
			});
			actions.append(chat, pdf, copy, this.el(doc, "span", "zs-spacer"), remove);
			detail.insertBefore(actions, detail.firstChild);
			body.appendChild(detail);
			this.fitWideContent(answer);
		};

		showList();
		doc.defaultView.setTimeout(() => (body.querySelector(".zs-clar-item") || close).focus(), 0);
		return panel;
	},
});
