#!/usr/bin/env python3
"""Builds the bundled figure fonts and their width tables.

The app measures text to lay a figure out, so the widths it uses and the font
it draws with must come from the same file. This script takes the upstream
fonts, keeps the characters a figure needs, and writes both:

    src/assets/fonts/<family>-<style>.woff2
    src/core/text/metrics.json

Usage (needs `pip install fonttools brotli`):

    python3 tools/build-fonts.py <folder with the upstream .ttf files>

Upstream: https://github.com/google/fonts (Arimo, Tinos, Carlito,
Source Sans 3). See src/assets/fonts/LICENSES.md.
"""
import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1])
OUT = ROOT / 'src/assets/fonts'

# file name of each style: (upstream file, wght axis value or None)
FAMILIES = {
    'arimo': {'400': ('arimo-vf.ttf', 400), '700': ('arimo-vf.ttf', 700),
              '400i': ('arimo-it-vf.ttf', 400), '700i': ('arimo-it-vf.ttf', 700)},
    'tinos': {s: (f'tinos-{s}.ttf', None) for s in ('400', '700', '400i', '700i')},
    'carlito': {s: (f'carlito-{s}.ttf', None) for s in ('400', '700', '400i', '700i')},
    'sourcesans3': {'400': ('ss3-vf.ttf', 400), '600': ('ss3-vf.ttf', 600), '700': ('ss3-vf.ttf', 700),
                    '400i': ('ss3-it-vf.ttf', 400), '700i': ('ss3-it-vf.ttf', 700)},
}

# Carlito and Source are Reserved Font Names, which the licence does not let a
# modified copy (a subset is one) carry as its own name.
NAMES = {'arimo': 'Arimo', 'tinos': 'Tinos', 'carlito': 'Figure Humanist', 'sourcesans3': 'Figure Sans'}
STYLES = {'400': 'Regular', '600': 'SemiBold', '700': 'Bold', '400i': 'Italic', '700i': 'Bold Italic'}

UNICODES = set()
for lo, hi in [
    (0x20, 0x7E), (0xA0, 0x17F), (0x18F, 0x192), (0x1CD, 0x1DC), (0x218, 0x21B),
    (0x2B0, 0x2FF), (0x300, 0x36F),
    (0x370, 0x3FF), (0x400, 0x45F), (0x490, 0x491), (0x1E00, 0x1EFF),
    (0x2010, 0x2027), (0x202F, 0x203E), (0x2070, 0x209C), (0x20A0, 0x20BF),
    (0x2100, 0x215F), (0x2190, 0x21FF), (0x2200, 0x22FF), (0x25A0, 0x25FF), (0x2009, 0x200A),
]:
    UNICODES.update(range(lo, hi + 1))

metrics = {}
OUT.mkdir(parents=True, exist_ok=True)

for family, styles in FAMILIES.items():
    metrics[family] = {}
    for style, (file, wght) in styles.items():
        font = TTFont(SRC / file)
        if wght is not None:
            font = instancer.instantiateVariableFont(font, {'wght': wght})
        options = subset.Options()
        options.flavor = 'woff2'
        options.layout_features = ['kern', 'mark', 'mkmk', 'ccmp', 'locl']
        options.name_IDs = ['*']
        options.hinting = False
        options.notdef_outline = True
        sub = subset.Subsetter(options)
        sub.populate(unicodes=UNICODES)
        sub.subset(font)
        name = font['name']
        label = NAMES[family]
        name.names = [r for r in name.names if r.nameID in (0, 5, 7, 8, 9, 11, 13, 14)]
        for name_id, text in ((1, label), (2, STYLES[style]), (3, f'{label} {STYLES[style]} (figure subset)'), (4, f'{label} {STYLES[style]}'),
                              (6, f"{label.replace(' ', '')}-{STYLES[style].replace(' ', '')}")):
            name.setName(text, name_id, 3, 1, 0x409)
        path = OUT / f'{family}-{style}.woff2'
        subset.save_font(font, path, options)

        upem = font['head'].unitsPerEm
        hmtx = font['hmtx']
        widths = {}
        for code, glyph in font.getBestCmap().items():
            widths.setdefault(round(hmtx[glyph][0] * 1000 / upem), []).append(code)
        os2 = font['OS/2']
        metrics[family][style] = {
            'ascent': round(font['hhea'].ascent * 1000 / upem),
            'descent': round(-font['hhea'].descent * 1000 / upem),
            'capHeight': round(getattr(os2, 'sCapHeight', 0) * 1000 / upem) or 700,
            'xHeight': round(getattr(os2, 'sxHeight', 0) * 1000 / upem) or 500,
            # width in 1/1000 em -> the characters that have it
            'widths': {str(w): ''.join(map(chr, sorted(codes))) for w, codes in sorted(widths.items())},
        }
        print(f'{path.name:24} {path.stat().st_size / 1024:6.1f} KB  {sum(map(len, widths.values()))} characters')

target = ROOT / 'src/core/text/metrics.json'
target.write_text(json.dumps(metrics, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print('metrics.json', round(target.stat().st_size / 1024), 'KB')
