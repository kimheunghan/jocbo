"""한국 한자 사전(frontend/hanjahun.json)에 뜻이 없는 글자에 뜻을 붙여 frontend/hanjahun-extra.json 을 만듭니다.
한자 고르는 창의 '뜻으로 찾기'에 걸리게 하려는 것입니다(2026-12-28 사장님).

1. 짝 글자의 뜻 빌리기: 생김새만 다른 같은 글자(frontend/hanjavariant.json)에 뜻이 있으면
   "餘(남을 여)의 간체자"처럼 적습니다.
2. 그래도 없으면 유니코드 Unihan 영어 뜻(kDefinition)을 한국어로 옮긴 뜻을 씁니다.
   옮긴 뜻은 '<한자>\\t<뜻>' 줄로 된 파일들로 받습니다(Claude로 옮김).
3. 영어 뜻도 없으면 Unihan 일본 훈독(kJapaneseKun)을 한국어 뜻으로 옮긴 파일을 씁니다
   (2026-12-28, 1,564자). 앞 파일에 있는 글자는 덮지 않으므로 영어 뜻 파일을 먼저 줍니다.
4. 그래도 없으면 위키낱말사전(영어판·중국어판)과 CC-CEDICT 풀이를 옮긴 파일을 씁니다
   (2026-12-28). 그다음 위키문헌의 강희자전 원문 풀이를 옮긴 파일(1,566자).
5. 음 사전에 없던 강희자전 글자(frontend/hanjaeum-extra.json)의 뜻: 강희자전 풀이를 옮긴 파일과,
   tools/build_hanjaeumextra.py 가 적은 'X의 이체자' 파일(맨 뒤에 줌).
   뜻이 '-'인 줄은 풀이에 뜻이 없던 글자라 넣지 않습니다.

    python tools/build_hanjaextra.py <옮긴 뜻 파일> [<옮긴 뜻 파일> ...]

값: {글자: 뜻}.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONT = ROOT / 'frontend'
KIND = {'s': '간체자', 't': '정자', 'v': '이체자'}


def main(files):
    eum = json.loads((FRONT / 'hanjaeum.json').read_text(encoding='utf-8'))
    # 강희자전에서 음을 붙인 글자(tools/build_hanjaeumextra.py)도 뜻을 받습니다.
    more = FRONT / 'hanjaeum-extra.json'
    if more.exists():
        for hanja, reading in json.loads(more.read_text(encoding='utf-8')).items():
            eum.setdefault(hanja, reading)
    hun = json.loads((FRONT / 'hanjahun.json').read_text(encoding='utf-8'))
    variants = json.loads((FRONT / 'hanjavariant.json').read_text(encoding='utf-8'))
    first = {}
    for entries in hun.values():
        for hanja, meaning in entries:
            first.setdefault(hanja, meaning.split(',')[0].strip())
    out = {}
    for hanja in eum:
        if hanja in first:
            continue
        for other, kind in variants.get(hanja, []):
            if other in first:
                out[hanja] = f'{other}({first[other]})의 {KIND[kind]}'
                break
    translated = 0
    for name in files:
        for line in Path(name).read_text(encoding='utf-8').splitlines():
            if '\t' not in line:
                continue
            hanja, meaning = line.split('\t', 1)
            meaning = meaning.strip()
            if meaning == '-':
                continue
            # 뜻이 'X의 이체자'뿐이면 X의 뜻을 붙임: '馨(꽃다울 형)의 이체자'
            other = meaning[:1]
            if meaning[1:3] == '의 ' and ',' not in meaning:
                taught = first.get(other)
                if not taught and other in out and '(' not in out[other]:
                    taught = out[other].split(',')[0].strip() + ' ' + eum.get(other, '').split(',')[0]
                if taught:
                    meaning = f'{other}({taught.strip()}){meaning[1:]}'
            if hanja in eum and hanja not in first and hanja not in out and meaning:
                out[hanja] = meaning
                translated += 1
    path = FRONT / 'hanjahun-extra.json'
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{path}: {len(out)}자 (짝에서 빌림 {len(out) - translated}, 옮김 {translated})')


if __name__ == '__main__':
    main(sys.argv[1:])
