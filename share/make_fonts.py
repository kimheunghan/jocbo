"""공유 사이트(jocbo.pages.dev)에 올릴 드문 한자 글꼴 조각을 만듭니다.

우리 명조·고딕(구글 글꼴 Noto 한국판·대만판·중국판)에 없는 드문 한자는 보는 기기의 글꼴에
맡겨져, 휴대폰 등에서는 빈 네모(□)로 나올 수 있었습니다. 유니코드 한자를 거의 다 담은
Jigmo(CC0, https://kamichikoichi.github.io/jigmo/)를 250자씩 woff2 조각으로 나누고,
조각마다 unicode-range 를 적은 jigmo.css 를 만듭니다. 브라우저는 화면에 그런 한자가 있을
때만 그 글자가 든 조각을 받으므로, 드문 한자가 없는 족보는 아무것도 더 받지 않습니다.

    python share/make_fonts.py <Jigmo zip 을 푼 폴더>

fontTools 와 brotli 가 있어야 합니다(pip install fonttools brotli).
결과: share/web/fonts/jigmo.css, share/web/fonts/jigmo/*.woff2, share/web/fonts/Jigmo-LICENSE.txt
"""
import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

CHUNK = 250
OUT = Path(__file__).parent / 'web' / 'fonts'


def hanja(c):
    return (0x3400 <= c <= 0x4DBF or 0x4E00 <= c <= 0x9FFF or 0xF900 <= c <= 0xFAFF
            or 0x20000 <= c <= 0x3FFFF)


def spans(codes):
    """이어지는 번호는 U+4E00-4EF9 처럼 묶어, 목록(jigmo.css)을 작게 합니다."""
    out, first = [], None
    for i, c in enumerate(codes):
        if first is None:
            first = c
        if i + 1 == len(codes) or codes[i + 1] != c + 1:
            out.append(f'U+{first:X}' if first == c else f'U+{first:X}-{c:X}')
            first = None
    return out


def main(src):
    src = Path(src)
    pieces = OUT / 'jigmo'
    shutil.rmtree(pieces, ignore_errors=True)
    pieces.mkdir(parents=True)
    css = ['/* 드문 한자 글꼴 Jigmo(CC0) 조각. share/make_fonts.py 로 만듭니다. */']
    for name in ('Jigmo.ttf', 'Jigmo2.ttf', 'Jigmo3.ttf'):
        font = TTFont(src / name, lazy=True)
        codes = sorted(c for c in font.getBestCmap() if hanja(c))
        font.close()
        for n, start in enumerate(range(0, len(codes), CHUNK)):
            chunk = codes[start:start + CHUNK]
            font = TTFont(src / name)
            options = subset.Options()
            options.flavor = 'woff2'
            options.layout_features = []
            options.notdef_outline = False
            sub = subset.Subsetter(options)
            sub.populate(unicodes=chunk)
            sub.subset(font)
            file = f'{name[:-4].lower()}-{n:03d}.woff2'
            font.flavor = 'woff2'
            font.save(pieces / file)
            ranges = ','.join(spans(chunk))
            css.append("@font-face{font-family:'Jigmo';src:url(jigmo/%s) format('woff2');"
                       'font-display:swap;unicode-range:%s}' % (file, ranges))
            print(file, end=' ', flush=True)
    (OUT / 'jigmo.css').write_text('\n'.join(css) + '\n', encoding='utf-8')
    shutil.copy(src / 'LICENSE.txt', OUT / 'Jigmo-LICENSE.txt')
    print(f'\n조각 {len(css) - 1}개')


if __name__ == '__main__':
    main(sys.argv[1])
