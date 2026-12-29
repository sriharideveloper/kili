"""
Skydive Transparent Always-On-Top Click-Through Windows Overlay.
Draws OpenAI Skydive-style live highlights, circles, arrows, labels, ripples,
freehand paths, and a custom glowing AI cursor directly over ANY Windows desktop app.
All mouse/keyboard clicks pass straight through to the app underneath!
"""

from __future__ import annotations

import ctypes
import json
import queue
import sys
import threading
import time
import tkinter as tk

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

TRANSPARENT_KEY = "#010203"

# Win32 window style constants for click-through topmost non-activating overlay
GWL_EXSTYLE = -20
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_NOACTIVATE = 0x08000000


WDA_EXCLUDEFROMCAPTURE = 0x00000011


def make_click_through(hwnd: int) -> None:
    user32 = ctypes.windll.user32
    style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
    new_style = style | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
    user32.SetWindowLongW(hwnd, GWL_EXSTYLE, new_style)
    # OpenAI Skydive secret sauce: make overlay physically invisible to screenshots (zero flicker & zero mirror loop!)
    try:
        user32.SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)
    except Exception:
        pass


class SkydiveOverlay:
    def __init__(self) -> None:
        self.root = tk.Tk()
        self.root.title("Skydive Overlay")
        self.sw = self.root.winfo_screenwidth()
        self.sh = self.root.winfo_screenheight()

        self.root.overrideredirect(True)
        self.root.geometry(f"{self.sw}x{self.sh}+0+0")
        self.root.attributes("-topmost", True)
        self.root.attributes("-transparentcolor", TRANSPARENT_KEY)
        self.root.configure(bg=TRANSPARENT_KEY)

        self.canvas = tk.Canvas(
            self.root,
            width=self.sw,
            height=self.sh,
            bg=TRANSPARENT_KEY,
            highlightthickness=0,
            bd=0,
        )
        self.canvas.pack(fill="both", expand=True)

        self.root.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(self.root.winfo_id()) or self.root.winfo_id()
        make_click_through(hwnd)

        self.cmd_queue: queue.Queue[dict] = queue.Queue()
        self.active = False
        self.status_text = ""
        self.overlays: list[dict] = []
        self.cursor_state: dict | None = None
        self.expire_at: float = 0.0
        self.pulse_phase = 0.0

        self.reader = threading.Thread(target=self._read_stdin, daemon=True)
        self.reader.start()

        self.root.after(20, self._tick)

    def _read_stdin(self) -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
                self.cmd_queue.put(msg)
            except Exception:
                pass
        self.cmd_queue.put({"cmd": "quit"})

    def _px(self, nx: float, ny: float) -> tuple[float, float]:
        return (float(nx) / 1000.0) * self.sw, (float(ny) / 1000.0) * self.sh

    def _draw_rounded_rect(self, x1: float, y1: float, x2: float, y2: float, r: float, **kwargs) -> None:
        r = max(2, min(r, abs(x2 - x1) / 2, abs(y2 - y1) / 2))
        points = [
            x1 + r, y1,
            x2 - r, y1,
            x2, y1,
            x2, y1 + r,
            x2, y2 - r,
            x2, y2,
            x2 - r, y2,
            x1 + r, y2,
            x1, y2,
            x1, y2 - r,
            x1, y1 + r,
            x1, y1,
        ]
        self.canvas.create_polygon(points, smooth=True, **kwargs)

    def _render(self) -> None:
        self.canvas.delete("all")
        now = time.time()

        # Subtle glowing edge border when Skydive session is live
        if self.active:
            accent = "#38bdf8" if int(self.pulse_phase * 2) % 2 == 0 else "#60a5fa"
            self.canvas.create_rectangle(
                2, 2, self.sw - 2, self.sh - 2,
                outline=accent, width=3,
            )
            if self.status_text:
                pill_w = min(460, max(190, len(self.status_text) * 8 + 48))
                px1 = (self.sw - pill_w) / 2
                px2 = px1 + pill_w
                self._draw_rounded_rect(px1, 10, px2, 42, 16, fill="#111318", outline=accent, width=2)
                self.canvas.create_oval(px1 + 14, 21, px1 + 24, 31, fill="#38bdf8", outline="")
                self.canvas.create_text(
                    px1 + 32, 26,
                    text=self.status_text[:54],
                    anchor="w",
                    fill="#f8fafc",
                    font=("Segoe UI", 10, "bold"),
                )

        if now > self.expire_at and not self.overlays:
            return

        if now > self.expire_at:
            self.overlays = []
            self.cursor_state = None
            return

        for ov in self.overlays:
            kind = str(ov.get("type", "box")).lower()
            color = str(ov.get("color", "#38bdf8"))
            label = str(ov.get("label", ""))

            if kind == "box":
                x1, y1 = self._px(ov.get("x", 400), ov.get("y", 400))
                w = (float(ov.get("w", 120)) / 1000.0) * self.sw
                h = (float(ov.get("h", 60)) / 1000.0) * self.sh
                x2, y2 = x1 + w, y1 + h
                self._draw_rounded_rect(x1, y1, x2, y2, 10, fill="", outline=color, width=3)
                # Corner ticks
                tick = 12
                for cx, cy, dx, dy in (
                    (x1, y1, tick, tick),
                    (x2, y1, -tick, tick),
                    (x1, y2, tick, -tick),
                    (x2, y2, -tick, -tick),
                ):
                    self.canvas.create_line(cx, cy, cx + dx, cy, fill="#e0f2fe", width=4)
                    self.canvas.create_line(cx, cy, cx, cy + dy, fill="#e0f2fe", width=4)
                if label:
                    lw = max(72, len(label) * 7.8 + 18)
                    ly = max(8, y1 - 28)
                    self._draw_rounded_rect(x1, ly, x1 + lw, ly + 23, 8, fill="#0f172a", outline=color, width=2)
                    self.canvas.create_text(
                        x1 + 9, ly + 11.5, text=label[:40], anchor="w",
                        fill="#f8fafc", font=("Segoe UI", 9, "bold"),
                    )

            elif kind == "circle":
                cx, cy = self._px(ov.get("x", 500), ov.get("y", 500))
                r = max(14, (float(ov.get("r", 36)) / 1000.0) * self.sw)
                self.canvas.create_oval(cx - r, cy - r, cx + r, cy + r, outline=color, width=3)
                self.canvas.create_oval(cx - r - 5, cy - r - 5, cx + r + 5, cy + r + 5, outline="#bae6fd", width=1, dash=(5, 4))
                if label:
                    lw = max(70, len(label) * 7.8 + 16)
                    lx = min(self.sw - lw - 10, max(10, cx - lw / 2))
                    ly = max(10, cy - r - 30)
                    self._draw_rounded_rect(lx, ly, lx + lw, ly + 22, 8, fill="#0f172a", outline=color, width=2)
                    self.canvas.create_text(lx + 8, ly + 11, text=label[:36], anchor="w", fill="#f8fafc", font=("Segoe UI", 9, "bold"))

            elif kind == "arrow":
                x1, y1 = self._px(ov.get("x", 300), ov.get("y", 300))
                x2, y2 = self._px(ov.get("toX", 500), ov.get("toY", 500))
                self.canvas.create_line(x1, y1, x2, y2, fill=color, width=4, arrow=tk.LAST, arrowshape=(14, 18, 6))
                if label:
                    lw = max(68, len(label) * 7.8 + 16)
                    self._draw_rounded_rect(x1 - 8, y1 - 26, x1 - 8 + lw, y1 - 4, 8, fill="#0f172a", outline=color, width=2)
                    self.canvas.create_text(x1, y1 - 15, text=label[:36], anchor="w", fill="#f8fafc", font=("Segoe UI", 9, "bold"))

            elif kind == "label":
                x, y = self._px(ov.get("x", 500), ov.get("y", 500))
                if label:
                    lw = max(84, len(label) * 8 + 20)
                    self._draw_rounded_rect(x, y, x + lw, y + 28, 10, fill="#0f172a", outline=color, width=2)
                    self.canvas.create_text(x + 10, y + 14, text=label[:48], anchor="w", fill="#f8fafc", font=("Segoe UI", 10, "bold"))

            elif kind == "ripple":
                cx, cy = self._px(ov.get("x", 500), ov.get("y", 500))
                self.canvas.create_oval(cx - 22, cy - 22, cx + 22, cy + 22, outline=color, width=3)
                self.canvas.create_oval(cx - 8, cy - 8, cx + 8, cy + 8, fill=color, outline="#ffffff", width=2)

            elif kind == "path":
                pts = ov.get("points", [])
                if isinstance(pts, list) and len(pts) >= 2:
                    flat = []
                    for pt in pts:
                        px, py = self._px(pt.get("x", 0), pt.get("y", 0))
                        flat.extend([px, py])
                    self.canvas.create_line(*flat, fill=color, width=4, smooth=True, capstyle=tk.ROUND)

        # Draw Skydive custom AI cursor
        if self.cursor_state:
            cx, cy = self._px(self.cursor_state.get("x", 500), self.cursor_state.get("y", 500))
            clabel = str(self.cursor_state.get("label", "Skydive"))
            # Soft halo
            self.canvas.create_oval(cx - 10, cy - 10, cx + 10, cy + 10, outline="#38bdf8", width=2)
            # Crisp pointer polygon
            poly = [cx, cy, cx + 2, cy + 22, cx + 8, cy + 16, cx + 18, cy + 16]
            self.canvas.create_polygon(poly, fill="#0ea5e9", outline="#ffffff", width=2)
            if clabel:
                lw = max(62, len(clabel) * 7.6 + 18)
                self._draw_rounded_rect(cx + 16, cy + 20, cx + 16 + lw, cy + 42, 10, fill="#0f172a", outline="#38bdf8", width=2)
                self.canvas.create_text(cx + 25, cy + 31, text=clabel[:28], anchor="w", fill="#f8fafc", font=("Segoe UI", 9, "bold"))

    def _tick(self) -> None:
        self.pulse_phase += 0.08
        dirty = False
        while True:
            try:
                msg = self.cmd_queue.get_nowait()
            except queue.Empty:
                break
            cmd = msg.get("cmd")
            if cmd == "quit":
                self.root.destroy()
                return
            if cmd == "clear":
                self.overlays = []
                self.cursor_state = None
                self.active = bool(msg.get("active", False))
                self.status_text = str(msg.get("statusText", ""))
                dirty = True
            elif cmd == "status":
                self.active = bool(msg.get("active", False))
                self.status_text = str(msg.get("statusText", ""))
                dirty = True
            elif cmd == "render":
                self.active = bool(msg.get("active", self.active))
                if "statusText" in msg:
                    self.status_text = str(msg.get("statusText") or "")
                self.overlays = list(msg.get("overlays") or [])
                self.cursor_state = msg.get("cursor")
                ttl = float(msg.get("ttlSeconds", 6.0))
                self.expire_at = time.time() + max(0.5, min(30.0, ttl))
                dirty = True

        if dirty or self.active or self.overlays:
            self._render()
        self.root.after(45 if (self.active or self.overlays) else 120, self._tick)

    def run(self) -> None:
        self.root.mainloop()


if __name__ == "__main__":
    SkydiveOverlay().run()
