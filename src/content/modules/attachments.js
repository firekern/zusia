"use strict";

Object.assign(Zusia, {
	// ---------------------------------------------------------------------
	// Images attached to a message: upload, screenshot, paste and drop
	// ---------------------------------------------------------------------

	canSend(view) {
		return !!(view.input.value.trim() || this.stagedPaths(view).length);
	},

	stagedPaths(view) {
		return (this._staged.get(view.ctx.dir) || []).map(a => a.path);
	},

	// Stored messages keep paths relative to the paper's folder.
	imagePaths(dir, msg) {
		// Stored with the separator of the machine that wrote the chat, which may not be this one.
		return (msg.images || []).map(p => OS.Path.join(dir, ...p.split(/[\\/]/)));
	},

	onPasteOrDrop(view, event, transfer) {
		let files = this.imageFiles(transfer);
		if (files.length) {
			event.preventDefault();
			this.stageFiles(view, files).catch(e => this.logError("stageFiles", e));
		}
	},

	imageFiles(transfer) {
		return [...((transfer && transfer.files) || [])].filter(file => this.IMAGE_TYPES[file.type]);
	},

	attachmentPath(dir, ext) {
		this._attachmentSeq = (this._attachmentSeq || 0) + 1;
		return OS.Path.join(dir, "attachments", "image-" + Date.now() + "-" + this._attachmentSeq + "." + ext);
	},

	async imageBase64(path) {
		let data = await OS.File.read(path);
		if (data.length > this.MAX_IMAGE_BYTES) {
			throw new Error("An image exceeds the 10 MB limit.");
		}
		let binary = "";
		for (let i = 0; i < data.length; i += 8192) {
			binary += String.fromCharCode(...data.subarray(i, i + 8192));
		}
		let ext = path.split(".").pop().toLowerCase();
		let mimeType = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[ext];
		if (!mimeType) {
			throw new Error("Use PNG, JPEG, WebP or GIF images.");
		}
		return { data: Zotero.getMainWindow().btoa(binary), mimeType };
	},

	async stageFiles(view, files) {
		let dir = view.ctx.dir;
		await Zotero.File.createDirectoryIfMissingAsync(OS.Path.join(dir, "attachments"));
		for (let file of this.admitImages(view, files, file => file.size)) {
			let path = this.attachmentPath(dir, this.IMAGE_TYPES[file.type]);
			await Zotero.File.putContentsAsync(path, file);
			await this.stagePath(view, path);
		}
	},

	// The images a message still has room for, before any is copied into the paper's folder:
	// an assistant would refuse the rest only once the question is sent. It says what is left out.
	admitImages(view, images, sizeOf = () => 0) {
		let small = images.filter(image => sizeOf(image) <= this.MAX_IMAGE_BYTES);
		let admitted = small.slice(0, Math.max(0, this.MAX_IMAGES - this.stagedPaths(view).length));
		let why = [
			small.length < images.length ? "An image over 10 MB was not attached." : "",
			admitted.length < small.length ? "At most " + this.MAX_IMAGES + " images go with one message." : "",
		].filter(Boolean).join(" ");
		if (why) {
			this.appendMemo(view, why);
		}
		return admitted;
	},

	async stagePath(view, path) {
		let staged = this._staged.get(view.ctx.dir) || [];
		// Two pastes at once can both have been let in for the last place.
		if (!this.admitImages(view, [path]).length) {
			await OS.File.remove(path, { ignoreAbsent: true });
			return;
		}
		staged.push({ path });
		this._staged.set(view.ctx.dir, staged);
		this.renderAttachments(view);
		if (!this._pending.has(view.ctx.dir)) {
			view.root.querySelector(".zs-send").disabled = !this.canSend(view);
		}
	},

	async unstage(view, path) {
		let staged = this._staged.get(view.ctx.dir) || [];
		let entry = staged.find(a => a.path === path);
		this._staged.set(view.ctx.dir, staged.filter(a => a !== entry));
		this.renderAttachments(view);
		if (!this._pending.has(view.ctx.dir)) {
			view.root.querySelector(".zs-send").disabled = !this.canSend(view);
		}
		// Only files never sent are deleted; sent ones belong to the conversation.
		if (entry && !entry.sent) {
			await OS.File.remove(path, { ignoreAbsent: true });
		}
	},

	renderAttachments(view) {
		let tray = view.root.querySelector(".zs-attachments");
		if (!tray) {
			return;
		}
		tray.textContent = "";
		let staged = this._staged.get(view.ctx.dir) || [];
		tray.hidden = !staged.length;
		for (let { path } of staged) {
			tray.appendChild(this.imageThumb(view.doc, path, { onRemove: () => this.unstage(view, path) }));
		}
	},

	imageThumb(doc, path, { onOpen, onRemove } = {}) {
		let thumb = this.el(doc, "span", "zs-thumb");
		let img = doc.createElement("img");
		img.alt = "Attached image";
		img.src = Zotero.File.pathToFileURI(path);
		img.addEventListener("error", () => thumb.classList.add("zs-thumb-missing"));
		thumb.appendChild(img);
		if (onOpen) {
			thumb.classList.add("zs-thumb-open");
			thumb.title = "Open image";
			this.asButton(thumb, (event) => {
				// A click would also fold the message the image is in; a key press brings no event.
				event?.stopPropagation();
				onOpen();
			});
		}
		if (onRemove) {
			let remove = this.iconButton(doc, "zs-small zs-thumb-remove", "Remove image", "remove", (event) => {
				event.stopPropagation();
				onRemove();
			});
			thumb.appendChild(remove);
		}
		return thumb;
	},

	openAttachMenu(root, anchor) {
		let doc = root.ownerDocument;
		let view = this._views.get(root);
		if (!view) {
			return;
		}
		this.openMenu(root, anchor, (menu) => {
			this.menuItem(doc, menu, {
				label: "Upload image…",
				desc: "PNG, JPEG, GIF or WebP",
				onSelect: () => {
					this.closeMenu(root);
					this.pickImages(view).catch(e => this.logError("pickImages", e));
				},
			});
			let reader = this.readerFor(view.ctx, doc.defaultView);
			this.menuItem(doc, menu, {
				label: "Current PDF page",
				desc: reader ? "The page you are reading" : "Open the PDF to capture a page",
				disabled: !reader,
				onSelect: () => {
					this.closeMenu(root);
					this.captureReaderPage(view, reader).catch((e) => {
						this.logError("captureReaderPage", e);
						this.appendError(view, "Could not capture the page: " + (e.message || e));
					});
				},
			});
			if (Zotero.isMac) {
				this.menuItem(doc, menu, {
					label: "Take screenshot",
					desc: "Drag over the area to capture",
					onSelect: () => {
						this.closeMenu(root);
						this.takeScreenshot(view).catch(e => this.logError("takeScreenshot", e));
					},
				});
			}
			menu.appendChild(this.el(doc, "div", "zs-menu-note", "You can also paste or drop an image into the message box."));
		});
	},

	async pickImages(view) {
		let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let picker = new FilePicker();
		picker.init(view.doc.defaultView, "Add images", picker.modeOpenMultiple);
		picker.appendFilter("Images", "*.png; *.jpg; *.jpeg; *.gif; *.webp");
		if (await picker.show() !== picker.returnOK) {
			return;
		}
		await Zotero.File.createDirectoryIfMissingAsync(OS.Path.join(view.ctx.dir, "attachments"));
		let picked = [];
		for (let file of picker.files) {
			let ext = (file.match(/\.(png|jpe?g|gif|webp)$/i) || [])[1];
			if (ext) {
				picked.push({ file, ext: ext.toLowerCase().replace("jpeg", "jpg"), size: (await OS.File.stat(file)).size });
			}
		}
		for (let { file, ext } of this.admitImages(view, picked, image => image.size)) {
			let path = this.attachmentPath(view.ctx.dir, ext);
			await OS.File.copy(file, path);
			await this.stagePath(view, path);
		}
	},

	// macOS's own interactive capture: the user drags over an area, Escape cancels.
	async takeScreenshot(view) {
		let path = this.attachmentPath(view.ctx.dir, "png");
		if (!this.admitImages(view, [path]).length) {
			return;
		}
		await Zotero.File.createDirectoryIfMissingAsync(OS.Path.join(view.ctx.dir, "attachments"));
		let proc = await Subprocess.call({ command: "/usr/sbin/screencapture", arguments: ["-i", "-x", path] });
		await proc.wait();
		if (await OS.File.exists(path)) {
			await this.stagePath(view, path);
			view.input.focus();
		}
	},

	// What the assistant is told about attached images; Claude reads them with its Read tool.
	imageNote(backend, images) {
		if (!images.length) {
			return "";
		}
		let count = images.length === 1 ? "an image" : images.length + " images";
		if (backend === "claude") {
			return "\n\n[The user attached " + count + " to this message. Look at " +
				(images.length === 1 ? "it" : "each") + " with the Read tool before answering: " +
				images.join(", ") + "]";
		}
		return "\n\n[The user attached " + count + " to this message.]";
	},
});
