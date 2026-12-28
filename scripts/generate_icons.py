"""生成 RepoCV 桌面应用程序品牌图标（#0f6eb4 圆角深蓝底 + 白色代码尖括号与文档线条）。"""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw


def draw_icon(size: int = 1024) -> Image.Image:
    scale = 2
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 背景圆角矩形（克制商务蓝 #0f6eb4）
    pad = int(s * 0.05)
    radius = int(s * 0.22)
    d.rounded_rectangle([pad, pad, s - pad, s - pad], radius=radius, fill=(15, 110, 180, 255))

    # 顶部高光细边
    inner_pad = int(s * 0.07)
    d.rounded_rectangle(
        [inner_pad, inner_pad, s - inner_pad, s - inner_pad],
        radius=int(radius * 0.88),
        outline=(255, 255, 255, 38),
        width=max(2, int(s * 0.012)),
    )

    # 居中白色简历纸张轮廓（右上折角感）
    doc_l = int(s * 0.22)
    doc_r = int(s * 0.78)
    doc_t = int(s * 0.16)
    doc_b = int(s * 0.84)
    doc_rad = int(s * 0.055)
    d.rounded_rectangle([doc_l, doc_t, doc_r, doc_b], radius=doc_rad, fill=(255, 255, 255, 255))

    # 纸张顶部深蓝标题条
    bar_l = int(s * 0.29)
    bar_t = int(s * 0.25)
    bar_r = int(s * 0.56)
    bar_b = int(s * 0.305)
    d.rounded_rectangle([bar_l, bar_t, bar_r, bar_b], radius=int(s * 0.018), fill=(15, 110, 180, 255))

    # 纸张中部：代码尖括号 </> 代表 RepoCV
    cx = s * 0.50
    cy = s * 0.48
    stroke = max(4, int(s * 0.036))
    color_blue = (15, 110, 180, 255)
    color_accent = (14, 165, 233, 255)

    # 左尖括号 <
    d.line(
        [(cx - s * 0.095, cy - s * 0.075), (cx - s * 0.165, cy), (cx - s * 0.095, cy + s * 0.075)],
        fill=color_blue,
        width=stroke,
        joint="curve",
    )
    # 右尖括号 >
    d.line(
        [(cx + s * 0.095, cy - s * 0.075), (cx + s * 0.165, cy), (cx + s * 0.095, cy + s * 0.075)],
        fill=color_blue,
        width=stroke,
        joint="curve",
    )
    # 斜杠 /
    d.line(
        [(cx + s * 0.038, cy - s * 0.095), (cx - s * 0.038, cy + s * 0.095)],
        fill=color_accent,
        width=max(4, int(s * 0.032)),
    )

    # 纸张下部三条简历要点线条
    line_specs = [
        (0.65, 0.71, (100, 116, 139, 255)),
        (0.715, 0.65, (148, 163, 184, 255)),
        (0.77, 0.54, (203, 213, 225, 255)),
    ]
    for y_ratio, r_ratio, fill in line_specs:
        y0 = int(s * y_ratio)
        y1 = y0 + int(s * 0.032)
        d.rounded_rectangle(
            [bar_l, y0, int(s * r_ratio), y1],
            radius=int(s * 0.015),
            fill=fill,
        )

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    out_dir = Path(__file__).resolve().parents[1] / "desktop" / "src-tauri" / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    master = draw_icon(1024)
    master.save(out_dir / "icon.png", format="PNG")
    for name, px in [("32x32.png", 32), ("128x128.png", 128), ("128x128@2x.png", 256)]:
        master.resize((px, px), Image.Resampling.LANCZOS).save(out_dir / name, format="PNG")
    master.save(
        out_dir / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"Icons generated in {out_dir}")


if __name__ == "__main__":
    main()
