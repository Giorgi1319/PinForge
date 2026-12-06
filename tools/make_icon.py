"""Generate app.ico (chip with pins) using only the standard library (PNG-in-ICO)."""
import os
import struct
import sys
import zlib

TEAL = (14, 124, 134, 255)
BODY = (31, 42, 54, 255)
PIN = (200, 208, 216, 255)
DOT = (38, 168, 179, 255)
CLEAR = (0, 0, 0, 0)


def pixel(x, y):
    """Colour at normalised coordinates 0..1."""
    def rrect(x0, y0, x1, y1, r):
        if not (x0 <= x <= x1 and y0 <= y <= y1):
            return False
        cx = min(max(x, x0 + r), x1 - r)
        cy = min(max(y, y0 + r), y1 - r)
        return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
    if not rrect(0.02, 0.02, 0.98, 0.98, 0.18):
        return CLEAR
    # pins on four sides
    for i in range(4):
        c = 0.29 + i * 0.14
        w = 0.035
        if (c - w <= x <= c + w) and (0.1 <= y <= 0.9):
            if y < 0.24 or y > 0.76:
                return PIN
        if (c - w <= y <= c + w) and (0.1 <= x <= 0.9):
            if x < 0.24 or x > 0.76:
                return PIN
    if rrect(0.22, 0.22, 0.78, 0.78, 0.06):
        if (x - 0.33) ** 2 + (y - 0.33) ** 2 <= 0.045 ** 2:
            return DOT
        return BODY
    return TEAL


def png(size):
    rows = []
    ss = 4  # supersampling
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    c = pixel((x + (sx + .5) / ss) / size, (y + (sy + .5) / ss) / size)
                    a = c[3]
                    acc[0] += c[0] * a; acc[1] += c[1] * a; acc[2] += c[2] * a; acc[3] += a
            n = ss * ss
            a = acc[3] / n
            if acc[3]:
                row += bytes([round(acc[0] / acc[3]), round(acc[1] / acc[3]), round(acc[2] / acc[3]), round(a)])
            else:
                row += bytes([0, 0, 0, 0])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main(out):
    sizes = [16, 24, 32, 48, 64, 128, 256]
    images = [png(s) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = b""
    for s, img in zip(sizes, images):
        entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(img), offset)
        offset += len(img)
    with open(out, "wb") as f:
        f.write(header + entries + b"".join(images))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "app.ico"))
