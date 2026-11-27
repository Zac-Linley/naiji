"""Generate 奶记 app icons (milk bottle on warm cream)."""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

BG = (251, 241, 230, 255)
BODY = (224, 120, 92, 255)
BODY_DARK = (196, 100, 76, 255)
MILK = (255, 250, 244, 255)
CAP = (243, 205, 174, 255)
TICK = (255, 244, 235, 210)

SS = 4  # supersample factor


def bottle(size, scale=1.0):
    """Draw the bottle on a transparent canvas of `size`px."""
    s = size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    k = scale * (s / 512)

    def box(x0, y0, x1, y1):
        return [
            s / 2 + (x0 - 256) * k,
            s / 2 + (y0 - 256) * k,
            s / 2 + (x1 - 256) * k,
            s / 2 + (y1 - 256) * k,
        ]

    d = ImageDraw.Draw(img)

    # body
    body_box = box(166, 186, 346, 420)
    radius = int(52 * k)
    d.rounded_rectangle(body_box, radius=radius, fill=BODY)

    # milk fills the lower part of the body
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle(body_box, radius=radius, fill=255)
    milk_mask = Image.new("L", (s, s), 0)
    milk_top = box(0, 300, 0, 300)[1]
    ImageDraw.Draw(milk_mask).rectangle([0, milk_top, s, s], fill=255)
    mask = ImageChops.multiply(mask, milk_mask)
    img.paste(Image.new("RGBA", (s, s), MILK), (0, 0), mask)

    # neck
    d.rounded_rectangle(box(216, 142, 296, 196), radius=int(14 * k), fill=BODY_DARK)

    # teat
    teat = box(232, 48, 280, 104)
    d.ellipse(teat, fill=(247, 219, 194, 255))

    # cap
    d.rounded_rectangle(box(204, 92, 308, 154), radius=int(24 * k), fill=CAP)
    ridge = box(216, 128, 296, 128)
    d.line(ridge, fill=(214, 166, 132, 255), width=max(2, int(4 * k)))

    # measuring ticks above the milk
    tick_w = max(2, int(7 * k))
    for y in (222, 252, 282):
        tick = box(196, y, 232, y)
        d.line(tick, fill=TICK, width=tick_w)

    # soft gloss down the left side
    gloss = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    gx0, gy0, gx1, gy1 = box(186, 212, 202, 288)
    ImageDraw.Draw(gloss).rounded_rectangle([gx0, gy0, gx1, gy1], radius=int(10 * k), fill=(255, 255, 255, 46))
    gloss = gloss.filter(ImageFilter.GaussianBlur(max(1, s * 0.004)))
    img = Image.alpha_composite(img, gloss)

    return img


def render(size, scale=1.0):
    big = size * SS
    canvas = Image.new("RGBA", (big, big), BG)
    canvas = Image.alpha_composite(canvas, bottle(big, scale))
    return canvas.convert("RGB").resize((size, size), Image.LANCZOS)


def main():
    render(512).save(OUT / "icon-512.png")
    render(512, scale=0.76).save(OUT / "icon-maskable-512.png")
    render(192).save(OUT / "icon-192.png")
    render(180).save(OUT / "apple-touch-icon.png")
    render(64).save(OUT / "icon-64.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
