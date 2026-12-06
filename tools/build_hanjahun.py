"""Build frontend/hanjahun.json, the meanings (訓) the hanja picker shows.

Reads libhangul's hanja.txt (BSD licence, notice in frontend/THIRD_PARTY_LICENSES.md):

    curl -LO https://raw.githubusercontent.com/libhangul/libhangul/main/data/hanja/hanja.txt
    python tools/build_hanjahun.py hanja.txt

Each line there is `reading:hanja:meaning`, words as well as single characters,
listed per reading from the most used character down. The output keeps the
single characters only, in that order:

    {"천": [["天", "하늘 천"], ["千", "일천 천"], ...], ...}

A character read two ways (金 금/김) sits under each reading with the meaning
given for it.
"""
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'frontend' / 'hanjahun.json'


# A variant is described by the character it stands for, in the dictionary's
# own terms: 炤 "照와 同字". Said plainly, with that character's meaning beside it:
# "照(비출 조)와 같은 글자".
VARIANT = re.compile(r'^(.)([와과의]) (同字|俗字|略字|古字|本字|譌字)(.*)$')
VARIANT_WORDS = {
    '同字': '같은 글자',
    '俗字': '속자(흔히 쓰는 모양)',
    '略字': '약자(줄인 모양)',
    '古字': '옛 글자',
    '本字': '본래 글자',
    '譌字': '잘못 쓴 글자',
}


def plain(readings):
    first = {}
    for entries in readings.values():
        for hanja, meaning in entries:
            if not VARIANT.match(meaning):
                first.setdefault(hanja, meaning.split(',')[0].strip())
    for entries in readings.values():
        for entry in entries:
            found = VARIANT.match(entry[1])
            if found:
                other, particle, term, rest = found.groups()
                said = f'({first[other]})' if other in first else ''
                entry[1] = f'{other}{said}{particle} {VARIANT_WORDS[term]}{rest}'
            for term, words in VARIANT_WORDS.items():
                entry[1] = entry[1].replace(term, words)
    return readings


def build(source):
    readings = {}
    for line in Path(source).read_text(encoding='utf-8').splitlines():
        if not line or line.startswith('#'):
            continue
        parts = line.split(':')
        if len(parts) < 3:
            continue
        reading, hanja, meaning = parts[0], parts[1], ':'.join(parts[2:]).strip()
        if len(reading) != 1 or len(hanja) != 1 or not meaning:
            continue
        if not ('가' <= reading <= '힣'):
            continue
        entries = readings.setdefault(reading, [])
        if all(h != hanja for h, _ in entries):
            entries.append([hanja, meaning])
    return plain(readings)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    data = build(sys.argv[1])
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{OUT}: {len(data)} readings, {sum(map(len, data.values()))} characters')
