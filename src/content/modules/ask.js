"use strict";

Object.assign(Zusia, {
	// Asks the last question again. Its exchange leaves the screen, not the disk: it is
	// replaced once there is a new answer, so one that fails or is stopped loses nothing.
	async retry(view, index) {
		let { dir } = view.ctx;
		let history = await this.loadHistory(dir);
		// Checked after the read: a second click got here while the first was reading.
		if (this._pending.has(dir)) {
			return;
		}
		let asked = history[index - 1];
		if (index !== history.length - 1 || asked?.role !== "user") {
			// The chat went on in another window: this is no longer its last answer.
			this.renderMessages(view, history);
			return;
		}
		if (this.needsAPIModel(view)) {
			return;
		}
		this.renderMessages(view, history.slice(0, index - 1));
		this.startRequest(view, asked.text, this.imagePaths(dir, asked), asked.modes || [], { replace: index - 1 });
	},

	async showPending(view, pending) {
		let { doc, logEl } = view;
		let win = doc.defaultView;
		let label = this.BACKENDS[pending.backend].label;

		logEl.querySelector(".zs-empty")?.remove();
		view.root.dataset.chatting = "true";
		logEl.querySelectorAll(".zs-turn.zs-last").forEach(turn => turn.classList.remove("zs-last"));
		this.appendUser(view, pending.question, pending.images, pending.modes);

		// zs-live marks the answer still being written, for the layouts that show it (Visual's buddy).
		let turn = this.el(doc, "div", "zs-turn zs-live");
		let live = this.el(doc, "div", "zs-msg zs-assistant");
		// zs-rich as on a finished answer: its blocks are styled under that class.
		let content = this.el(doc, "div", "zs-live-content zs-rich");
		let typing = this.el(doc, "div", "zs-typing");
		typing.setAttribute("aria-busy", "true");
		let spinner = this.el(doc, "span", "zs-spinner");
		let elapsed = this.el(doc, "span", "zs-elapsed zs-shimmer");
		let seconds = this.el(doc, "span", "zs-seconds");
		typing.append(spinner, elapsed, seconds);
		let steps = this.el(doc, "div", "zs-live-steps");
		live.append(steps, content, typing);
		turn.appendChild(live);
		logEl.appendChild(turn);
		this.scrollToEnd(logEl);
		this.setBusy(view, true);

		// Follow the answer only if the user has not scrolled up to read.
		let following = () => logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40 && this.getBehaviour().autoScroll;
		let renderedText = null;
		let renderTimer = null;
		let tick = () => {
			let what = pending.status || (pending.partial ? "writing" : "thinking");
			let secs = Math.round((Date.now() - pending.startedAt) / 1000);
			elapsed.textContent = label + " is " + what;
			seconds.textContent = secs >= 8 ? secs + "s" : "";
		};
		let renderPartial = () => {
			renderTimer = null;
			if (!live.isConnected || pending.partial === renderedText) {
				return;
			}
			let follow = following();
			renderedText = pending.partial;
			let next = this.el(doc, "div");
			if (pending.partial) {
				this.renderRich(doc, next, this.withoutIncompleteMath(pending.partial));
			}
			this.patchChildren(content, next);
			this.linkTheorems(logEl);
			if (follow) {
				this.scrollToEnd(logEl);
			}
			this.updateJump(view.root);
			this.fitWideContent(content);
		};
		let renderedSteps = 0;
		let renderSteps = () => {
			let list = pending.steps || [];
			while (renderedSteps < list.length) {
				steps.appendChild(this.renderStepRow(doc, list[renderedSteps++]));
			}
			steps.classList.toggle("zs-thinking", !!pending.thinking && !pending.partial);
		};
		let listener = () => {
			tick();
			renderSteps();
			if (!renderTimer) {
				renderTimer = win.setTimeout(renderPartial, 150);
			}
		};
		pending.listeners.add(listener);
		tick();
		renderSteps();
		renderPartial();
		let timer = win.setInterval(tick, 1000);

		let result;
		try {
			result = await pending.promise;
		}
		finally {
			win.clearInterval(timer);
			if (renderTimer) {
				win.clearTimeout(renderTimer);
			}
			pending.listeners.delete(listener);
		}

		if (!logEl.isConnected) {
			// The pane re-rendered meanwhile; the new view shows the saved answer.
			return;
		}

		let history = await this.loadHistory(view.ctx.dir);
		let place = following() ? null : logEl.scrollTop;
		this.renderMessages(view, history);
		if (place !== null) {
			// The finished answer is drawn afresh, which goes to its end: back to where they read.
			logEl.scrollTop = place;
			this.updateJump(view.root);
		}
		// An error speaks for itself, as an alert.
		if (!result.error) {
			this.announce(view.root, result.cancelled ? "Stopped before an answer." : label + " has answered.");
		}
		// Saved with half an answer, or asked again with Retry: the question is in the chat.
		let stored = result.saved || pending.replace != null;
		if (!stored && (result.error || result.cancelled && this.canSend(view))) {
			logEl.querySelector(".zs-empty")?.remove();
			this.appendUser(view, pending.question, pending.images, pending.modes);
		}
		if (result.cancelled && !stored) {
			if (this.canSend(view)) {
				// The message box holds something new already.
				this.appendError(view, "This question is not saved in the chat. Ask it again, or copy what you need of it.",
					{ title: "Stopped before an answer", retry: () => this.askAgain(view, pending) });
			}
			else {
				// Nothing was answered: give the question back so it can be edited and resent.
				this.editPrompt(view, pending.question, pending.images);
			}
		}
		if (result.error) {
			let diagnostic = result.diagnostic;
			if (result.partialText && !result.saved) this.appendAssistant(view, { text: result.partialText, incomplete: true });
			this.appendError(view, result.error + (diagnostic?.help ? "\n\n" + diagnostic.help : ""), {
				title: diagnostic?.title || label + " could not answer",
				expanded: this.isAPIBackend(pending.backend),
				recovery: diagnostic?.action === "settings" ? { label: diagnostic.actionLabel, run: () => this.openSettings() } : null,
				retry: () => (stored ? this.retry(view, history.length - 1) : this.askAgain(view, pending)),
			});
		}
		this.setBusy(view, false);
		view.input.focus();
	},

	// A question that is only on screen, sent again on the chat as it is by now. It stays
	// there when nothing can be sent.
	async askAgain(view, pending) {
		let history = await this.loadHistory(view.ctx.dir);
		if (this._pending.has(view.ctx.dir) || this.needsAPIModel(view)) {
			return;
		}
		this.renderMessages(view, history);
		this.startRequest(view, pending.question, pending.images, pending.modes, { selection: pending.selection });
	},

	// Claude Code's Read and Codex's image viewer open a PNG in the paper folder. Antigravity
	// gets no files, the APIs no tools, and what an ACP agent's tools read varies.
	readsPageImages(backend) {
		return backend === "claude" || backend === "codex";
	},

	// The pages worth a picture: the quoted passage's, the one on screen and the next,
	// which a figure or an equation often runs onto.
	imagedPages(files) {
		let next = Number.isInteger(files.currentPage) ? files.currentPage + 1 : null;
		return [...new Set([files.selectedPage, files.currentPage, next])].filter(Number.isInteger);
	},

	// A message with no quote, sent while text is selected in the reader on screen, asks
	// about that text ("translate this sentence"): it goes in as the quoted passage, with
	// its page, as the reader's "Ask about this" would have put it.
	attachLiveSelection(pending, question, reader) {
		if (pending.selection || !reader || /^>/m.test(question || "")) {
			return question;
		}
		let live = this.liveSelection(reader);
		if (!live) {
			return question;
		}
		pending.selection = {
			text: String(live.text).trim(),
			pageLabel: ZusiaMap.cleanLabel(live.pageLabel),
			position: live.position || null,
			attachmentID: reader.itemID,
		};
		pending.question = this.selectionPrompt(live.text, live.pageLabel, false) + (question || "");
		return pending.question;
	},

	// Resolves to {} once the answer is saved, {cancelled} when Stop came before any of it,
	// or {error, diagnostic, partialText, saved}: `saved` when the exchange is in the chat
	// all the same, with the part of the answer there was. `pending.replace` is the index of
	// the question a Retry asks again.
	async ask(ctx, question, pending) {
		let { backend, replace = null } = pending;
		let label = this.BACKENDS[backend].label;
		let answer = "";
		let saved = false;
		try {
			pending.progress({ status: "reading the paper" });
			let win = Zotero.getMainWindow();
			let reader = this.readerFor(ctx, win);
			let currentPage = this.readerPageIndex(reader);
			// A reader in a background tab still steers which pages are kept, but the user is not looking at it.
			let onScreen = reader && (!reader.tabID || reader.tabID === win?.Zotero_Tabs?.selectedID);
			// Runs before the first await, so showPending, which starts right after, shows the
			// question with the passage it now carries.
			question = this.attachLiveSelection(pending, question, onScreen ? reader : null);
			let selection = pending.selection;
			if (selection) {
				selection.pageLabel = ZusiaMap.cleanLabel(selection.pageLabel);
			}
			let selectedPage = selection && selection.position ? selection.position.pageIndex : null;
			let files = await this.exportContext(this.withOpenAttachment(ctx, reader),
				{ focus: [selectedPage, currentPage].filter(Number.isInteger), reader });
			files.selectedPage = Number.isInteger(selectedPage) ? selectedPage : null;
			files.currentPage = onScreen ? currentPage : null;
			files.query = question || "";
			files.selectionText = selection ? selection.text || "" : "";
			let located = [files.selectedPage, files.currentPage].filter(Number.isInteger);
			Object.assign(files, await this.locateInText(ctx.dir, files, located));
			// A scan has no text to send, and its pages are then what the assistant can read.
			if (this.readsPageImages(backend) && this.sendingFullText() && reader && located.length) {
				try {
					files.pageImages = await this.pageImages(ctx.dir, reader, this.imagedPages(files),
						reader.itemID + "@" + await this.fileStamp(this.withOpenAttachment(ctx, reader).attachmentItem), win.document);
				}
				catch (e) {
					// The images only help: the question goes on with the text alone.
					this.logError("pageImages", e);
				}
			}
			if (Number.isInteger(selectedPage) && selection.pageLabel) {
				await this.recordAnchor(ctx.dir, selectedPage, selection.pageLabel);
			}
			if (files.structure && Number.isInteger(files.currentPage)) {
				await this.recordPage(ctx.dir, files.currentPage, files.structure);
			}
			// With tracking off, a position stored earlier is not sent either.
			files.progress = this.trackingReading() ? await this.loadProgress(ctx.dir) : null;
			files.memory = await this.loadMemory(ctx.dir);
			files.gists = this.gisting() ? await this.loadGists(ctx.dir) : null;
			if (files.gists && files.structure && this.isPaged(files)) {
				this.queueMissingGists(ctx.dir, files.structure, files.fullText.pages, files.progress, files.gists);
			}
			let stored = await this.loadHistory(ctx.dir);
			let history = replace === null ? stored : stored.slice(0, replace);
			let sessions = await this.loadSessions(ctx.dir);
			for (let known of Object.values(sessions)) {
				known.seen = Math.min(known.seen || 0, history.length);
			}
			let session = this.isAPIBackend(backend) ? null : sessions[backend] || null;
			// An edited prompt, style or language starts a new session and the chat so far is
			// replayed into it: Codex and Antigravity never see the edit otherwise, and a resumed
			// Claude chat keeps answering in the old voice although it gets the new prompt.
			let promptHash = this.promptHash(backend);
			if (session && (session.prompt !== this.PROMPT_VERSION || session.promptHash !== promptHash)) {
				session = null;
			}
			// Every page an Antigravity conversation was sent stays in it; a long one starts
			// afresh, and the reading memory carries what matters across.
			if (session && session.paper && session.paper.chars > this.AGY_SESSION_CHARS) {
				this.log(label + ": the conversation holds " + session.paper.chars + " characters of pages, starting a new one");
				session = null;
			}

			let images = pending.images || [];
			if (images.length && !this.BACKENDS[backend].images) {
				return { error: label + " cannot see images from the sidebar. Switch to an assistant that accepts images, or remove the attachment and ask again." };
			}
			let request = {
				ctx, files, history, session, images,
				apiConfig: pending.apiConfig,
				question: (question || "Look at the attached image.") + this.imageNote(backend, images) +
					this.modeInstructions(pending.modes),
				model: pending.model,
				effort: pending.effort,
				// Antigravity may open with a NEED_PAGES line, which is never shown.
				onProgress: backend === "agy" ? this.holdNeedPages(pending.progress) : pending.progress,
				onSpawn: (proc) => {
					pending.proc = proc;
					if (pending.cancelled) {
						proc.kill();
					}
				},
			};
			let result = await this.runBackend(backend, request);
			let sent = request;

			// A stale or expired session makes the CLI fail; fall back to a fresh
			// session once instead of failing the whole request.
			if (result.resumeFailed && session && !pending.cancelled) {
				this.log(label + ": resume failed (" + result.error + "), retrying as a new session");
				pending.progress({ text: "", status: "starting a new session" });
				sent = Object.assign({}, request, { session: null });
				result = await this.runBackend(backend, sent);
			}
			let paper = this.sessionPaper(backend, files, sent.session);
			let need = backend === "agy" && !pending.cancelled && result.text ? this.parseNeedPages(result.text, files) : null;
			if (need) {
				result = await this.followUpWithPages(sent, result, paper, need, pending);
				if (need.length) {
					paper = this.addSentPages(paper, need, files);
				}
			}

			let meta = { backend, model: pending.model || undefined, effort: pending.effort || undefined };
			if (result.metrics) meta.metrics = result.metrics;
			if ((pending.steps && pending.steps.length) || pending.thoughtMs) {
				meta.activity = { steps: pending.steps || [], thoughtMs: Math.round(pending.thoughtMs || 0) };
			}
			if (pending.cancelled) {
				if (!pending.partial.trim()) {
					return { cancelled: true };
				}
				result = { text: pending.partial.trim(), sessionId: result.sessionId, stopped: true };
			}
			else if (!result.text) {
				let partial = (result.partialText || "").trim();
				if (!partial) {
					// In words not known here, this can still be the session's fault, and it would
					// fail every question from now on: two failures in a row give it up.
					if (sent.session && !this.isRateLimited(result.error)) {
						if (sent.session.failed) {
							delete sessions[backend];
						}
						else {
							sent.session.failed = true;
						}
						await this.saveSessions(ctx.dir, sessions);
					}
					return { error: result.error || label + " returned no text.", diagnostic: result.diagnostic };
				}
				result = Object.assign({}, result, { text: partial, incomplete: true });
			}
			answer = result.text;
			// Half an answer does not take the place of a whole one: it goes after it.
			let whole = replace !== null && !this.cutShort(stored[replace + 1]);
			let at = replace === null || (whole && (result.stopped || result.incomplete)) ? null : replace;
			let turnPage = Number.isInteger(files.currentPage) ? files.currentPage : files.selectedPage;
			// The PDF page the question was asked on, 1-based like the markers, which the
			// memory's items cite.
			await this.appendHistory(ctx.dir, [
				Object.assign({ role: "user", text: question, ts: Date.now() },
					Number.isInteger(turnPage) ? { page: turnPage + 1 } : {},
					images.length ? { images: images.map(p => p.startsWith(ctx.dir) ? p.slice(ctx.dir.length).replace(/^[\/\\]+/, "") : p) } : {},
					pending.modes && pending.modes.length ? { modes: pending.modes } : {}),
				Object.assign({ role: "assistant", text: result.text, ts: Date.now() }, meta, result.stopped ? { stopped: true } :
					result.incomplete ? { incomplete: true } : result.truncated ? { truncated: true } : {}),
			], { replace: at });
			saved = true;
			let index = at ?? stored.length;
			if (pending.selection) {
				try {
					await this.appendClarification(ctx.dir, {
						id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
						ts: Date.now(),
						passage: pending.selection.text,
						pageLabel: pending.selection.pageLabel || "",
						position: pending.selection.position || null,
						attachmentID: pending.selection.attachmentID || null,
						question,
						prompt: request.question,
						instructions: this.sentInstructions(backend, sent.session),
						answer: result.text,
						stopped: !!result.stopped,
						incomplete: !!result.incomplete,
						backend,
						model: pending.model || "",
						effort: pending.effort || "",
						messageIndex: index,
					});
				}
				catch (e) {
					this.logError("appendClarification", e);
				}
			}
			let outline = files.structure && Number.isInteger(turnPage) ? files.structure.outline : null;
			let memory = await this.recordTurn(ctx.dir, {
				ts: Date.now(),
				page: Number.isInteger(turnPage) ? turnPage + 1 : null,
				section: outline ? ZusiaMap.sectionOf(outline, turnPage)?.id ?? null : null,
				chapter: outline ? ZusiaMap.chapterOf(outline, turnPage)?.id ?? null : null,
				refs: ZusiaMap.findObjectRefs(question || "").map(ref => ref.kind + ":" + (ref.id ?? ref.label)),
				backend,
			});
			let [before, now] = memory.turns.slice(-2);
			let crossed = !!(before && now && before.chapter && now.chapter && before.chapter !== now.chapter);
			// The answer is saved by now; a memory that cannot be scheduled must not fail it.
			await this.scheduleConsolidation(ctx.dir, crossed ? "chapter" : "turn")
				.catch(e => this.logError("scheduling memory consolidation", e));
			if (result.sessionId && !result.incomplete) {
				// `map` is the section the session last got the whole map for.
				let map = this.mapDue(files, sent.session, backend !== "agy") ? { section: this.mapSection(files) } : (sent.session && sent.session.map) || null;
				// After a stopped Retry both answers stay, and this session was not shown the first.
				sessions[backend] = { id: result.sessionId, seen: at === replace ? index + 2 : replace, prompt: this.PROMPT_VERSION,
					promptHash, paper, map };
			}
			if (result.sessionId || at !== null) {
				await this.saveSessions(ctx.dir, sessions);
			}
			this.refreshReadingChips(ctx.dir);
			return result.incomplete ? { error: result.error || label + " stopped before the end.", diagnostic: result.diagnostic, partialText: answer, saved } : {};
		}
		catch (e) {
			this.logError("ask", e);
			let error = String((e && e.message) || e);
			// An answer that could not be written is still shown.
			return pending.cancelled && !answer ? { cancelled: true } : Object.assign({ error, saved }, answer ? { partialText: answer } : {});
		}
		finally {
			this._pending.delete(ctx.dir);
			// Memory jobs wait while a question runs.
			this.pumpJobs();
		}
	},
});
