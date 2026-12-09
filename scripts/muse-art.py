#!/usr/bin/env python3
"""Fit the portrait cutouts of Nanomuse into the theme's portrait frame.

The page, the poster and the fallback all expect public/char-*-cutout.webp to be a
1532 x 1027 transparent frame with the figure in its right two thirds and her eyes at
about (1030, 307), as the first art had them (portrait object-position, the halo around
her head and the poster's crop depend on that). 2.1.2-beta.7 art is a 1122 x 1402 cutout
with her eyes at (640, 439), so it is scaled and moved to the same place:

    python3 scripts/muse-art.py --awake awake.webp
    python3 scripts/muse-art.py --sleep sleep.webp     # also writes public/char.png

Any source with the same framing works; give another with --eye X,Y --gap PX.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FRAME = (1532, 1027)
DST_EYE, DST_GAP = (1030, 307), 131
PAGE = (244, 243, 251, 255)


def fit(src: Path, eye: tuple[float, float], gap: float) -> Image.Image:
    im = Image.open(src).convert('RGBA')
    a = np.array(im)
    # the cutout is ~99 % opaque inside (alpha 253): make the figure solid, keep soft edges
    a[..., 3] = np.clip(np.round(a[..., 3] * (255 / 253)), 0, 255).astype(np.uint8)
    im = Image.fromarray(a)
    k = DST_GAP / gap
    fig = im.convert('RGBa').resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert('RGBA')
    ox, oy = round(DST_EYE[0] - eye[0] * k), round(DST_EYE[1] - eye[1] * k)
    frame = Image.new('RGBA', FRAME, (0, 0, 0, 0))
    frame.alpha_composite(fig, (max(ox, 0), max(oy, 0)), (max(-ox, 0), max(-oy, 0)))
    return frame


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--awake', type=Path)
    ap.add_argument('--sleep', type=Path)
    ap.add_argument('--eye', default='640,439', help='eye centre in the source, X,Y')
    ap.add_argument('--gap', type=float, default=170, help='distance between the eyes in the source')
    args = ap.parse_args()
    eye = tuple(float(v) for v in args.eye.split(','))
    for name, src in (('awake', args.awake), ('sleep', args.sleep)):
        if not src:
            continue
        frame = fit(src, eye, args.gap)
        out = ROOT / 'public' / f'char-{name}-cutout.webp'
        frame.save(out, 'WEBP', quality=90, method=6, alpha_quality=100)
        print(out.relative_to(ROOT), frame.getbbox())
        if name == 'sleep':
            # the fallback when WebP fails: the same frame on the light page colour
            bg = Image.new('RGBA', FRAME, PAGE)
            bg.alpha_composite(frame)
            small = bg.convert('RGB').resize((1024, 687), Image.LANCZOS)
            small.quantize(192, Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(
                ROOT / 'public' / 'char.png', optimize=True
            )
            print('public/char.png')


if __name__ == '__main__':
    main()
