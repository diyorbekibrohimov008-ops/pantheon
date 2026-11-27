"""Generate a crisp multi-size Windows .ico (PNG-in-ICO) for Pantheon using stdlib only."""
from pathlib import Path
import struct
import zlib


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def _render_rgba(size: int) -> bytes:
    bg = (0x12, 0x16, 0x1F, 0xFF)
    brass = (0xC8, 0x9D, 0x54, 0xFF)
    brass_dim = (0x8F, 0x72, 0x42, 0xFF)
    ivory = (0xE6, 0xE1, 0xD6, 0xFF)

    pixels = [bytearray(size * 4) for _ in range(size)]

    def put(x: int, y: int, col: tuple[int, int, int, int]) -> None:
        if 0 <= x < size and 0 <= y < size:
            o = x * 4
            pixels[y][o : o + 4] = bytes(col)

    def rect(x0: float, y0: float, x1: float, y1: float, col: tuple[int, int, int, int]) -> None:
        ix0, iy0 = int(round(x0 * size)), int(round(y0 * size))
        ix1, iy1 = max(ix0 + 1, int(round(x1 * size))), max(iy0 + 1, int(round(y1 * size)))
        for y in range(iy0, iy1):
            for x in range(ix0, ix1):
                put(x, y, col)

    # Background fill
    for y in range(size):
        for x in range(size):
            put(x, y, bg)

    # Subtle brass border frame
    bw = max(1, size // 32)
    m = max(1, size // 16)
    for x in range(m, size - m):
        for t in range(bw):
            put(x, m + t, brass_dim)
            put(x, size - 1 - m - t, brass_dim)
    for y in range(m, size - m):
        for t in range(bw):
            put(m + t, y, brass_dim)
            put(size - 1 - m - t, y, brass_dim)

    # Classical pediment triangle (brass)
    peak_y = int(round(0.18 * size))
    base_y = int(round(0.36 * size))
    left_x = int(round(0.17 * size))
    right_x = int(round(0.83 * size))
    mid_x = size / 2.0
    stroke = max(1, size // 22)
    for y in range(peak_y, base_y + 1):
        frac = (y - peak_y) / max(1, base_y - peak_y)
        lx = int(round(mid_x - frac * (mid_x - left_x)))
        rx = int(round(mid_x + frac * (right_x - mid_x)))
        for t in range(stroke):
            put(lx + t, y, brass)
            put(rx - t, y, brass)
    rect(0.17, 0.35, 0.83, 0.39, brass)

    # Architrave + 3 ivory columns + brass stylobate base
    rect(0.21, 0.42, 0.79, 0.45, brass)
    for cx in (0.28, 0.47, 0.66):
        rect(cx, 0.45, cx + 0.06, 0.76, ivory)
    rect(0.18, 0.76, 0.82, 0.81, brass)

    raw = b"".join(b"\x00" + bytes(row) for row in pixels)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(raw, 9))
        + _png_chunk(b"IEND", b"")
    )


def write_ico(out_path: Path) -> None:
    sizes = [16, 32, 48, 64, 256]
    pngs = [_render_rgba(s) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = []
    for s, data in zip(sizes, pngs):
        dim = 0 if s == 256 else s
        entries.append(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        offset += len(data)
    out_path.write_bytes(header + b"".join(entries) + b"".join(pngs))


if __name__ == "__main__":
    out = Path(__file__).resolve().parent / "pantheon.ico"
    write_ico(out)
    print(f"Wrote {out} ({out.stat().st_size} bytes)")
