"""
Live MS Paint stroke drawer for Kili Jarvis.
Launches mspaint.exe, maximizes it, focuses the blank canvas, and smoothly drags
real vector polylines onto the canvas using Win32 SendInput (DPI-aware).
Safety: stops immediately if the user hits Escape (VK_ESCAPE = 0x1B).
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import json
import subprocess
import sys
import time

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

user32 = ctypes.windll.user32
INPUT_MOUSE = 0
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
VK_ESCAPE = 0x1B
ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class _U(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", wintypes.DWORD), ("u", _U)]


def mouse_flag(flag: int) -> None:
    inp = INPUT(type=INPUT_MOUSE)
    inp.mi = MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=flag, time=0, dwExtraInfo=0)
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))


def esc_pressed() -> bool:
    return bool(user32.GetAsyncKeyState(VK_ESCAPE) & 0x8000)


def find_paint_hwnd() -> int:
    found = 0
    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _):
        nonlocal found
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.lower()
        if "paint" in title:
            found = hwnd
            return False
        return True

    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return found


def draw_strokes(strokes: list[dict]) -> dict:
    # Start MS Paint fresh
    subprocess.Popen(["mspaint.exe"], close_fds=True)
    hwnd = 0
    for _ in range(30):
        time.sleep(0.25)
        hwnd = find_paint_hwnd()
        if hwnd:
            break
    if not hwnd:
        return {"ok": False, "error": "Could not detect MS Paint window."}

    # Bring to front & maximize
    user32.ShowWindow(hwnd, 3)  # SW_MAXIMIZE
    user32.SetForegroundWindow(hwnd)
    time.sleep(0.6)

    sw = int(user32.GetSystemMetrics(0))
    sh = int(user32.GetSystemMetrics(1))
    # Safe white canvas interior in maximized Windows 11 Paint (below ribbon, above status bar)
    cx0 = int(sw * 0.14)
    cy0 = int(sh * 0.24)
    cw = int(sw * 0.72)
    ch = int(sh * 0.62)

    drawn = 0
    aborted = False
    for stroke in strokes[:60]:
        if esc_pressed():
            aborted = True
            break
        pts = stroke.get("points") or []
        if len(pts) < 2:
            continue
        first_x = cx0 + int(max(0.0, min(1.0, float(pts[0][0]) / 1000.0)) * cw)
        first_y = cy0 + int(max(0.0, min(1.0, float(pts[0][1]) / 1000.0)) * ch)
        user32.SetCursorPos(first_x, first_y)
        time.sleep(0.02)
        mouse_flag(MOUSEEVENTF_LEFTDOWN)
        time.sleep(0.02)
        for p in pts[1:]:
            if esc_pressed():
                aborted = True
                break
            tx = cx0 + int(max(0.0, min(1.0, float(p[0]) / 1000.0)) * cw)
            ty = cy0 + int(max(0.0, min(1.0, float(p[1]) / 1000.0)) * ch)
            user32.SetCursorPos(tx, ty)
            time.sleep(0.008)
        mouse_flag(MOUSEEVENTF_LEFTUP)
        time.sleep(0.03)
        drawn += 1
        if aborted:
            break

    mouse_flag(MOUSEEVENTF_LEFTUP)
    return {"ok": True, "strokesDrawn": drawn, "aborted": aborted}


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Missing strokes JSON path"}))
        return
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    res = draw_strokes(payload.get("strokes", []))
    print(json.dumps(res))


if __name__ == "__main__":
    main()
