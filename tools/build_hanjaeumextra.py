"""한국어 음 사전(frontend/hanjaeum.json)에 없는 강희자전 글자에 음을 붙여
frontend/hanjaeum-extra.json 을 만듭니다(2026-12-28 사장님: 옛 문헌의 한자까지 넣는 족보가 있음).

강희자전 원문(위키문헌 zh.wikisource '康熙字典/…' 쪽, kaikki 가 아니라 위키문헌 API로 받은 JSON
{쪽 제목: 위키 원문})에서 글자마다 풀이를 찾고, 음은 이 차례로 정합니다.
1. 유니코드 Unihan 의 한국어 음(kHangul)
2. 풀이의 '音X'·'讀若X'(X와 같은 음), 'X古作(이 글자)'·'同X'·'與X同'·'X本字'·'古文X字' 등(X의 다른 모양)에서
   X의 한국어 음
3. 반절 'AB切': A의 첫소리 + B의 가운뎃소리·끝소리
4. 2에서 X가 이 파일로 음을 얻은 글자이면 그 음(몇 번 되풀이)

또 풀이가 'X의 다른 모양'이라는 말뿐인 글자는 뜻 파일 '<한자>\\t<X의 이체자>' 로 적습니다
(tools/build_hanjaextra.py 에 줍니다). 나머지 풀이는 '<한자>\\t<음>\\t<풀이>' 로 적어 한국어 뜻으로 옮깁니다.

    python tools/build_hanjaeumextra.py <위키문헌 강희자전 JSON> <Unihan.zip> <뜻 파일> <옮길 풀이 파일>
"""
import collections
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONT = ROOT / 'frontend'
SAME = [r'(.)，?(?:古|籀文|或|俗|亦)作@', r'音(.)', r'讀若(.)', r'同(.)', r'與(.)同', r'(.)本字', r'(.)字之譌',
        r'古文(.)字', r'籀文(.)字', r'俗(.)字', r'古(.)字', r'(.)字', r'卽(.)']
ONLY = [r'^(?:《[^》]*》)*(?:古文|籀文|俗|古|或)?(.)字?。?$', r'^(?:《[^》]*》)*同(.)。?$', r'^(?:《[^》]*》)*與(.)同。?$',
        r'^(?:《[^》]*》)*(.)本字。?$', r'^(?:《[^》]*》)*(.)字之譌。?$', r'^(?:《[^》]*》)*(?:古文|籀文|俗|古)(.)字。?$',
        r'^(?:《[^》]*》)*(.)，?(?:古|籀文|或|俗|亦)作@。?$']


def clean(text):
    text = re.sub(r'\{\{圆角框\|(?:\[\[[^]|]*\|)?\[?\[?([^}\]]*)\]?\]?\}\}', r'《\1》', text)
    text = re.sub(r'\{\{[^}]*\}\}', '', text)
    text = re.sub(r'\[\[(?:[^|\]]*\|)?([^\]]*)\]\]', r'\1', text)
    text = re.sub(r'<[^>]+>', '', text)
    text = re.sub(r'^\s*:\s*', '', text, flags=re.M)
    return re.sub(r'\s+', ' ', text).strip()


def fanqie(upper, lower, eum):
    a, b = eum.get(upper, '')[:1], eum.get(lower, '')[:1]
    if not ('가' <= a <= '힣' and '가' <= b <= '힣'):
        return None
    first = (ord(a) - 0xAC00) // 588
    rest = (ord(b) - 0xAC00) % 588
    return chr(0xAC00 + first * 588 + rest)


def main(kangxi, unihan, meaning_out, todo_out):
    eum = json.loads((FRONT / 'hanjaeum.json').read_text(encoding='utf-8'))
    hun = json.loads((FRONT / 'hanjahun.json').read_text(encoding='utf-8'))
    first = {}
    for entries in hun.values():
        for hanja, meaning in entries:
            first.setdefault(hanja, meaning.split(',')[0].strip())
    entries = collections.defaultdict(list)
    for page in json.loads(Path(kangxi).read_text(encoding='utf-8')).values():
        for m in re.finditer(r'^==\s*([^=\n]+?)\s*==\s*\n(.*?)(?=^==|\Z)', page, re.M | re.S):
            head = m.group(1).strip()
            if len(head) == 1 and ord(head) >= 0x3400 and head not in eum:
                entries[head].append(m.group(2))
    text = {c: clean(' '.join(v)) for c, v in entries.items()}
    hangul, korean, variants = {}, set(), collections.defaultdict(list)
    with zipfile.ZipFile(unihan) as z:
        for name in z.namelist():
            for line in z.read(name).decode('utf-8').splitlines():
                if not line.startswith('U+'):
                    continue
                cp, field, value = line.split('\t', 2)
                c = chr(int(cp[2:], 16))
                if field == 'kHangul':
                    hangul[c] = value.split()[0].split(':')[0]
                elif field == 'kIRG_KSource':
                    korean.add(c)
                elif field in ('kZVariant', 'kSemanticVariant', 'kTraditionalVariant', 'kSimplifiedVariant'):
                    variants[c] += [chr(int(x.split('<')[0][2:], 16)) for x in value.split()]
    korean_variants = {c: variants[c] for c in korean if c in variants}

    def same_as(c, known):
        for pattern in SAME:
            for x in re.findall(pattern.replace('@', re.escape(c)), text[c]):
                if x != c and x in known:
                    return x
        return None

    out = {}
    for c in text:
        if c in hangul:
            out[c] = hangul[c]
            continue
        x = same_as(c, eum)
        if x:
            out[c] = eum[x]
            continue
        m = re.search(r'(.)(.)切', text[c])
        r = m and fanqie(m.group(1), m.group(2), eum)
        if r:
            out[c] = r
    for _ in range(4):
        for c in text:
            if c not in out:
                x = same_as(c, out)
                if x:
                    out[c] = out[x]
    # 강희자전에 없어도 유니코드에 한국어 음이 있는 글자(인명용 한자 등), 한국 표준 글자 가운데
    # 같은 글자의 다른 모양(정자·간체자·이체자)에 음이 있는 글자(2026-12-28). 호환 한자(U+F900~)는
    # 이미 있는 글자를 다른 음으로 읽으려고 따로 둔 번호라 넣지 않습니다.
    for c, value in hangul.items():
        if c not in eum and c not in out and not 0xF900 <= ord(c) <= 0xFAFF:
            out[c] = value
    for c, partners in korean_variants.items():
        if c not in eum and c not in out:
            for x in partners:
                if x in eum or x in out:
                    out[c] = eum.get(x) or out[x]
                    break
    path = FRONT / 'hanjaeum-extra.json'
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{path}: {len(out)}자 (강희자전 글자 {len(text)}자, 유니코드 한국어 음·한국 표준 글자 포함)')

    only, todo = [], []
    for c in text:
        if c not in out:
            continue
        core = re.sub(r'註詳[^。]*。|詳[^。]*註。|見[^。]*。|○.*$|【考證】.*$', '', text[c])
        core = re.sub(r'\s+', '', core)
        x = None
        for pattern in ONLY:
            m = re.match(pattern.replace('@', re.escape(c)), core)
            if m and m.group(1) != c:
                x = m.group(1)
                break
        if x and (x in eum or x in out):
            only.append(f'{c}\t{x}의 이체자')
        else:
            todo.append(f'{c}\t{out[c]}\t{text[c][:450]}')
    Path(meaning_out).write_text('\n'.join(only) + '\n', encoding='utf-8')
    Path(todo_out).write_text('\n'.join(todo) + '\n', encoding='utf-8')
    print(f'다른 모양뿐 {len(only)}자, 옮길 풀이 {len(todo)}자')


if __name__ == '__main__':
    main(*sys.argv[1:5])
