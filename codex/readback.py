"""Inspect one explicitly chosen local answer. No database access or network requests."""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import sys
from pathlib import Path


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def checked_path(p, max_bytes):
    if (
        str(p).startswith(("//", "\\\\"))
        or p.is_symlink()
        or not p.is_file()
        or not 0 < p.stat().st_size <= max_bytes
    ):
        raise ValueError("not a local answer file")
    return p


def read_answer(p):
    p = checked_path(p, 32 * 1024 * 1024)
    if p.suffix.lower() == ".json":
        data = json.loads(p.read_text(encoding="utf-8-sig"))
        reply = data["exact_reply"]
        if (
            not isinstance(reply, str)
            or not reply.strip()
            or not hmac.compare_digest(digest(reply), data["sha256"])
        ):
            raise ValueError("bad receipt")
        return reply, "SHA-256 matches the supplied text; this is not a signature."
    if p.suffix.lower() == ".docx":
        from word_receipt import check_document

        return check_document(p), "Local Windows document binding and final answer match."
    raise ValueError("unsupported type")


def preview(text, summary, copy=None):
    """User-invoked, read-only, native side-by-side view. No web content or links are loaded."""
    import tkinter as tk
    from tkinter import ttk

    window = tk.Tk()
    window.title("RGBY-x · Local readback")
    window.geometry("980x640")
    window.configure(background="#1a1a1a")
    tk.Label(
        window,
        text=summary,
        anchor="w",
        padx=16,
        pady=14,
        wraplength=930,
        background="#1a1a1a",
        foreground="#74aa9c",
    ).pack(fill="x")
    panels = tk.PanedWindow(window, orient="horizontal", background="#404040", borderwidth=0)
    panels.pack(fill="both", expand=True, padx=12, pady=(0, 12))

    def pane(title, value):
        f = tk.Frame(panels, bg="#242424")
        tk.Label(
            f, text=title, background="#242424", foreground="#eee", anchor="w", padx=12, pady=10
        ).pack(fill="x")
        box = tk.Text(
            f,
            wrap="word",
            borderwidth=0,
            highlightthickness=0,
            spacing3=5,
            width=44,
            padx=12,
            pady=8,
            font=("Open Sans", 12),
            background="#242424",
            foreground="#e1e1e1",
            selectbackground="#36675c",
        )
        scrollbar = ttk.Scrollbar(f, command=box.yview)
        box.configure(yscrollcommand=scrollbar.set)
        scrollbar.pack(side="right", fill="y")
        box.pack(fill="both", expand=True)
        box.insert("1.0", value)
        box.configure(state="disabled")
        panels.add(f, stretch="always")

    pane("Original · 原文", text)
    if copy is not None:
        pane("Compared copy · 待对照文本", copy)
    window.bind("<Escape>", lambda _: window.destroy())
    window.mainloop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "receipt", type=Path, help="Research MCP receipt JSON or compatible local Word record"
    )
    parser.add_argument("--compare", type=Path, help="compare with a UTF-8 text file, byte for byte")
    parser.add_argument("--show", action="store_true", help="also print the answer to this terminal")
    parser.add_argument(
        "--view", action="store_true", help="open a local read-only text comparison (requires Tk)"
    )
    args = parser.parse_args()
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        text, summary = read_answer(args.receipt)
        copy = checked_path(args.compare, 32 * 1024 * 1024).read_bytes() if args.compare else None
        same = copy is None or copy == text.encode("utf-8")
        if copy is not None:
            summary += (
                " Exact copy confirmed." if same else " The supplied copy differs from the source."
            )
        print(summary)
        if args.view:
            preview(text, summary, copy.decode("utf-8") if copy is not None else None)
        if args.show:
            # Never interpret embedded terminal control characters or HTML.
            print("".join(c if c.isprintable() or c in "\n\t" else " " for c in text))
    except ImportError:
        print("Word records require Windows and pywin32. --view requires Tk.")
        return 2
    except Exception:
        print("Unable to verify the selected record. No content displayed.")
        return 2
    return 0 if same else 1


if __name__ == "__main__":
    raise SystemExit(main())
