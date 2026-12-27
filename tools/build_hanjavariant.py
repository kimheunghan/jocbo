"""한자 고르는 창에서 생김새만 다른 같은 글자(정자·간체자·이체자)를 바로 옆에 놓기 위한 짝 목록을 만듭니다.

유니코드 Unihan_Variants.txt(Unihan.zip 안)를 읽어 frontend/hanjavariant.json 을 씁니다.
우리 사전(frontend/hanjaeum.json)에 있는 글자끼리의 짝만 남깁니다.

    python tools/build_hanjavariant.py <Unihan_Variants.txt 경로>

값: {글자: [[짝 글자, 종류], ...]}. 종류 s = 이 글자가 짝의 간체자, t = 짝의 번체자(정자), v = 이체자.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KINDS = {'kSimplifiedVariant': 't', 'kTraditionalVariant': 's', 'kZVariant': 'v', 'kSemanticVariant': 'v'}


def main(source):
    known = set(json.loads((ROOT / 'frontend' / 'hanjaeum.json').read_text(encoding='utf-8')))
    pairs = {}
    for line in Path(source).read_text(encoding='utf-8').splitlines():
        if line.startswith('#') or not line.strip():
            continue
        code, field, value = line.split('\t')
        kind = KINDS.get(field)
        if not kind:
            continue
        one = chr(int(code[2:], 16))
        for item in value.split():
            other = chr(int(item.split('<')[0][2:], 16))
            if one == other or one not in known or other not in known:
                continue
            # 간체자·번체자 짝이 이체자 짝보다 앞섭니다(같은 짝이 두 번 오면 앞의 것만).
            pairs.setdefault(one, {})
            if other not in pairs[one] or kind != 'v':
                pairs[one][other] = kind
    out = {one: [[other, kind] for other, kind in sorted(found.items())] for one, found in sorted(pairs.items())}
    (ROOT / 'frontend' / 'hanjavariant.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(len(out), '글자')


if __name__ == '__main__':
    main(sys.argv[1])
