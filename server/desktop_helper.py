"""
Skydive Windows Desktop Helper Daemon.
Communicates over stdin/stdout JSON lines with Node (server/desktopDriver.mjs).
Zero third-party installs beyond Pillow (already installed) + Win32 ctypes.
"""

from __future__ import annotations

import base64
import ctypes
from ctypes import wintypes
import hashlib
import io
import json
import os
import sys
import tempfile
import time

from PIL import Image

# Make process DPI-aware so logical and physical coordinates match 1:1
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)
except Exception:
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
_LAST_HASH = ""
_LAST_THUMB: bytes = b""
_OCR_TEMP_IDX = 0
_OCR_TEMP_DIR = tempfile.gettempdir()


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", wintypes.LONG),
        ("biHeight", wintypes.LONG),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", wintypes.LONG),
        ("biYPelsPerMeter", wintypes.LONG),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


def fast_bitblt_grab() -> Image.Image:
    """Native Win32 BitBlt capture (~45ms vs ~507ms PIL.ImageGrab — 10x faster!)."""
    w = int(user32.GetSystemMetrics(0))
    h = int(user32.GetSystemMetrics(1))
    hdc = user32.GetDC(0)
    memdc = gdi32.CreateCompatibleDC(hdc)
    bmp = gdi32.CreateCompatibleBitmap(hdc, w, h)
    old = gdi32.SelectObject(memdc, bmp)
    gdi32.BitBlt(memdc, 0, 0, w, h, hdc, 0, 0, 0x00CC0020)
    bi = BITMAPINFOHEADER(
        biSize=ctypes.sizeof(BITMAPINFOHEADER),
        biWidth=w,
        biHeight=-h,
        biPlanes=1,
        biBitCount=32,
    )
    buf = ctypes.create_string_buffer(w * h * 4)
    gdi32.GetDIBits(memdc, bmp, 0, h, buf, ctypes.byref(bi), 0)
    gdi32.SelectObject(memdc, old)
    gdi32.DeleteObject(bmp)
    gdi32.DeleteDC(memdc)
    user32.ReleaseDC(0, hdc)
    return Image.frombuffer("RGB", (w, h), buf, "raw", "BGRX", 0, 1)


def get_foreground_title() -> str:
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return ""
    length = user32.GetWindowTextLengthW(hwnd)
    if length <= 0:
        return ""
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value[:120]

# Win32 SendInput structures
INPUT_KEYBOARD = 1
INPUT_MOUSE = 0

KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004

MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800
MOUSEEVENTF_ABSOLUTE = 0x8000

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


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUT_UNION)]


VK_MAP = {
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "shift": 0x10,
    "win": 0x5B,
    "meta": 0x5B,
    "cmd": 0x5B,
    "enter": 0x0D,
    "return": 0x0D,
    "tab": 0x09,
    "esc": 0x1B,
    "escape": 0x1B,
    "space": 0x20,
    "backspace": 0x08,
    "delete": 0x2E,
    "del": 0x2E,
    "home": 0x24,
    "end": 0x23,
    "pageup": 0x21,
    "pgup": 0x21,
    "pagedown": 0x22,
    "pgdn": 0x22,
    "up": 0x26,
    "down": 0x28,
    "left": 0x25,
    "right": 0x27,
    "capslock": 0x14,
    "f1": 0x70, "f2": 0x71, "f3": 0x72, "f4": 0x73,
    "f5": 0x74, "f6": 0x75, "f7": 0x76, "f8": 0x77,
    "f9": 0x78, "f10": 0x79, "f11": 0x7A, "f12": 0x7B,
}


def get_screen_size() -> tuple[int, int]:
    return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))


def get_cursor_pos() -> tuple[int, int]:
    pt = wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(pt))
    return int(pt.x), int(pt.y)


def norm_to_px(nx: float, ny: float) -> tuple[int, int]:
    sw, sh = get_screen_size()
    x = max(0, min(sw - 1, int(round((float(nx) / 1000.0) * sw))))
    y = max(0, min(sh - 1, int(round((float(ny) / 1000.0) * sh))))
    return x, y


def smooth_move(tx: int, ty: int, speed: str = "normal") -> None:
    sx, sy = get_cursor_pos()
    dist = ((tx - sx) ** 2 + (ty - sy) ** 2) ** 0.5
    if speed == "fast" or dist < 12:
        user32.SetCursorPos(tx, ty)
        return
    if speed == "slow":
        duration = min(0.55, max(0.18, dist / 1400.0))
        steps = max(12, int(duration * 60))
    else:
        duration = min(0.32, max(0.09, dist / 2800.0))
        steps = max(8, int(duration * 60))
    dt = duration / steps
    for i in range(1, steps + 1):
        t = i / steps
        # Cubic ease-out for natural Skydive cursor glide
        eased = 1.0 - (1.0 - t) ** 3
        cx = int(round(sx + (tx - sx) * eased))
        cy = int(round(sy + (ty - sy) * eased))
        user32.SetCursorPos(cx, cy)
        time.sleep(dt)
    user32.SetCursorPos(tx, ty)


def send_mouse_flag(flags: int, data: int = 0) -> None:
    inp = INPUT(type=INPUT_MOUSE)
    inp.mi = MOUSEINPUT(dx=0, dy=0, mouseData=data, dwFlags=flags, time=0, dwExtraInfo=0)
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))


def send_vk(vk: int, key_up: bool = False) -> None:
    inp = INPUT(type=INPUT_KEYBOARD)
    inp.ki = KEYBDINPUT(
        wVk=vk,
        wScan=0,
        dwFlags=KEYEVENTF_KEYUP if key_up else 0,
        time=0,
        dwExtraInfo=0,
    )
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))


def send_unicode_char(ch: str) -> None:
    code = ord(ch)
    if ch == "\n":
        send_vk(0x0D, False)
        send_vk(0x0D, True)
        return
    if ch == "\t":
        send_vk(0x09, False)
        send_vk(0x09, True)
        return
    if code > 0xFFFF:
        # UTF-16 surrogate pair
        encoded = ch.encode("utf-16-le")
        for i in range(0, len(encoded), 2):
            unit = int.from_bytes(encoded[i : i + 2], "little")
            inp = INPUT(type=INPUT_KEYBOARD)
            inp.ki = KEYBDINPUT(wVk=0, wScan=unit, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
            user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))
            inp2 = INPUT(type=INPUT_KEYBOARD)
            inp2.ki = KEYBDINPUT(
                wVk=0, wScan=unit, dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time=0, dwExtraInfo=0
            )
            user32.SendInput(1, ctypes.byref(inp2), ctypes.sizeof(INPUT))
        return
    down = INPUT(type=INPUT_KEYBOARD)
    down.ki = KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
    up = INPUT(type=INPUT_KEYBOARD)
    up.ki = KEYBDINPUT(
        wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time=0, dwExtraInfo=0
    )
    user32.SendInput(1, ctypes.byref(down), ctypes.sizeof(INPUT))
    user32.SendInput(1, ctypes.byref(up), ctypes.sizeof(INPUT))


def resolve_vk(key: str) -> int | None:
    k = key.strip().lower()
    if k in VK_MAP:
        return VK_MAP[k]
    if len(k) == 1:
        res = user32.VkKeyScanW(ord(k))
        if res != -1:
            return res & 0xFF
        return ord(k.upper())
    return None


def handle_capture(cmd: dict) -> dict:
    global _LAST_HASH
    max_w = int(cmd.get("maxWidth", 960))
    quality = int(cmd.get("quality", 64))
    skip_if_unchanged = bool(cmd.get("skipIfUnchanged", False))
    save_for_ocr = bool(cmd.get("saveForOcr", False))

    img = fast_bitblt_grab()
    orig_w, orig_h = img.size

    # Tiny 32x18 RGB thumbnail for BOTH fast hash AND resolution-independent local pixel-diff %!
    tiny_rgb = img.resize((32, 18)).tobytes()
    curr_hash = hashlib.md5(tiny_rgb).hexdigest()
    g = img.resize((9, 8)).convert("L")
    px = list(g.getdata())
    bits = 0
    for row in range(8):
        base = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
    dhash = f"{bits:016x}"
    cx, cy = get_cursor_pos()
    fg_title = get_foreground_title()

    if skip_if_unchanged and curr_hash == _LAST_HASH and not save_for_ocr:
        return {
            "ok": True,
            "unchanged": True,
            "thumbHash": curr_hash,
            "dHash": dhash,
            "thumbRgbB64": base64.b64encode(tiny_rgb).decode("ascii"),
            "screenWidth": orig_w,
            "screenHeight": orig_h,
            "windowTitle": fg_title,
            "cursor": {
                "x": cx,
                "y": cy,
                "nx": round((cx / max(1, orig_w)) * 1000),
                "ny": round((cy / max(1, orig_h)) * 1000),
            },
        }
    _LAST_HASH = curr_hash

    ocr_path = ""
    if save_for_ocr:
        global _OCR_TEMP_IDX
        _OCR_TEMP_IDX = (_OCR_TEMP_IDX + 1) % 8
        ocr_path = os.path.join(_OCR_TEMP_DIR, f"skydive_live_ocr_{_OCR_TEMP_IDX}.bmp")
        img.save(ocr_path, format="BMP")

    if orig_w > max_w:
        scale = max_w / orig_w
        img_out = img.resize((max_w, max(1, int(round(orig_h * scale)))))
    else:
        img_out = img
    buf = io.BytesIO()
    img_out.save(buf, format="JPEG", quality=quality, optimize=False)
    return {
        "ok": True,
        "unchanged": False,
        "thumbHash": curr_hash,
        "dHash": dhash,
        "thumbRgbB64": base64.b64encode(tiny_rgb).decode("ascii"),
        "imageBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
        "mimeType": "image/jpeg",
        "width": img_out.size[0],
        "height": img_out.size[1],
        "screenWidth": orig_w,
        "screenHeight": orig_h,
        "windowTitle": fg_title,
        "ocrPath": ocr_path,
        "cursor": {
            "x": cx,
            "y": cy,
            "nx": round((cx / max(1, orig_w)) * 1000),
            "ny": round((cy / max(1, orig_h)) * 1000),
        },
    }


def handle_action(cmd: dict) -> dict:
    action = str(cmd.get("action", "")).lower().strip()
    speed = str(cmd.get("mouseSpeed", "normal")).lower()

    if action == "info":
        sw, sh = get_screen_size()
        cx, cy = get_cursor_pos()
        return {"ok": True, "screenWidth": sw, "screenHeight": sh, "cursor": {"x": cx, "y": cy}}

    if action == "move":
        px, py = norm_to_px(cmd.get("x", 500), cmd.get("y", 500))
        smooth_move(px, py, speed)
        return {"ok": True, "action": "move", "px": [px, py]}

    if action in ("click", "left_click", "double_click", "right_click", "middle_click"):
        if "x" in cmd and "y" in cmd:
            px, py = norm_to_px(cmd["x"], cmd["y"])
            smooth_move(px, py, speed)
            time.sleep(0.03)
        else:
            px, py = get_cursor_pos()

        if action == "right_click":
            send_mouse_flag(MOUSEEVENTF_RIGHTDOWN)
            time.sleep(0.025)
            send_mouse_flag(MOUSEEVENTF_RIGHTUP)
        elif action == "middle_click":
            send_mouse_flag(MOUSEEVENTF_MIDDLEDOWN)
            time.sleep(0.025)
            send_mouse_flag(MOUSEEVENTF_MIDDLEUP)
        elif action == "double_click":
            for _ in range(2):
                send_mouse_flag(MOUSEEVENTF_LEFTDOWN)
                time.sleep(0.02)
                send_mouse_flag(MOUSEEVENTF_LEFTUP)
                time.sleep(0.055)
        else:
            send_mouse_flag(MOUSEEVENTF_LEFTDOWN)
            time.sleep(0.025)
            send_mouse_flag(MOUSEEVENTF_LEFTUP)
        return {"ok": True, "action": action, "px": [px, py]}

    if action == "drag":
        sx, sy = norm_to_px(cmd.get("x", 500), cmd.get("y", 500))
        ex, ey = norm_to_px(cmd.get("toX", cmd.get("x", 500)), cmd.get("toY", cmd.get("y", 500)))
        smooth_move(sx, sy, speed)
        send_mouse_flag(MOUSEEVENTF_LEFTDOWN)
        time.sleep(0.05)
        smooth_move(ex, ey, "slow" if speed == "slow" else "normal")
        time.sleep(0.05)
        send_mouse_flag(MOUSEEVENTF_LEFTUP)
        return {"ok": True, "action": "drag", "from": [sx, sy], "to": [ex, ey]}

    if action == "scroll":
        if "x" in cmd and "y" in cmd:
            px, py = norm_to_px(cmd["x"], cmd["y"])
            smooth_move(px, py, speed)
        amount = int(cmd.get("amount", -480))
        # Clamp safely per scroll event
        amount = max(-2400, min(2400, amount))
        send_mouse_flag(MOUSEEVENTF_WHEEL, amount)
        return {"ok": True, "action": "scroll", "amount": amount}

    if action == "type":
        text = str(cmd.get("text", ""))[:1200]
        delay = 0.004 if speed == "fast" else 0.012 if speed == "slow" else 0.007
        for ch in text:
            send_unicode_char(ch)
            if delay > 0:
                time.sleep(delay)
        if cmd.get("pressEnter"):
            time.sleep(0.04)
            send_vk(0x0D, False)
            send_vk(0x0D, True)
        return {"ok": True, "action": "type", "length": len(text)}

    if action == "hotkey":
        raw_keys = cmd.get("keys", [])
        if isinstance(raw_keys, str):
            keys = [k.strip() for k in raw_keys.split("+") if k.strip()]
        else:
            keys = [str(k).strip() for k in raw_keys if str(k).strip()]
        vks = [v for v in (resolve_vk(k) for k in keys) if v is not None]
        if not vks:
            return {"ok": False, "error": f"No valid keys in {keys}"}
        for vk in vks:
            send_vk(vk, False)
            time.sleep(0.018)
        time.sleep(0.03)
        for vk in reversed(vks):
            send_vk(vk, True)
            time.sleep(0.012)
        return {"ok": True, "action": "hotkey", "keys": keys}

    if action == "wait":
        ms = max(50, min(2500, int(cmd.get("ms", 350))))
        time.sleep(ms / 1000.0)
        return {"ok": True, "action": "wait", "ms": ms}

    if action == "release_all":
        send_mouse_flag(MOUSEEVENTF_LEFTUP)
        send_mouse_flag(MOUSEEVENTF_RIGHTUP)
        for vk in (0x11, 0x12, 0x10, 0x5B):
            send_vk(vk, True)
        return {"ok": True, "action": "release_all"}

    return {"ok": False, "error": f"Unknown action: {action}"}


def handle_crop(cmd: dict) -> dict:
    raw_b64 = str(cmd.get("imageBase64", ""))
    data = base64.b64decode(raw_b64)
    from PIL import Image
    img = Image.open(io.BytesIO(data)).convert("RGB")
    w, h = img.size
    nx = max(0.0, min(1000.0, float(cmd.get("x", 0))))
    ny = max(0.0, min(1000.0, float(cmd.get("y", 0))))
    nw = max(40.0, min(1000.0, float(cmd.get("w", 240))))
    nh = max(40.0, min(1000.0, float(cmd.get("h", 240))))
    x1 = max(0, min(w - 10, int(round((nx / 1000.0) * w))))
    y1 = max(0, min(h - 10, int(round((ny / 1000.0) * h))))
    x2 = max(x1 + 10, min(w, int(round(((nx + nw) / 1000.0) * w))))
    y2 = max(y1 + 10, min(h, int(round(((ny + nh) / 1000.0) * h))))
    cropped = img.crop((x1, y1, x2, y2))
    buf = io.BytesIO()
    cropped.save(buf, format="JPEG", quality=80)
    return {
        "ok": True,
        "imageBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
        "width": cropped.size[0],
        "height": cropped.size[1],
    }


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", wintypes.LONG),
        ("top", wintypes.LONG),
        ("right", wintypes.LONG),
        ("bottom", wintypes.LONG),
    ]


def handle_ui_tree(cmd: dict) -> dict:
    """
    Fast Win32 semantic control tree (~15ms, zero extra packages):
    Enumerates visible child controls of the foreground window with exact normalized (0-1000) coords.
    """
    t0 = time.perf_counter()
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return {"ok": True, "title": "", "controls": [], "ms": 0}
    sw = max(1, int(user32.GetSystemMetrics(0)))
    sh = max(1, int(user32.GetSystemMetrics(1)))
    title = get_foreground_title()
    controls: list[dict] = []
    limit = max(10, min(60, int(cmd.get("limit", 36))))

    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def _cb(child_hwnd, _lparam):
        if len(controls) >= limit:
            return False
        if not user32.IsWindowVisible(child_hwnd):
            return True
        length = user32.GetWindowTextLengthW(child_hwnd)
        if length <= 0:
            return True
        tbuf = ctypes.create_unicode_buffer(min(length + 1, 96))
        user32.GetWindowTextW(child_hwnd, tbuf, len(tbuf))
        text = tbuf.value.strip()
        if not text:
            return True
        cbuf = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(child_hwnd, cbuf, 64)
        rect = RECT()
        if not user32.GetWindowRect(child_hwnd, ctypes.byref(rect)):
            return True
        w = rect.right - rect.left
        h = rect.bottom - rect.top
        if w < 12 or h < 12 or rect.right < 0 or rect.bottom < 0 or rect.left > sw or rect.top > sh:
            return True
        cx = max(0, min(1000, int(round(((rect.left + w / 2.0) / sw) * 1000.0))))
        cy = max(0, min(1000, int(round(((rect.top + h / 2.0) / sh) * 1000.0))))
        controls.append({
            "name": text[:72],
            "cls": cbuf.value[:32],
            "x": cx,
            "y": cy,
            "w": max(1, int(round((w / sw) * 1000.0))),
            "h": max(1, int(round((h / sh) * 1000.0))),
        })
        return True

    try:
        user32.EnumChildWindows(hwnd, WNDENUMPROC(_cb), 0)
    except Exception:
        pass
    ms = int(round((time.perf_counter() - t0) * 1000))
    return {"ok": True, "title": title, "controls": controls, "ms": ms}


def handle_list_windows(cmd: dict) -> dict:
    """Returns all visible titled top-level windows in ~1ms so the agent can navigate across apps."""
    limit = max(5, min(30, int(cmd.get("limit", 16))))
    fg = user32.GetForegroundWindow()
    windows: list[dict] = []
    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd, _lparam):
        if len(windows) >= limit:
            return False
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(min(length + 1, 100))
        user32.GetWindowTextW(hwnd, buf, len(buf))
        title = buf.value.strip()
        if not title or title in ("Program Manager", "Windows Input Experience", "Settings", "NVIDIA GeForce Overlay"):
            return True
        rect = RECT()
        if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            if (rect.right - rect.left) < 120 or (rect.bottom - rect.top) < 80:
                return True
        windows.append({"hwnd": int(hwnd), "title": title[:80], "active": hwnd == fg})
        return True

    try:
        user32.EnumWindows(WNDENUMPROC(_cb), 0)
    except Exception:
        pass
    return {"ok": True, "windows": windows}


def handle_focus_window(cmd: dict) -> dict:
    """Restores and focuses any open top-level window matching query substring."""
    query = str(cmd.get("query", "")).strip().lower()
    if not query:
        return {"ok": False, "error": "Missing window query"}
    target_hwnd = None
    target_title = ""
    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd, _lparam):
        nonlocal target_hwnd, target_title
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(min(length + 1, 140))
        user32.GetWindowTextW(hwnd, buf, len(buf))
        title = buf.value.strip()
        low = title.lower()
        # Never focus kili's own window autonomously!
        if "localhost:4173" in low or "127.0.0.1:4173" in low or "localhost:5173" in low:
            return True
        if query in low:
            target_hwnd = hwnd
            target_title = title
            return False
        return True

    try:
        user32.EnumWindows(WNDENUMPROC(_cb), 0)
    except Exception:
        pass
    if not target_hwnd:
        return {"ok": False, "error": f"No open window matching '{query}'"}
    try:
        # SW_RESTORE = 9; tap Alt briefly so Windows allows SetForegroundWindow reliably
        if user32.IsIconic(target_hwnd):
            user32.ShowWindow(target_hwnd, 9)
        else:
            user32.ShowWindow(target_hwnd, 5)
        send_vk(0x12, False)
        send_vk(0x12, True)
        user32.SetForegroundWindow(target_hwnd)
        time.sleep(0.12)
        return {"ok": True, "title": target_title[:80]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def handle_window_action(cmd: dict) -> dict:
    """Performs minimize / maximize / restore / close on any matching non-kili window."""
    query = str(cmd.get("query", "")).strip().lower()
    op = str(cmd.get("op", "")).strip().lower()
    if op not in ("minimize", "maximize", "restore", "close"):
        return {"ok": False, "error": f"Unsupported window op: {op}"}
    if not query:
        hwnd = user32.GetForegroundWindow()
        length = user32.GetWindowTextLengthW(hwnd) if hwnd else 0
        buf = ctypes.create_unicode_buffer(max(1, min(length + 1, 140)))
        if hwnd and length > 0:
            user32.GetWindowTextW(hwnd, buf, len(buf))
        title = buf.value.strip()
        low = title.lower()
        if not hwnd or "localhost:4173" in low or "127.0.0.1:4173" in low or "localhost:5173" in low:
            return {"ok": False, "error": "Refused to modify kili window or no active window"}
        target_hwnd, target_title = hwnd, title
    else:
        target_hwnd = None
        target_title = ""
        best_score = 0
        q_tokens = [tok for tok in query.replace("-", " ").replace("|", " ").split() if len(tok) >= 3]
        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

        def _cb(hwnd, _lparam):
            nonlocal target_hwnd, target_title, best_score
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(min(length + 1, 140))
            user32.GetWindowTextW(hwnd, buf, len(buf))
            title = buf.value.strip()
            low = title.lower()
            if "localhost:4173" in low or "127.0.0.1:4173" in low or "localhost:5173" in low:
                return True
            score = 0
            if query in low:
                score = 100
            else:
                for tok in q_tokens:
                    if tok in low:
                        score += 25 if tok not in ("google", "microsoft", "app", "window") else 10
            if score > best_score:
                best_score = score
                target_hwnd = hwnd
                target_title = title
            return True

        try:
            user32.EnumWindows(WNDENUMPROC(_cb), 0)
        except Exception:
            pass
        if best_score < 20:
            target_hwnd = None
    if not target_hwnd:
        return {"ok": False, "error": f"No open window matching '{query}'"}
    try:
        if op == "minimize":
            user32.ShowWindow(target_hwnd, 6)  # SW_MINIMIZE
        elif op == "maximize":
            user32.ShowWindow(target_hwnd, 3)  # SW_MAXIMIZE
        elif op == "restore":
            user32.ShowWindow(target_hwnd, 9)  # SW_RESTORE
        elif op == "close":
            user32.PostMessageW(target_hwnd, 0x0010, 0, 0)  # WM_CLOSE (graceful)
        return {"ok": True, "op": op, "title": target_title[:80]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def main() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            cmd = json.loads(line)
            req_id = cmd.get("id")
            if cmd.get("cmd") == "capture":
                res = handle_capture(cmd)
            elif cmd.get("cmd") == "crop":
                res = handle_crop(cmd)
            elif cmd.get("cmd") == "ui_tree":
                res = handle_ui_tree(cmd)
            elif cmd.get("cmd") == "list_windows":
                res = handle_list_windows(cmd)
            elif cmd.get("cmd") == "focus_window":
                res = handle_focus_window(cmd)
            elif cmd.get("cmd") == "window_action":
                res = handle_window_action(cmd)
            elif cmd.get("cmd") == "ping":
                sw, sh = get_screen_size()
                res = {"ok": True, "screenWidth": sw, "screenHeight": sh}
            elif cmd.get("cmd") == "quit":
                sys.stdout.write(json.dumps({"id": req_id, "ok": True}) + "\n")
                sys.stdout.flush()
                return
            else:
                res = handle_action(cmd)
        except Exception as exc:
            res = {"ok": False, "error": str(exc)}
        res["id"] = req_id
        sys.stdout.write(json.dumps(res) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
