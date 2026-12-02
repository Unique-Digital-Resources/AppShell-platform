/**
 * Application Frontend — Document Dialog
 * ==========================================
 * A small modal for the document lifecycle commands: exporting the current
 * human-readable document (read-only textarea + copy) and importing one
 * (editable textarea + parse/restore on submit, with an error line).
 * Vanilla DOM + the --dock-* theme variables; returns a dispose function.
 *
 * Architecture position: application/frontend (application-specific UI).
 * Spec: docs/02-formal-architecture-specification.md §8.2.
 */

import "./document-dialog.css";
import { el } from "@shared/reusable-ui/vanilla/docking/dom";

export interface DocumentDialogOptions {
  mode: "export" | "import";
  /** The current document text (export body / import initial content). */
  text: string;
  /** Import path: parse + restore every engine. Errors render inline. */
  onImport?: (text: string) => { ok: true } | { ok: false; error: string };
  onClose: () => void;
}

/** Mount the document dialog modal (appended to document.body). */
export function mountDocumentDialog(opts: DocumentDialogOptions): () => void {
  let disposed = false;

  const isExport = opts.mode === "export";

  const overlay = el("div", { class: "doc-dialog-overlay", role: "dialog", "aria-modal": "true" });
  const card = el("div", { class: "doc-dialog" });

  const title = el("div", { class: "doc-dialog-title" }, [
    isExport ? "Export document" : "Import document",
  ]);
  const hint = el("div", { class: "doc-dialog-hint" }, [
    isExport
      ? "The full human-readable source of truth: layers, board, timeline, docking."
      : "Paste a graphics document — every editor restores from it.",
  ]);

  const textarea = el("textarea", {
    class: "doc-dialog-text",
    spellcheck: "false",
    "aria-label": isExport ? "Document text" : "Paste document text",
  }) as HTMLTextAreaElement;
  textarea.value = opts.text;
  textarea.readOnly = isExport;

  const errorLine = el("div", { class: "doc-dialog-error" });

  const buttons = el("div", { class: "doc-dialog-buttons" });
  const closeBtn = el("button", { class: "doc-dialog-btn" }, [isExport ? "Close" : "Cancel"]);
  closeBtn.addEventListener("click", () => dispose());
  buttons.appendChild(closeBtn);

  if (isExport) {
    const copyBtn = el("button", { class: "doc-dialog-btn primary" }, ["Copy"]);
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(textarea.value);
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          if (!disposed) copyBtn.textContent = "Copy";
        }, 1400);
      } catch {
        textarea.select();
      }
    });
    buttons.appendChild(copyBtn);
  } else {
    const importBtn = el("button", { class: "doc-dialog-btn primary" }, ["Import"]);
    importBtn.addEventListener("click", () => {
      const r = opts.onImport?.(textarea.value) ?? { ok: true as const };
      if (r.ok) {
        dispose();
      } else {
        errorLine.textContent = r.error;
      }
    });
    buttons.appendChild(importBtn);
  }

  card.append(title, hint, textarea, errorLine, buttons);
  overlay.appendChild(card);
  overlay.addEventListener("mousedown", (e) => {
    if (e.target === overlay) dispose();
  });
  document.body.appendChild(overlay);
  textarea.focus();

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      dispose();
    }
  };
  document.addEventListener("keydown", onKeydown);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    document.removeEventListener("keydown", onKeydown);
    overlay.remove();
    opts.onClose();
  }

  return dispose;
}
