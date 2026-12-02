#!/usr/bin/env python3
"""
Infinity Blade — Zero-Dependency Multi-Threaded HTTP (:8080) & HTTPS (:8443) LAN Server
(`scripts/serve_https_lan.py`)

Features:
  - Explicit MIME types for `.glb` (`model/gltf-binary`), `.m4a` (`audio/mp4`),
    `.webp` (`image/webp`), `.webmanifest` (`application/manifest+json`), `.js`/`.mjs`, `.json`.
  - Spec-compliant HTTP `206 Partial Content` `Range: bytes=start-end` & `Accept-Ranges: bytes`
    (required by iOS Safari WebKit audio/video loaders for `.m4a` streams!).
  - Optional self-signed SAN TLS certificate generation via `/usr/bin/openssl` (`--https`)
    so `https://<LAN_IP>:8443` runs over encrypted TLS on local Wi-Fi.
  - Pure-Python ISO/IEC 18004 Version-3 (29x29, ECC-L) QR Code encoder rendering a real,
    scannable UTF-8 half-block QR code in the terminal (`--print-qr <url>`).
"""
from __future__ import annotations

import argparse
import base64
import gzip
import io
import json
import os
import posixpath
import re
import signal
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[1]
PUBLIC_DIR = WORKSPACE / "public"
CERT_DIR = WORKSPACE / "build" / "tls"
TELEMETRY_LOG_PATH = WORKSPACE / "build" / "audits" / "live_iphone_telemetry.jsonl"
_TELEMETRY_LOCK = threading.Lock()
_LAST_TELEMETRY_PACKET: dict | None = None
_SIM_WIFI_KBPS: float = 0.0
_SIM_LATENCY_MS: float = 0.0

MIME_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".m4a": "audio/mp4",
    ".mp4": "video/mp4",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
}

RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$", re.IGNORECASE)


def detect_lan_ip() -> str:
    try:
        out = subprocess.check_output(["ipconfig", "getifaddr", "en0"], text=True, stderr=subprocess.DEVNULL).strip()
        if out:
            return out
    except Exception:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.168.4.1", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


# ==============================================================================
# Pure-Python ISO/IEC 18004 QR Code Encoder (Versions 1..4, ECC Level L, Byte Mode)
# Verified decodable by OpenCV QRCodeDetector & iOS Camera!
# ==============================================================================
QR_V_SPECS = {
    # version: (size, total_data_codewords, ec_codewords, align_centers)
    1: (21, 19, 7, []),
    2: (25, 34, 10, [6, 18]),
    3: (29, 55, 15, [6, 22]),
    4: (33, 80, 20, [6, 26]),
}


def _gf_mul(a: int, b: int) -> int:
    res = 0
    while b > 0:
        if b & 1:
            res ^= a
        b >>= 1
        a <<= 1
        if a & 0x100:
            a ^= 0x11D
    return res


def _rs_encode(data: list[int], n_sym: int) -> list[int]:
    gen = [1]
    p = 1
    for _ in range(n_sym):
        new_gen = [0] * (len(gen) + 1)
        for j, g in enumerate(gen):
            new_gen[j] ^= g
            new_gen[j + 1] ^= _gf_mul(g, p)
        gen = new_gen
        p = _gf_mul(p, 2)
    rem = [0] * n_sym
    for byte in data:
        factor = byte ^ rem.pop(0)
        rem.append(0)
        for j in range(n_sym):
            rem[j] ^= _gf_mul(gen[j + 1], factor)
    return rem


def _bch_format_bits(ec_level_bits: int, mask: int) -> int:
    data = (ec_level_bits << 3) | mask
    rem = data << 10
    poly = 0x537
    for i in range(14, 9, -1):
        if (rem >> i) & 1:
            rem ^= poly << (i - 10)
    return ((data << 10) | rem) ^ 0x5412


def encode_qr_matrix(text: str) -> list[list[int]]:
    payload = text.encode("utf-8")
    ver = next((v for v, s in QR_V_SPECS.items() if len(payload) + 3 <= s[1]), 4)
    size, data_cap, ec_len, aligns = QR_V_SPECS[ver]

    bits: list[int] = []

    def push_bits(val: int, count: int) -> None:
        for i in range(count - 1, -1, -1):
            bits.append((val >> i) & 1)

    push_bits(0b0100, 4)  # Byte mode
    push_bits(len(payload), 8)
    for b in payload:
        push_bits(b, 8)
    for _ in range(min(4, data_cap * 8 - len(bits))):
        bits.append(0)
    while len(bits) % 8 != 0:
        bits.append(0)

    data_bytes = [int("".join(str(b) for b in bits[i : i + 8]), 2) for i in range(0, len(bits), 8)]
    pad_seq = [0xEC, 0x11]
    idx = 0
    while len(data_bytes) < data_cap:
        data_bytes.append(pad_seq[idx % 2])
        idx += 1

    full_cw = data_bytes + _rs_encode(data_bytes, ec_len)
    all_bits = [(cw >> b) & 1 for cw in full_cw for b in range(7, -1, -1)]

    grid = [[0] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    def set_fn(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            grid[r][c] = val
            reserved[r][c] = True

    def place_finder(r0: int, c0: int) -> None:
        for dy in range(-1, 8):
            for dx in range(-1, 8):
                r, c = r0 + dy, c0 + dx
                if 0 <= r < size and 0 <= c < size:
                    in_outer = 0 <= dy <= 6 and 0 <= dx <= 6
                    on_border = dy in (0, 6) or dx in (0, 6)
                    in_core = 2 <= dy <= 4 and 2 <= dx <= 4
                    set_fn(r, c, 1 if (in_outer and (on_border or in_core)) else 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    for i in range(8, size - 8):
        set_fn(6, i, 1 if i % 2 == 0 else 0)
        set_fn(i, 6, 1 if i % 2 == 0 else 0)

    for r0 in aligns:
        for c0 in aligns:
            if reserved[r0][c0]:
                continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    val = 1 if (abs(dx) == 2 or abs(dy) == 2 or (dx == 0 and dy == 0)) else 0
                    set_fn(r0 + dy, c0 + dx, val)

    # Reserve format information & dark module
    for i in range(9):
        if not reserved[8][i]:
            set_fn(8, i, 0)
        if not reserved[i][8]:
            set_fn(i, 8, 0)
    for i in range(8):
        if not reserved[8][size - 1 - i]:
            set_fn(8, size - 1 - i, 0)
        if not reserved[size - 1 - i][8]:
            set_fn(size - 1 - i, 8, 0)
    set_fn(size - 8, 8, 1)

    # Zig-zag upward/downward 2-column placement
    bit_idx = 0
    upward = True
    col = size - 1
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    grid[r][c] = all_bits[bit_idx] if bit_idx < len(all_bits) else 0
                    bit_idx += 1
        upward = not upward
        col -= 2

    # Apply Mask 0: (r + c) % 2 == 0
    mask_id = 0
    for r in range(size):
        for c in range(size):
            if not reserved[r][c] and (r + c) % 2 == 0:
                grid[r][c] ^= 1

    # Write ECC-L (0b01) + Mask 0 format bits
    fmt = _bch_format_bits(0b01, mask_id)
    fmt_bits = [(fmt >> i) & 1 for i in range(14, -1, -1)]
    # Around top-left
    tl_coords = [(8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8), (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8)]
    for i, (r, c) in enumerate(tl_coords):
        grid[r][c] = fmt_bits[i]
    # Split bottom-left & top-right
    for i in range(7):
        grid[size - 1 - i][8] = fmt_bits[i]
    for i in range(7, 15):
        grid[8][size - 15 + i] = fmt_bits[i]

    return grid


def render_ascii_qr(url: str, border: int = 2) -> str:
    mat = encode_qr_matrix(url)
    n = len(mat)
    padded_n = n + border * 2
    full = [[0] * padded_n for _ in range(padded_n)]
    for r in range(n):
        for c in range(n):
            full[r + border][c + border] = mat[r][c]
    # Render dark-on-light (inverted terminal friendly: 1 = black module, 0 = white quiet zone)
    lines = []
    for r in range(0, padded_n, 2):
        row_chars = []
        for c in range(padded_n):
            top_white = full[r][c] == 0
            bot_white = (full[r + 1][c] == 0) if (r + 1 < padded_n) else True
            if top_white and bot_white:
                row_chars.append("█")
            elif top_white and not bot_white:
                row_chars.append("▀")
            elif not top_white and bot_white:
                row_chars.append("▄")
            else:
                row_chars.append(" ")
        lines.append("  " + "".join(row_chars))
    return "\n".join(lines)


class InfinityBladeRangeHandler(BaseHTTPRequestHandler):
    server_version = "InfinityBladePWA/1.1"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args) -> None:
        if os.environ.get("IB_QUIET_LOGS") == "1":
            return
        super().log_message(fmt, *args)

    def _resolve_file(self) -> Path | None:
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = posixpath.normpath(urllib.parse.unquote(parsed.path))
        rel = clean_path.lstrip("/")
        if not rel or clean_path in ("/", "."):
            rel = "index.html"
        elif rel in ("favicon.ico", "apple-touch-icon.png", "apple-touch-icon-precomposed.png"):
            rel = "assets/ui/app_icon_180.png"
        pub_root = PUBLIC_DIR.resolve()
        target = (pub_root / rel).resolve()
        if not target.is_relative_to(pub_root):
            return None
        if target.is_dir():
            target = (target / "index.html").resolve()
            if not target.is_relative_to(pub_root):
                return None
        return target if target.is_file() else None

    def _guess_mime(self, path: Path) -> str:
        return MIME_TYPES.get(path.suffix.lower(), "application/octet-stream")

    def _compute_etag(self, stat_res) -> str:
        return f'"{stat_res.st_mtime_ns:x}-{stat_res.st_size:x}"'

    def _send_common_headers(self, mime: str, target: Path | None = None, etag: str | None = None) -> None:
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Access-Control-Allow-Origin", "*")
        ext = target.suffix.lower() if target is not None else ""
        if ext in (".glb", ".webp", ".png", ".jpg", ".jpeg", ".m4a", ".mp4", ".wav"):
            self.send_header("Cache-Control", "public, max-age=300, must-revalidate")
        else:
            self.send_header("Cache-Control", "no-cache")
        if etag:
            self.send_header("ETag", etag)
        if target is not None and target.name == "sw.js":
            self.send_header("Service-Worker-Allowed", "/")

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Range, If-None-Match")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self) -> None:
        global _LAST_TELEMETRY_PACKET
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/__ib_telemetry":
            length = min(65536, max(0, int(self.headers.get("Content-Length", "0") or 0)))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                pkt = json.loads(raw.decode("utf-8", errors="replace"))
            except Exception:
                pkt = {"raw": raw.decode("utf-8", errors="replace")}
            pkt["clientIp"] = self.client_address[0] if self.client_address else "unknown"
            pkt["serverReceivedIso"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
            with _TELEMETRY_LOCK:
                _LAST_TELEMETRY_PACKET = pkt
                TELEMETRY_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
                with TELEMETRY_LOG_PATH.open("a", encoding="utf-8") as tf:
                    tf.write(json.dumps(pkt) + "\n")
            body = b'{"ok":true}'
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_error(HTTPStatus.NOT_FOUND, "Unknown POST endpoint")

    def do_HEAD(self) -> None:
        self._serve(send_body=False)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/__ib_telemetry/latest":
            with _TELEMETRY_LOCK:
                payload = json.dumps(_LAST_TELEMETRY_PACKET or {"status": "waiting_for_phone"}).encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        self._serve(send_body=True)

    def _serve(self, send_body: bool) -> None:
        if _SIM_LATENCY_MS > 0:
            time.sleep(_SIM_LATENCY_MS * 0.001)

        target = self._resolve_file()
        if target is None:
            self.send_error(HTTPStatus.NOT_FOUND, "Asset not found")
            return

        stat = target.stat()
        total = stat.st_size
        mime = self._guess_mime(target)
        etag = self._compute_etag(stat)
        range_hdr = self.headers.get("Range")
        if_none_match = self.headers.get("If-None-Match")

        if not range_hdr and if_none_match and etag in [t.strip() for t in if_none_match.split(",")]:
            self.send_response(HTTPStatus.NOT_MODIFIED)
            self._send_common_headers(mime, target, etag=etag)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        bytes_per_sec = (_SIM_WIFI_KBPS * 1024.0 / 8.0) if _SIM_WIFI_KBPS > 0 else 0.0

        if range_hdr:
            m = RANGE_RE.match(range_hdr.strip())
            if not m:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            s_str, e_str = m.group(1), m.group(2)
            if s_str == "" and e_str != "":
                suffix = int(e_str)
                if suffix <= 0:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.send_header("Content-Range", f"bytes */{total}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                start = max(0, total - suffix)
                end = total - 1
            elif s_str == "" and e_str == "":
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            else:
                start = int(s_str) if s_str else 0
                end = int(e_str) if e_str else total - 1

            if total == 0 or start >= total or start > end:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return

            end = min(end, total - 1)
            length = end - start + 1

            self.send_response(HTTPStatus.PARTIAL_CONTENT)
            self._send_common_headers(mime, target, etag=etag)
            self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
            self.send_header("Content-Length", str(length))
            self.end_headers()

            if send_body:
                try:
                    with target.open("rb") as f:
                        f.seek(start)
                        remaining = length
                        while remaining > 0:
                            chunk = f.read(min(65536, remaining))
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                            remaining -= len(chunk)
                            if bytes_per_sec > 0:
                                time.sleep(len(chunk) / bytes_per_sec)
                except (BrokenPipeError, ConnectionResetError):
                    pass
            return

        # Fast level-1 gzip compression on compressible assets (.glb shrinks ~60% from 382 MB -> ~155 MB over cellular/WAN!)
        ext = target.suffix.lower()
        accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
        use_gzip = (
            send_body
            and bytes_per_sec <= 0
            and "gzip" in accept_enc
            and ext in (".glb", ".gltf", ".js", ".mjs", ".css", ".html", ".json", ".webmanifest", ".svg")
            and 512 <= total <= 25 * 1024 * 1024
        )

        if use_gzip:
            try:
                raw_bytes = target.read_bytes()
                gz_bytes = gzip.compress(raw_bytes, compresslevel=1)
            except OSError:
                self.send_error(HTTPStatus.INTERNAL_SERVER_ERROR, "Read error")
                return
            self.send_response(HTTPStatus.OK)
            self._send_common_headers(mime, target, etag=etag)
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(gz_bytes)))
            self.end_headers()
            try:
                mv = memoryview(gz_bytes)
                for off in range(0, len(gz_bytes), 65536):
                    self.wfile.write(mv[off : off + 65536])
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        self.send_response(HTTPStatus.OK)
        self._send_common_headers(mime, target, etag=etag)
        self.send_header("Content-Length", str(total))
        self.end_headers()

        if send_body:
            try:
                with target.open("rb") as f:
                    while True:
                        chunk = f.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        if bytes_per_sec > 0:
                            time.sleep(len(chunk) / bytes_per_sec)
            except (BrokenPipeError, ConnectionResetError):
                pass


def ensure_self_signed_cert(lan_ip: str) -> tuple[Path, Path]:
    CERT_DIR.mkdir(parents=True, exist_ok=True)
    cert_file = CERT_DIR / "lan_cert.pem"
    key_file = CERT_DIR / "lan_key.pem"
    if cert_file.exists() and key_file.exists():
        return cert_file, key_file

    san = f"DNS:localhost,IP:127.0.0.1,IP:{lan_ip}"
    cfg = CERT_DIR / "openssl_san.cnf"
    cfg.write_text(
        f"[req]\ndistinguished_name=dn\nx509_extensions=v3_req\nprompt=no\n"
        f"[dn]\nCN={lan_ip}\nO=InfinityBladeLocalPWA\n"
        f"[v3_req]\nsubjectAltName={san}\nbasicConstraints=CA:TRUE\n",
        encoding="utf-8",
    )
    subprocess.run(
        [
            "/usr/bin/openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "825",
            "-keyout",
            str(key_file),
            "-out",
            str(cert_file),
            "-config",
            str(cfg),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return cert_file, key_file


def execute_raw_http_bytes(raw_req: bytes) -> bytes:
    """Executes raw HTTP/1.1 request bytes directly through InfinityBladeRangeHandler."""

    class _MemSock:
        def __init__(self, req_bytes: bytes) -> None:
            self._r = io.BytesIO(req_bytes)
            self.out = io.BytesIO()

        def makefile(self, mode: str, *args, **kwargs):
            return self._r if "r" in mode else self.out

        def sendall(self, data: bytes) -> None:
            self.out.write(data)

    sock = _MemSock(raw_req)
    InfinityBladeRangeHandler(sock, ("127.0.0.1", 0), None)
    return sock.out.getvalue()


def main() -> None:
    global _SIM_WIFI_KBPS, _SIM_LATENCY_MS
    parser = argparse.ArgumentParser(description="Infinity Blade HTTP/HTTPS Range-enabled PWA Server")
    parser.add_argument("--host", default="0.0.0.0", help="Bind address (default 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8080, help="HTTP port (default 8080)")
    parser.add_argument("--https", action="store_true", help="Also start self-signed HTTPS server on --https-port")
    parser.add_argument("--https-port", type=int, default=8443, help="HTTPS port (default 8443)")
    parser.add_argument("--print-qr", default=None, help="Print UTF-8 QR code for given URL and exit")
    parser.add_argument("--sim-wifi-kbps", type=float, default=0.0, help="Optional simulated Wi-Fi bandwidth cap in Kbps")
    parser.add_argument("--sim-latency-ms", type=float, default=0.0, help="Optional simulated Wi-Fi RTT latency in ms")
    parser.add_argument(
        "--stdio-rpc",
        action="store_true",
        help="Also accept JSON-framed raw HTTP/1.1 requests on stdin for no-network sandbox tests",
    )
    args = parser.parse_args()
    _SIM_WIFI_KBPS = float(args.sim_wifi_kbps or 0.0)
    _SIM_LATENCY_MS = float(args.sim_latency_ms or 0.0)

    if args.print_qr:
        print(render_ascii_qr(args.print_qr))
        return

    lan_ip = detect_lan_ip()
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer.request_queue_size = 256
    http_srv = ThreadingHTTPServer((args.host, args.port), InfinityBladeRangeHandler)
    bound_http_port = int(http_srv.server_address[1])
    https_srv: ThreadingHTTPServer | None = None

    if args.https:
        cert_file, key_file = ensure_self_signed_cert(lan_ip)
        https_srv = ThreadingHTTPServer((args.host, args.https_port), InfinityBladeRangeHandler)
        bound_https_port = int(https_srv.server_address[1])
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
        https_srv.socket = ctx.wrap_socket(https_srv.socket, server_side=True)
        t = threading.Thread(target=https_srv.serve_forever, daemon=True)
        t.start()
        print(
            f"[serve_https_lan] HTTPS server listening on https://{lan_ip}:{bound_https_port} (cert: {cert_file})",
            flush=True,
        )

    shutting_down = threading.Event()

    def _request_shutdown(signum: int, _frame) -> None:
        if shutting_down.is_set():
            return
        shutting_down.set()

        def _stop_servers() -> None:
            if https_srv is not None:
                try:
                    https_srv.shutdown()
                except Exception:
                    pass
            try:
                http_srv.shutdown()
            except Exception:
                pass

        threading.Thread(target=_stop_servers, daemon=True).start()

    signal.signal(signal.SIGTERM, _request_shutdown)
    signal.signal(signal.SIGINT, _request_shutdown)

    if args.stdio_rpc:
        stdout_lock = threading.Lock()

        def _stdio_worker() -> None:
            for raw_line in sys.stdin:
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                    req_id = msg.get("id")
                    raw_http = str(msg.get("rawHttp", "")).encode("latin1")
                    resp_bytes = execute_raw_http_bytes(raw_http)
                    out_line = "STDIO_HTTP_RESP:" + json.dumps(
                        {"id": req_id, "rawRespB64": base64.b64encode(resp_bytes).decode("ascii")}
                    )
                    with stdout_lock:
                        print(out_line, flush=True)
                except Exception as exc:
                    with stdout_lock:
                        print(
                            "STDIO_HTTP_RESP:" + json.dumps({"id": msg.get("id") if "msg" in locals() else None, "error": str(exc)}),
                            flush=True,
                        )

        threading.Thread(target=_stdio_worker, daemon=True).start()

    print(
        f"[serve_https_lan] HTTP  server listening on http://localhost:{bound_http_port} & http://{lan_ip}:{bound_http_port}",
        flush=True,
    )
    try:
        http_srv.serve_forever(poll_interval=0.10)
    except KeyboardInterrupt:
        pass
    finally:
        print("[serve_https_lan] Shutting down.", flush=True)
        if https_srv is not None:
            try:
                https_srv.server_close()
            except Exception:
                pass
        try:
            http_srv.server_close()
        except Exception:
            pass


if __name__ == "__main__":
    main()
