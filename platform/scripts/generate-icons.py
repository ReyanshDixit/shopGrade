#!/usr/bin/env python3
"""Generate ShopGrade PNG icons using only the Python standard library.

Usage: python3 scripts/generate-icons.py
Outputs extension icons and PWA icons. Shapes are rendered at 4x and box-filtered
down for clean anti-aliased edges at every size.
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FOREST = (15, 61, 46)
MOSS = (31, 111, 84)
LIME = (215, 242, 106)
IVORY = (247, 245, 239)
SAND = (236, 231, 219)


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = clamp(t)
    return (
        round(a[0] + (b[0] - a[0]) * t),
        round(a[1] + (b[1] - a[1]) * t),
        round(a[2] + (b[2] - a[2]) * t),
    )


def dist_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    length_sq = vx * vx + vy * vy
    if length_sq == 0:
        return math.hypot(wx, wy)
    t = clamp((wx * vx + wy * vy) / length_sq)
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def rounded_rect_sdf(x: float, y: float, half: float, radius: float) -> float:
    qx = abs(x) - half + radius
    qy = abs(y) - half + radius
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    inside = min(max(qx, qy), 0.0)
    return outside + inside - radius


def render_icon(size: int, maskable: bool = False) -> bytes:
    scale = 4
    big = size * scale
    rgba = bytearray(big * big * 4)
    check_radius = 0.068 if maskable else 0.082
    points = [(0.285, 0.525), (0.435, 0.675), (0.725, 0.345)]
    if maskable:
        points = [(0.30, 0.52), (0.44, 0.66), (0.70, 0.36)]

    for y in range(big):
        ny = (y + 0.5) / big
        for x in range(big):
            nx = (x + 0.5) / big
            cx, cy = nx - 0.5, ny - 0.5
            if maskable:
                bg_alpha = 1.0
            else:
                sdf = rounded_rect_sdf(cx, cy, 0.48, 0.21)
                bg_alpha = clamp(0.5 - sdf * big)
            base = mix(FOREST, MOSS, clamp(ny * 0.9 + nx * 0.15 - 0.1))
            if not maskable:
                edge = rounded_rect_sdf(cx, cy, 0.46, 0.20)
                base = mix(base, FOREST, clamp(edge * 10 + 0.5))
            # subtle ivory glow in the upper-left for depth
            glow = clamp(1.0 - math.hypot(nx - 0.32, ny - 0.26) / 0.55) ** 2
            base = mix(base, (50, 130, 98), glow * 0.28)

            check_dist = min(
                dist_segment(nx, ny, points[0][0], points[0][1], points[1][0], points[1][1]),
                dist_segment(nx, ny, points[1][0], points[1][1], points[2][0], points[2][1]),
            )
            # shadow under check
            shadow = clamp(1.0 - (check_dist - check_radius - 0.012) / 0.02)
            base = mix(base, FOREST, shadow * 0.45)
            check_alpha = clamp((check_radius - check_dist) * big / 2 + 0.5)
            r, g, b = mix(base, LIME, check_alpha)
            # small ivory dot accent at top-right
            dot_dist = math.hypot(nx - 0.71, ny - 0.265)
            dot_alpha = clamp((0.045 - dot_dist) * big + 0.5)
            r, g, b = mix((r, g, b), IVORY, dot_alpha)

            index = (y * big + x) * 4
            rgba[index] = r
            rgba[index + 1] = g
            rgba[index + 2] = b
            rgba[index + 3] = round(bg_alpha * 255)

    # Box-filter downsample
    out = bytearray(size * size * 4)
    area = scale * scale
    for y in range(size):
        for x in range(size):
            r = g = b = a = 0
            for sy in range(scale):
                row = ((y * scale + sy) * big + x * scale) * 4
                for sx in range(scale):
                    idx = row + sx * 4
                    alpha = rgba[idx + 3]
                    r += rgba[idx] * alpha
                    g += rgba[idx + 1] * alpha
                    b += rgba[idx + 2] * alpha
                    a += alpha
            out_idx = (y * size + x) * 4
            if a == 0:
                out[out_idx : out_idx + 4] = b"\x00\x00\x00\x00"
            else:
                out[out_idx] = round(r / a)
                out[out_idx + 1] = round(g / a)
                out[out_idx + 2] = round(b / a)
                out[out_idx + 3] = round(a / area)
    return bytes(out)


def write_png(path: Path, size: int, rgba: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def main() -> None:
    extension_icons = ROOT / "packages" / "extension" / "public" / "icons"
    web_icons = ROOT / "packages" / "web" / "public" / "icons"
    for size in (16, 32, 48, 128):
        write_png(extension_icons / f"icon-{size}.png", size, render_icon(size))
        print(f"wrote {extension_icons / f'icon-{size}.png'}")
    for size in (192, 512):
        write_png(web_icons / f"icon-{size}.png", size, render_icon(size))
        print(f"wrote {web_icons / f'icon-{size}.png'}")
    write_png(web_icons / "icon-maskable-512.png", 512, render_icon(512, maskable=True))
    write_png(web_icons / "apple-touch-icon.png", 180, render_icon(180, maskable=True))
    print(f"wrote {web_icons / 'icon-maskable-512.png'}")
    print(f"wrote {web_icons / 'apple-touch-icon.png'}")


if __name__ == "__main__":
    main()
