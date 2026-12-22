"""엑셀 가계도와 GEDCOM의 내보내기·불러오기·기존 족보 반영 (docs/불러오기-내보내기-기획.md 9장)."""
import io
import json
import zipfile

import pytest

from backend import exchange as x
from test_api import account, client  # noqa: F401  (fixture)


def paid(client):
    from backend import main as m
    with m.engine.begin() as c:
        c.execute(m.users.update().values(plan='paid'))


def signature(book):
    """사람과 관계(입양 여부, 남편·아내별 혼인 순서 포함)를 이름으로 적은 것."""
    name = {p['id']: p['korean_name'] for p in book['persons']}
    people = sorted((p['korean_name'], p['hanja_name'], p['generation'], p['gender'], p['bon_gwan'],
                     p['birth_date'], p['death_date'], p['note']) for p in book['persons'])
    links = sorted(('parent', name[r['source_id']], name[r['target_id']], bool(r.get('adopted')))
                   for r in book['relations'] if r['kind'] == 'parent')
    spouses = sorted(tuple(sorted((name[r['source_id']], name[r['target_id']]))) for r in book['relations'] if r['kind'] == 'spouse')
    return people, links, spouses, wife_order(book)


def wife_order(book):
    """사람마다 배우자를 혼인 순서대로 적은 것: {이름: [첫째, 둘째 …]}."""
    name = {p['id']: p['korean_name'] for p in book['persons']}
    links = {}
    for r in book['relations']:
        if r['kind'] == 'spouse':
            for one, other in ((r['source_id'], r['target_id']), (r['target_id'], r['source_id'])):
                links.setdefault(name[one], []).append((r, name[other]))
    return {who: [mate for _, mate in x.in_marriage_order(items)] for who, items in links.items() if len(items) > 1}


def body(family):
    return {k: family[k] for k in ('book', 'book_key', 'people', 'parents', 'spouses')}


def bring_in(client, name, content):
    preview = client.post('/api/import/preview', files={'file': (name, content)})
    assert preview.status_code == 200, preview.text
    family = preview.json()
    assert family['errors'] == []
    saved = client.post('/api/books/import', json=body(family))
    assert saved.status_code == 201, saved.text
    return family, client.get(f"/api/books/{saved.json()['id']}").json()


def add(client, bid, name, gender='남', **fields):
    r = client.post(f'/api/books/{bid}/persons', json={'korean_name': name, 'gender': gender, **fields})
    assert r.status_code == 201
    return r.json()['id']


def link(client, a, b, kind='parent'):
    r = client.post('/api/relations', json={'source_id': a, 'target_id': b, 'kind': kind})
    assert r.status_code == 201
    return r.json()['id']


def remarried_book(client):
    """본처와 후처, 각 부인의 자녀, 양자 하나, 딸과 사위가 있는 족보."""
    bid = client.post('/api/books', json={'title': '재혼 족보', 'clan_name': '金氏'}).json()['id']
    father = add(client, bid, '김갑', hanja_name='金甲', generation=25)
    first, second = add(client, bid, '이씨', '여', hanja_name='李氏'), add(client, bid, '박씨', '여', hanja_name='朴氏')
    link(client, father, first, 'spouse')
    rid = link(client, father, second, 'spouse')
    assert client.put(f'/api/relations/{rid}', json={'marriage_order': 2}).status_code == 200
    older, younger = add(client, bid, '김을', hanja_name='金乙'), add(client, bid, '김병', hanja_name='金丙')
    daughter, adopted = add(client, bid, '김순', '여', hanja_name='金順'), add(client, bid, '김계', hanja_name='金繼')
    for child, mother in ((older, first), (younger, second), (daughter, second), (adopted, first)):
        link(client, father, child)
        link(client, mother, child)
    for r in client.get(f'/api/books/{bid}').json()['relations']:
        if r['kind'] == 'parent' and r['target_id'] == adopted:
            assert client.put(f"/api/relations/{r['id']}", json={'adopted': True}).status_code == 200
    son_in_law = add(client, bid, '정모', hanja_name='鄭某')
    link(client, daughter, son_in_law, 'spouse')
    return bid


# 1. 내보낸 뒤 새 족보로 불러오면 같습니다.
@pytest.mark.parametrize('kind', ['ged', 'xlsx'])
def test_sample_book_comes_back_the_same(client, kind):
    account(client)
    paid(client)
    bid = client.post('/api/books/sample').json()['id']
    original = client.get(f'/api/books/{bid}').json()
    sent = client.get(f'/api/books/{bid}/export', params={'format': kind})
    assert sent.status_code == 200
    assert "filename*=UTF-8''" in sent.headers['content-disposition']
    family, back = bring_in(client, f'金海金氏族譜 가계도.{kind}', sent.content)
    assert signature(back) == signature(original)
    for field in ('title', 'clan_name', 'bon_gwan', 'branch_name', 'founder', 'description'):
        assert back[field] == original[field]


# 1·3. 본처·후처, 자녀의 어머니, 양자가 엑셀과 GEDCOM을 오가도 그대로입니다.
@pytest.mark.parametrize('kind', ['xlsx', 'ged'])
def test_wives_mothers_and_adoption_survive(client, kind):
    account(client)
    bid = remarried_book(client)
    original = client.get(f'/api/books/{bid}').json()
    assert wife_order(original) == {'김갑': ['이씨', '박씨']}
    sent = client.get(f'/api/books/{bid}/export', params={'format': kind}).content
    if kind == 'xlsx':
        tree = x.read_xlsx(sent, x.TREE_SHEET, fallback=False)
        assert x._cell_text(tree[0][0]) == x.CORNER.strip()
        kinds = {x.split_name(next(v for v in row[1:] if isinstance(v, str)))[0]: row[0] for row in tree[1:]}
        assert kinds == {'김갑': '子(아들)', '이씨': '配(본처)', '박씨': '繼配(후처)', '김을': '子(아들)',
                         '김계': '系子(양자)', '김병': '子(아들)', '김순': '女(딸)', '정모': '壻(사위)'}
        for text in ('子', '아들', '子(아들)', '子 (아들)', '子（아들）'):
            assert x.kind_meaning(text) == x.KINDS['子']
        assert x.kind_meaning('子(딸)') is None
    family, back = bring_in(client, f'재혼.{kind}', sent)
    assert signature(back) == signature(original)


# 2. 엑셀 양식은 예시가 채워져 있고, 그대로 불러오면 예시 인물이 남았다고 알립니다.
def test_templates(client):
    account(client)
    sheet = client.get('/api/import/template')
    assert sheet.status_code == 200
    assert zipfile.ZipFile(io.BytesIO(sheet.content)).testzip() is None
    workbook = zipfile.ZipFile(io.BytesIO(sheet.content)).read('xl/workbook.xml').decode()
    assert '가계도' in workbook and '작성 안내' in workbook
    family = x.read_family('가계도 양식.xlsx', sheet.content)
    assert family['errors'] == [] and len(family['people']) == 11
    assert '예시 인물' in family['warnings'][0]
    people = {p['korean_name']: p for p in family['people']}
    key = {p['key']: p['korean_name'] for p in family['people']}
    parents = {(key[a], key[b], adopted) for a, b, adopted in family['parents']}
    assert ('이정숙', '김일남', 0) in parents and ('박영순', '김순', 0) in parents and ('박영순', '김이남', 0) in parents
    assert ('김일남', '김계손', 1) in parents and ('김시조', '김정', 1) in parents
    orders = {tuple(sorted((key[a], key[b]))): order for a, b, order in family['spouses']}
    assert orders[('김시조', '이정숙')] == 1 and orders[('김시조', '박영순')] == 2
    assert people['정재덕']['gender'] == '남' and people['김정']['gender'] == '여'
    guide = x.read_xlsx(sheet.content, x.GUIDE_SHEET, fallback=False)
    text = '\n'.join(x._cell_text(row[0]) for row in guide if row)
    assert '칸을 비우면 족보의 기존 내용이 지워집니다' in text and '① 구분' in text and '⑨ 번호' in text
    ged = client.get('/api/import/template', params={'format': 'ged'})
    family = x.read_family('GEDCOM 양식.ged', ged.content)
    assert family['errors'] == [] and len(family['people']) == 11
    assert sum(adopted for *_, adopted in family['parents']) == 4


def sheets(content):
    names = [x.TREE_SHEET, x.PROGRAM_SHEET]
    return {name: x.read_xlsx(content, name, fallback=False) for name in names}


def rebuild(parts):
    return x.write_xlsx([(name, rows, [12] * 20, (), {'hidden': name == x.PROGRAM_SHEET})
                         for name, rows in parts.items()])


def find_row(rows, text):
    return next(i for i, row in enumerate(rows) if any(isinstance(v, str) and v.startswith(text) for v in row))


# 4~8, 10. 엑셀에서 고친 파일을 원래 족보에 반영합니다.
def test_excel_edits_go_back_into_the_book(client):
    account(client)
    paid(client)
    bid = client.post('/api/books/sample').json()['id']
    parts = sheets(client.get(f'/api/books/{bid}/export', params={'format': 'xlsx'}).content)
    tree = parts[x.TREE_SHEET]
    head = [x._cell_text(v) for v in tree[0]]
    col = {name: head.index(name) for name in x.DETAIL_HEADS}
    # 4. 金道允 아래에 줄을 끼워 새 손주를 적습니다(번호는 비워 둠).
    at = find_row(tree, '金道允')
    new = [None] * len(head)
    new[0] = '子'
    new[next(i for i, v in enumerate(tree[at]) if i and isinstance(v, str))] = '김새손'
    new[col['출생일']] = '2018-04-05'
    tree.insert(at + 1, new)
    # 5. 사망일을 고칩니다.
    tree[find_row(tree, '金志英')][col['사망일']] = '2015-10-13'
    # 6. 사망일 칸을 비웁니다.
    tree[find_row(tree, '金志勳')][col['사망일']] = None
    # 8. 딸의 줄을 동생 金志英 아래로 옮깁니다.
    moved = tree.pop(find_row(tree, '金泰恩'))
    tree.insert(find_row(tree, '姜淑子') + 1, moved)
    # 7. 줄을 지웁니다.
    tree.pop(find_row(tree, '金民瑞'))

    family = client.post('/api/import/preview', files={'file': ('a.xlsx', rebuild(parts))}).json()
    assert family['errors'] == []
    plan = family['target']['plan']
    assert plan['added'] == ['김새손'] and plan['missing'] == ['金民瑞(김민서)']
    assert [c['name'] for c in plan['changed']] == ['金志英(김지영)']
    assert plan['erased'] == [{'name': '金志勳(김지훈)', 'word': '사망일', 'old': '2008-01-17'}]
    assert plan['links_added'] >= 3 and plan['links_removed'] >= 2

    saved = client.post(f'/api/books/{bid}/merge', json=body(family))
    assert saved.status_code == 200 and saved.json()['erased'] == 1
    back = client.get(f'/api/books/{bid}').json()
    people = {p['korean_name']: p for p in back['persons']}
    ids = {k: p['id'] for k, p in people.items()}
    parents = lambda who: {r['source_id'] for r in back['relations'] if r['kind'] == 'parent' and r['target_id'] == ids[who]}
    assert people['김지영']['death_date'] == '2015-10-13'
    assert people['김지훈']['death_date'] == ''
    assert parents('김태은') == {ids['김지영'], ids['강숙자']}
    assert parents('김새손') == {ids['김민재'], ids['이서연']}
    assert '김민서' in ids and parents('김민서') == {ids['김태호'], ids['최미경']}

    # 10. 반영 직전의 백업이 생기고, 다시 읽을 수 있습니다.
    backups = client.get('/api/backups').json()
    assert len(backups) == 1 and backups[0]['title'] == '金海金氏族譜'
    restored = client.post('/api/import/backup', json={'name': backups[0]['name']})
    assert restored.status_code == 200 and len(restored.json()['people']) == 20
    assert client.post('/api/import/backup', json={'name': '../jocbo.db'}).status_code == 404


def test_links_a_tree_cannot_draw_survive_excel(client):
    """배우자의 전혼 자녀, 집안끼리의 혼인처럼 트리로 그릴 수 없는 관계."""
    account(client)
    bid = client.post('/api/books', json={'title': '어려운 족보', 'clan_name': '김씨'}).json()['id']
    gap, wife = add(client, bid, '김갑'), add(client, bid, '이씨', '여')
    link(client, gap, wife, 'spouse')
    son, daughter = add(client, bid, '김을'), add(client, bid, '김병녀', '여')
    for child in (son, daughter):
        link(client, gap, child)
        link(client, wife, child)
    son_wife, daughter_husband = add(client, bid, '박씨', '여'), add(client, bid, '최서방')
    link(client, son, son_wife, 'spouse')
    link(client, daughter, daughter_husband, 'spouse')
    grandson, granddaughter = add(client, bid, '김정'), add(client, bid, '최희', '여')
    link(client, son, grandson)
    link(client, son_wife, grandson)
    link(client, daughter, granddaughter)
    link(client, daughter_husband, granddaughter)
    link(client, grandson, granddaughter, 'spouse')
    link(client, wife, add(client, bid, '정아', '여'))
    original = client.get(f'/api/books/{bid}').json()
    sent = client.get(f'/api/books/{bid}/export', params={'format': 'xlsx'}).content
    parts = sheets(sent)
    assert any(row and x._cell_text(row[0]) in ('부모-자녀', '배우자') for row in parts[x.PROGRAM_SHEET])
    assert any(isinstance(v, str) and '→ 번호' in v for row in parts[x.TREE_SHEET] for v in row)
    # 위쪽에 빈 줄을 끼워 아래 줄 번호가 모두 밀려도 참조는 그대로입니다.
    parts[x.TREE_SHEET].insert(2, [None] * len(parts[x.TREE_SHEET][0]))
    family, back = bring_in(client, 'b.xlsx', rebuild(parts))
    assert signature(back)[1:3] == signature(original)[1:3]


# 9. 다른 프로그램의 GEDCOM을 기존 족보에 반영합니다.
def test_other_programs_gedcom_into_a_book(client):
    account(client)
    paid(client)
    bid = client.post('/api/books/sample').json()['id']
    second = add(client, bid, '김민재', generation=29)  # 동명이인
    text = ('0 HEAD\n1 SOUR OTHER\n1 CHAR UTF-8\n'
            '0 @I1@ INDI\n1 NAME 지영 /김/\n1 SEX M\n1 DEAT\n2 DATE 13 OCT 2015\n1 FAMS @F1@\n'
            '0 @I2@ INDI\n1 NAME 태준 /김/\n1 SEX M\n1 FAMC @F1@\n'
            '0 @I3@ INDI\n1 NAME 새손 /김/\n1 SEX M\n1 FAMC @F1@\n'
            '0 @I4@ INDI\n1 NAME 민재 /김/\n1 SEX M\n'
            '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n0 TRLR\n')
    family = client.post('/api/import/preview', files={'file': ('other.ged', text.encode())}).json()
    assert family['errors'] == [] and family['target'] is None
    preview = client.post(f'/api/books/{bid}/merge/preview', json=body(family))
    assert preview.status_code == 200
    plan = preview.json()['plan']
    assert plan['ambiguous'] == ['김민재']
    assert sorted(plan['added']) == ['김민재', '김새손']
    assert [c['name'] for c in plan['changed']] == ['金志英(김지영)'] and plan['erased'] == []
    assert client.post(f'/api/books/{bid}/merge', json=body(family)).status_code == 200
    back = client.get(f'/api/books/{bid}').json()
    people = {p['korean_name']: p for p in back['persons'] if p['id'] != second}
    # 다른 프로그램 파일에 없는 세·본관·기록은 지워지지 않습니다.
    assert people['김지영']['death_date'] == '2015-10-13'
    assert (people['김지영']['generation'], people['김지영']['bon_gwan']) == (27, '金海')
    assert people['김지영']['note'].startswith('字 汝英')
    assert people['김새손']['generation'] == 28


def test_a_file_from_another_book_matches_by_name(client):
    account(client)
    paid(client)
    first = client.post('/api/books/sample').json()['id']
    second = client.post('/api/books/sample').json()['id']
    sent = client.get(f'/api/books/{first}/export', params={'format': 'ged'}).content
    family = client.post('/api/import/preview', files={'file': ('a.ged', sent)}).json()
    assert family['target']['id'] == first
    plan = client.post(f'/api/books/{second}/merge/preview', json=body(family)).json()['plan']
    assert plan['same'] == 20 and not plan['added'] and not plan['changed']


def test_backups_belong_to_their_account(client):
    account(client)
    paid(client)
    bid = client.post('/api/books/sample').json()['id']
    sent = client.get(f'/api/books/{bid}/export', params={'format': 'ged'}).content
    family = client.post('/api/import/preview', files={'file': ('a.ged', sent)}).json()
    assert client.post(f'/api/books/{bid}/merge', json=body(family)).status_code == 200
    name = client.get('/api/backups').json()[0]['name']
    client.post('/api/logout')
    account(client)
    assert client.get('/api/backups').json() == []
    assert client.post('/api/import/backup', json={'name': name}).status_code == 404


# 11. 무료판은 반영으로 20명을 넘을 수 없습니다.
def test_free_account_merge_keeps_the_limit(client):
    account(client)
    bid = client.post('/api/books/sample').json()['id']
    sent = client.get(f'/api/books/{bid}/export', params={'format': 'ged'}).content
    family = client.post('/api/import/preview', files={'file': ('a.ged', sent)}).json()
    family['people'].append({**family['people'][-1], 'key': 'extra', 'id': None, 'korean_name': '한 명 더'})
    assert client.post(f'/api/books/{bid}/merge', json=body(family)).status_code == 402
    assert len(client.get(f'/api/books/{bid}').json()['persons']) == 20
    assert client.get('/api/backups').json() == []


def test_free_account_keeps_its_limit_on_import(client):
    account(client)
    bid = client.post('/api/books/sample').json()['id']
    sent = client.get(f'/api/books/{bid}/export', params={'format': 'ged'}).content
    family = client.post('/api/import/preview', files={'file': ('a.ged', sent)}).json()
    assert client.post('/api/books/import', json=body(family)).status_code == 402
    assert len(client.get('/api/books').json()) == 1


# 12. 내보내기 창의 족보 목록에는 인원이 함께 나옵니다.
def test_book_list_counts_people(client):
    account(client)
    client.post('/api/books/sample')
    client.post('/api/books', json={'title': '빈 족보'})
    assert [(b['title'], b['people']) for b in client.get('/api/books').json()] == [('金海金氏族譜', 20), ('빈 족보', 0)]


# 13. 가족 관계 화면에서 혼인 순서와 입양 여부를 고칩니다.
def test_relation_order_and_adoption(client):
    account(client)
    bid = client.post('/api/books', json={'title': '관계'}).json()['id']
    a, b, c = add(client, bid, '김갑'), add(client, bid, '이씨', '여'), add(client, bid, '김을')
    spouse, parent = link(client, a, b, 'spouse'), link(client, a, c)
    assert client.put(f'/api/relations/{spouse}', json={'marriage_order': 2}).status_code == 200
    assert client.put(f'/api/relations/{parent}', json={'adopted': True}).status_code == 200
    assert client.put(f'/api/relations/{spouse}', json={'adopted': True}).status_code == 400
    assert client.put(f'/api/relations/{parent}', json={'marriage_order': 1}).status_code == 400
    found = {r['id']: r for r in client.get(f'/api/books/{bid}').json()['relations']}
    assert found[spouse]['marriage_order'] == 2 and found[parent]['adopted'] == 1


OTHER_PROGRAM = '''0 HEAD
1 SOUR MYHERITAGE
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
1 FILE Park family.ged
0 @I1@ INDI
1 NAME 철수 /박/
2 GIVN 철수
2 SURN 박
1 NAME Cheolsu /Park/
2 TYPE aka
1 SEX M
1 BIRT
2 DATE ABT 1850
2 PLAC 경상북도 경주
1 DEAT
2 DATE 3 JAN 1920
1 NOTE 긴 메모의 첫 부분이고
2 CONC  이어지는 부분입니다
2 CONT 둘째 줄
1 FAMS @F1@
1 FAMS @F2@
0 @I2@ INDI
1 NAME 李氏
1 SEX F
1 NOTE @N1@
1 FAMS @F1@
0 @I3@ INDI
1 NAME 영희 /박/
1 SEX F
1 BIRT
2 DATE MAR 1880
1 FAMC @F1@
0 @I4@ INDI
1 NAME 崔氏
1 SEX F
1 FAMS @F2@
0 @I5@ INDI
1 NAME 양자 /박/
1 SEX M
1 FAMC @F2@
2 PEDI adopted
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I9@
0 @F2@ FAM
1 HUSB @I1@
1 WIFE @I4@
1 CHIL @I5@
0 @N1@ NOTE 공유 메모
0 TRLR
'''


def test_gedcom_from_another_program():
    family = x.read_family('Park family.ged', OTHER_PROGRAM.encode('utf-8'))
    assert family['errors'] == []
    people = {p['key']: p for p in family['people']}
    father, mother, daughter = people['I1'], people['I2'], people['I3']
    assert father['korean_name'] == '박철수' and father['gender'] == '남'
    assert father['birth_date'] == '' and '출생 ABT 1850' in father['note']
    assert '출생지 경상북도 경주' in father['note'] and '영문 이름 Cheolsu Park' in father['note']
    assert '긴 메모의 첫 부분이고 이어지는 부분입니다\n둘째 줄' in father['note']
    assert father['death_date'] == '1920-01-03'
    assert mother['hanja_name'] == '李氏' and mother['korean_name'] == '이씨' and mother['note'] == '공유 메모'
    assert daughter['birth_date'] == '1880-03'
    assert sorted(family['parents']) == [['I1', 'I3', 0], ['I1', 'I5', 1], ['I2', 'I3', 0], ['I4', 'I5', 1]]
    assert sorted(family['spouses']) == [['I1', 'I2', 1], ['I1', 'I4', 2]]
    assert (father['generation'], daughter['generation']) == (1, 2)
    assert family['book']['title'] == 'Park family'
    assert any('찾지 못해' in w for w in family['warnings'])
    # 다른 프로그램의 파일: 들어 있는 항목만 "있는 칸"입니다.
    assert set(father['present']) == {'korean_name', 'gender', 'death_date', 'death_cal', 'note'}


def test_gedcom_tags_passed_on_by_gramps():
    # Gramps는 모르는 태그를 EVEN + TYPE으로 바꿔 둡니다.
    text = ('0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME 영조 /김/\n1 NAME 永祖 /金/\n'
            '1 EVEN 25\n2 TYPE _GEN\n1 EVEN 金海\n2 TYPE _BONGWAN\n0 TRLR\n')
    person = x.read_family('g.ged', text.encode('utf-8'))['people'][0]
    assert (person['korean_name'], person['hanja_name']) == ('김영조', '金永祖')
    assert (person['generation'], person['bon_gwan']) == (25, '金海')


def test_book_fields_old_and_new_header():
    old = ('0 HEAD\n1 CHAR UTF-8\n1 _BOOK\n2 TITL 옛 족보\n2 _KEY abc\n2 _CLAN 金氏\n2 NOTE 첫 줄\n3 CONT 둘째 줄\n'
           '0 @I1@ INDI\n1 NAME 김갑\n0 TRLR\n')
    family = x.read_family('old.ged', old.encode('utf-8'))
    assert (family['book']['title'], family['book']['clan_name'], family['book_key']) == ('옛 족보', '金氏', 'abc')
    book = {'title': '새 족보', 'clan_name': '金氏', 'book_key': 'k1', 'description': '첫 줄\n둘째 줄: 콜론',
            'persons': [{'id': 1, 'korean_name': '김갑', 'hanja_name': '', 'generation': 1, 'gender': '남',
                         'bon_gwan': '', 'birth_date': '', 'death_date': '', 'note': ''}], 'relations': []}
    family = x.read_family('new.ged', x.gedcom(book).encode('utf-8'))
    assert family['book']['description'] == '첫 줄\n둘째 줄: 콜론' and family['book_key'] == 'k1'
    assert '_BOOK' not in x.gedcom(book)


def test_gedcom_dates():
    for ours in ('1956', '1956-03', '1956-03-02', '--03-02'):
        assert x.from_gedcom_date(x.to_gedcom_date(ours)) == ours
    for vague in ('ABT 1850', 'BET 1850 AND 1860', '@#DJULIAN@ 1700', 'FROM 1900 TO 1910'):
        assert x.from_gedcom_date(vague) is None


def rows_to_xlsx(rows):
    sheet = [[(v if not isinstance(v, str) else (v, 'plain')) for v in row] for row in rows]
    return x.write_xlsx([('가계도', sheet, [12] * 12, ())])


def pairs(family):
    return sorted((a, b) for a, b, *_ in family['parents'])


def test_hand_drawn_tree_with_kinds():
    rows = [
        ['세대/구분', '25세', '26세', '세', '출생일', '어머니(아버지)'],
        ['아들', '金甲(김갑)', None, None, 1900.0, None],
        ['본처', '박씨', None, None, None, None],
        ['후처', '최씨', None, None, None, None],
        ['子', None, '김을', None, '1925.3.2', '최씨'],
        ['양자', None, '김병', None, None, '박씨'],
        ['딸', None, '김무', None, 30000.0, '(미상)'],
        ['사위', None, '이서방', None, None, None],
    ]
    family = x.read_family('손으로 그린 가계도.xlsx', rows_to_xlsx(rows))
    assert family['errors'] == []
    people = {p['key']: p for p in family['people']}
    assert (people['r2']['gender'], people['r3']['gender'], people['r8']['gender']) == ('남', '여', '남')
    assert people['r5']['birth_date'] == '1925-03-02' and people['r7']['birth_date'] == '1982-02-18'
    assert ['r2', 'r6', 1] in family['parents'] and ['r3', 'r6', 1] in family['parents']
    assert ('r4', 'r5') in pairs(family) and ('r3', 'r5') not in pairs(family)
    assert [a for a, b in pairs(family) if b == 'r7'] == ['r2']
    assert sorted(family['spouses']) == [['r2', 'r3', 1], ['r2', 'r4', 2], ['r7', 'r8', 1]]
    assert family['book']['title'] == '손으로 그린'


def test_old_layout_still_reads():
    # 2026.11.1~11.6: 구분 열 없이 "配 "를 붙이고, 성별·다른 부모 칸, → 12행 참조.
    rows = [
        ['25세', '26세', '27세', '세', '성별', '출생일', '다른 부모'],
        ['金甲(김갑)', None, None, None, '남', None, None],
        ['配 박씨', None, None, None, '여', None, None],
        ['配 최씨', None, None, None, '여', None, None],
        [None, '김을', None, None, '남', None, '최씨'],
        [None, None, '김정', None, '남', None, None],
        [None, None, '配 최희 → 9행', None, None, None, None],
        [None, '김병', None, None, '남', None, '박씨'],
        [None, None, '최희', None, '여', None, None],
    ]
    family = x.read_family('old.xlsx', rows_to_xlsx(rows))
    assert family['errors'] == []
    assert ('r4', 'r5') in pairs(family) and ('r3', 'r8') in pairs(family)
    assert ['r6', 'r9', 1] in family['spouses']


def test_tree_mistakes_are_named_by_row():
    rows = [
        ['구분', '1세', '2세', '3세'],
        ['子', '김갑', None, None],
        ['子', None, None, '김손'],
        ['配', '이씨', '김을', None],
        ['配', None, '최씨', None],
        ['子', None, '김병 → 번호 40', None],
        ['손자', None, '김정', None],
    ]
    family = x.tree_family(rows)
    joined = '\n'.join(family['errors'])
    for row in ('3행', '4행', '5행', '6행', '7행'):
        assert row in joined
    assert '쓸 수 없는 말' in joined


def test_csv_and_old_excel():
    text = '1세,2세,성별\n김갑,,남\n,김을,남\n'
    family = x.read_family('tree.csv', text.encode('cp949'))
    assert [p['korean_name'] for p in family['people']] == ['김갑', '김을']
    assert family['parents'] == [['r2', 'r3', 0]]
    with pytest.raises(x.ExchangeError, match='xls'):
        x.read_family('old.xls', b'\xd0\xcf\x11\xe0' + b'\0' * 100)
    with pytest.raises(x.ExchangeError):
        x.read_family('photo.png', b'\x89PNG....')


def test_loops_are_refused():
    people = [x.blank_person(k) for k in 'abc']
    with pytest.raises(x.ExchangeError, match='순환'):
        x.settle_generations(people, [('a', 'b'), ('b', 'c'), ('c', 'a')], [])


def test_a_written_generation_stands_where_the_children_are_counted_further_down():
    # 김영수(11世)의 딸이 기록대로 12世, 세대가 적히지 않은 남편은 아내와 같은 12世.
    # 남편 집안 쪽으로 14世라 적힌 자녀 때문에 부부를 13世로 끌어올리지 않습니다.
    people = [dict(x.blank_person(k), generation=g) for k, g in
              (('father', 11), ('wife', 12), ('husband', None), ('son', 14), ('daughter', 14))]
    x.settle_generations(people, [('father', 'wife'), ('husband', 'son'), ('wife', 'son'), ('husband', 'daughter')],
                         [('husband', 'wife')])
    assert {p['key']: p['generation'] for p in people} == {'father': 11, 'wife': 12, 'husband': 12, 'son': 14, 'daughter': 14}


def test_generations_settle_quickly_in_a_large_book():
    # 23,519명 GEDCOM이 세대를 맞추는 데만 273초 걸렸습니다(관계 전체를 사람 수만큼 되풀이해 훑음).
    # 150대로 이어진 집안 200개(30,000명), 그 가운데 10,000명의 배우자, 이어지지 않은 부자 5,000쌍.
    import time
    people, parents, spouses = [], [], []
    for line in range(200):
        for g in range(150):
            people.append(x.blank_person(f'p{line}.{g}'))
            if g:
                parents.append((f'p{line}.{g - 1}', f'p{line}.{g}'))
            if g < 50:
                people.append(x.blank_person(f's{line}.{g}'))
                spouses.append((f'p{line}.{g}', f's{line}.{g}'))
    for i in range(5000):
        people += [x.blank_person(f'a{i}'), x.blank_person(f'b{i}')]
        parents.append((f'a{i}', f'b{i}'))
    start = time.perf_counter()
    x.settle_generations(people, parents, spouses)
    assert time.perf_counter() - start < 5
    gen = {p['key']: p['generation'] for p in people}
    assert gen['p0.0'] == 1 and gen['p199.149'] == 150 and gen['s7.49'] == 50 and gen['b4999'] == 2


TANGLED = '''0 HEAD
1 CHAR UTF-8
0 @I1@ INDI
1 NAME 김갑
1 SEX M
0 @I2@ INDI
1 NAME 이씨
1 SEX F
0 @I3@ INDI
1 NAME 김을
1 SEX M
0 @I4@ INDI
1 NAME 김병
1 SEX M
0 @I5@ INDI
1 NAME 김씨
1 SEX F
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
0 @F2@ FAM
1 HUSB @I3@
1 WIFE @I2@
0 @F3@ FAM
1 HUSB @I4@
1 CHIL @I5@
0 TRLR
'''


def test_tangled_family_names_the_people():
    # 어머니가 아들의 배우자로도 적힌 파일: 무엇이 맞지 않는지 이름으로 알려 줍니다.
    people = [dict(x.blank_person(k), korean_name=n) for k, n in (('I1', '김갑'), ('I2', '이씨'), ('I3', '김을'))]
    with pytest.raises(x.ExchangeError) as error:
        x.settle_generations(people, [('I1', 'I3'), ('I2', 'I3')], [('I1', 'I2'), ('I3', 'I2')])
    assert '김을(I3) ↔ 배우자 이씨(I2)' in str(error.value) or '이씨(I2) ↔ 배우자 김을(I3)' in str(error.value)


def test_tangled_gedcom_is_read_with_the_link_left_out():
    # 옛 족보는 잘못 옮겨 적은 곳이 흔하므로, 파일을 거부하지 않고 맞지 않는 관계만 빼고 불러옵니다.
    family = x.read_family('tangled.ged', TANGLED.encode('utf-8'))
    assert family['errors'] == []
    assert len(family['people']) == 5
    assert sorted(family['parents']) == [['I1', 'I3', 0], ['I2', 'I3', 0], ['I4', 'I5', 0]]
    assert sorted(family['spouses']) == [['I1', 'I2', 1]]
    assert '1건은 빼고 불러옵니다' in family['warnings'][0]
    assert any('김을(I3)' in w and '이씨(I2)' in w for w in family['warnings'])
    people = {p['key']: p for p in family['people']}
    assert '[불러올 때 뺀 관계] 배우자 이씨' in people['I3']['note']
    assert '[불러올 때 뺀 관계] 배우자 김을' in people['I2']['note']
    assert 'note' in people['I3']['present']
    gen = {k: p['generation'] for k, p in people.items()}
    assert gen['I1'] == gen['I2'] and gen['I3'] == gen['I1'] + 1


def test_parent_loop_in_a_file_is_read_with_one_link_left_out():
    text = ('0 HEAD\n1 CHAR UTF-8\n0 @A@ INDI\n1 NAME 갑\n0 @B@ INDI\n1 NAME 을\n0 @C@ INDI\n1 NAME 병\n'
            '0 @F1@ FAM\n1 HUSB @A@\n1 CHIL @B@\n0 @F2@ FAM\n1 HUSB @B@\n1 CHIL @C@\n0 @F3@ FAM\n1 HUSB @C@\n1 CHIL @A@\n0 TRLR\n')
    family = x.read_family('loop.ged', text.encode('utf-8'))
    assert family['errors'] == [] and len(family['parents']) == 2
    assert family['warnings'][0].startswith('세대가 서로 맞지 않는 관계 1건')


def test_a_wife_the_person_record_contradicts_is_the_link_left_out():
    # 며느리가 시아버지 가족(F1)에도 아내로 적혔지만, 며느리 자기 기록은 남편 가족(F2)만 적은 파일.
    # 두 혼인은 함께 설 수 없으므로 하나를 빼야 하고, 자기 기록과 어긋난 쪽(F1의 아내 칸)을 뺍니다.
    # 그 칸에서 생긴 "며느리 → 시아버지의 자녀" 관계도 함께 뺍니다.
    text = (AI_HEAD + ai_person(1, '박시조', extra='1 FAMS @F1@\n')
            + ai_person(2, '박장남', extra='1 FAMC @F1@\n1 FAMS @F2@\n')
            + ai_person(3, '박차남', extra='1 FAMC @F1@\n')
            + ai_person(4, '한씨', 'F', '1 FAMS @F2@\n')
            + ai_person(5, '박손자', extra='1 FAMC @F2@\n')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I4@\n1 CHIL @I2@\n1 CHIL @I3@\n'
            + '0 @F2@ FAM\n1 HUSB @I2@\n1 WIFE @I4@\n1 CHIL @I5@\n0 TRLR\n')
    family = x.read_family('daughter_in_law.ged', text.encode('utf-8'))
    assert family['errors'] == []
    assert sorted(family['spouses']) == [['I2', 'I4', 1]]
    assert pairs(family) == [('I1', 'I2'), ('I1', 'I3'), ('I2', 'I5'), ('I4', 'I5')]
    gen = {p['key']: p['generation'] for p in family['people']}
    assert gen['I2'] == gen['I3'] == gen['I4'] == gen['I1'] + 1 and gen['I5'] == gen['I2'] + 1
    assert family['warnings'][0].startswith('세대가 서로 맞지 않는 관계 3건')
    people = {p['key']: p for p in family['people']}
    assert '[불러올 때 뺀 관계] 배우자 박시조' in people['I4']['note']
    assert 'doubtful' not in family


def test_a_contradicted_wife_is_kept_when_nothing_clashes():
    # 자기 기록과 어긋나도 다른 관계와 부딪히지 않으면 지금처럼 그대로 잇습니다.
    text = (AI_HEAD + ai_person(1, '박갑', extra='1 FAMS @F1@\n') + ai_person(2, '한씨', 'F', '1 FAMS @F9@\n')
            + ai_person(3, '박을', extra='1 FAMC @F1@\n')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n0 TRLR\n')
    family = x.read_family('kept.ged', text.encode('utf-8'))
    assert family['errors'] == [] and family['warnings'] == []
    assert sorted(family['spouses']) == [['I1', 'I2', 1]]
    assert pairs(family) == [('I1', 'I3'), ('I2', 'I3')]


def test_links_written_only_on_the_person_are_read():
    # AI가 만든 파일처럼 자녀를 사람 쪽(FAMC)에만, 아내를 사람 쪽(FAMS)에만 적은 경우.
    text = ('0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME 김갑\n1 FAMS @F1@\n0 @I2@ INDI\n1 NAME 이씨\n1 FAMS @F1@\n'
            '0 @I3@ INDI\n1 NAME 김중현\n1 FAMC @F1@\n0 @I4@ INDI\n1 NAME 김택현\n1 FAMC @F1@\n'
            '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I3@\n0 TRLR\n')
    family = x.read_family('ai.ged', text.encode('utf-8'))
    assert family['errors'] == []
    assert sorted(family['spouses']) == [['I1', 'I2', 1]]
    assert pairs(family) == [('I1', 'I3'), ('I1', 'I4'), ('I2', 'I3'), ('I2', 'I4')]
    gen = {p['key']: p['generation'] for p in family['people']}
    assert gen['I4'] == gen['I1'] + 1


AI_HEAD = '0 HEAD\n1 CHAR UTF-8\n'


def ai_person(i, name, sex='M', extra=''):
    return f'0 @I{i}@ INDI\n1 NAME {name}\n1 SEX {sex}\n{extra}'


def test_numbers_counted_again_on_each_page(client):
    # 쪽마다 @I1@부터 다시 매긴 파일: 따로 불러오고, 관계는 그 쪽의 사람과 잇습니다. 저장까지 됩니다.
    text = (AI_HEAD + ai_person(1, '김장유') + ai_person(2, '김중손') + ai_person(3, '김을돈')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 @F2@ FAM\n1 HUSB @I2@\n1 CHIL @I3@\n'
            + ai_person(1, '김중현') + ai_person(2, '김택현') + '0 @F3@ FAM\n1 HUSB @I3@\n1 CHIL @I1@\n1 CHIL @I2@\n0 TRLR\n')
    account(client)
    family, book = bring_in(client, 'pages.ged', text.encode('utf-8'))
    assert any('같은 번호가 두 번 이상' in w for w in family['warnings'])
    gen = {p['korean_name']: p['generation'] for p in book['persons']}
    assert gen == {'김장유': 1, '김중손': 2, '김을돈': 3, '김중현': 4, '김택현': 4}


def test_person_written_again_at_the_top_of_a_page():
    text = (AI_HEAD + ai_person(1, '김장유', extra='1 _GEN 1\n') + ai_person(2, '김중손', extra='1 _GEN 2\n')
            + ai_person(3, '김중손', extra='1 _GEN 2\n1 BIRT\n2 DATE 1501\n') + ai_person(4, '김을돈', extra='1 _GEN 3\n')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 @F2@ FAM\n1 HUSB @I3@\n1 CHIL @I4@\n0 TRLR\n')
    family = x.read_family('copy.ged', text.encode('utf-8'))
    assert [p['key'] for p in family['people']] == ['I1', 'I2', 'I4']
    assert pairs(family) == [('I1', 'I2'), ('I2', 'I4')]
    assert family['people'][1]['birth_date'] == '1501'
    assert '김중손(I2) = 김중손(I3)' in family['warnings'][0]


def test_same_names_that_are_not_the_same_person_stay_apart():
    text = (AI_HEAD + ai_person(1, '김갑') + ai_person(2, '이씨', 'F') + ai_person(3, '이씨', 'F') + ai_person(4, '김을')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 @F2@ FAM\n1 HUSB @I4@\n1 WIFE @I3@\n1 CHIL @I1@\n0 TRLR\n')
    assert len(x.read_family('apart.ged', text.encode('utf-8'))['people']) == 4


def test_incomplete_books_the_customer_named():
    # 형이 혼인 뒤 일찍 죽어 형수가 동생과 산 경우, 며느리를 빼서 아버지만 있는 자녀: 그대로 불러옵니다.
    text = (AI_HEAD + ai_person(1, '김갑') + ai_person(2, '김을') + ai_person(3, '김병') + ai_person(4, '이씨', 'F')
            + ai_person(5, '김정') + ai_person(6, '김무')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n0 @F2@ FAM\n1 HUSB @I2@\n1 WIFE @I4@\n'
            + '0 @F3@ FAM\n1 HUSB @I3@\n1 WIFE @I4@\n1 CHIL @I5@\n0 @F4@ FAM\n1 HUSB @I5@\n1 CHIL @I6@\n0 TRLR\n')
    family = x.read_family('book.ged', text.encode('utf-8'))
    assert family['errors'] == [] and len(family['people']) == 6
    assert sorted(family['spouses']) == [['I2', 'I4', 1], ['I3', 'I4', 1]]
    assert ('I5', 'I6') in pairs(family)
    assert not any('빼고' in w or '합쳤' in w for w in family['warnings'])


def test_joining_never_takes_the_wrong_person():
    # 출시 전 점검에서 찾은 경우들: 잘못 합치는 것은 합치지 않는 것보다 나쁩니다.
    def people_of(text):
        return sorted(p['key'] for p in x.read_family('t.ged', (AI_HEAD + text + '0 TRLR\n').encode('utf-8'))['people'])
    # 같은 이름의 아버지와 아들(세 없음)
    assert people_of(ai_person(1, '김철수') + ai_person(2, '이씨', 'F') + ai_person(3, '김철수')
                     + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n') == ['I1', 'I2', 'I3']
    # 이름 없는 사람들
    assert people_of('0 @I1@ INDI\n1 SEX M\n0 @I2@ INDI\n0 @I3@ INDI\n1 SEX M\n0 @I4@ INDI\n1 NAME 홍길동\n'
                     '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n1 CHIL @I4@\n') == ['I1', 'I2', 'I3', 'I4']
    # 같은 이름의 사위와 처남
    assert people_of(ai_person(1, '김아버') + ai_person(2, '박철수') + ai_person(3, '김영희', 'F') + ai_person(4, '박철수')
                     + ai_person(5, '박손자') + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n'
                     + '0 @F2@ FAM\n1 HUSB @I4@\n1 WIFE @I3@\n1 CHIL @I5@\n') == ['I1', 'I2', 'I3', 'I4', 'I5']
    # 두 부인 이씨는 한 사람이 되지 않습니다
    text = (ai_person(0, '김아버') + ai_person(1, '김갑동') + ai_person(2, '이씨', 'F') + ai_person(3, '이씨', 'F')
            + ai_person(5, '김병동') + ai_person(6, '김정동')
            + '0 @F0@ FAM\n1 HUSB @I0@\n1 CHIL @I1@\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I5@\n'
            + '0 @F2@ FAM\n1 HUSB @I1@\n1 WIFE @I3@\n1 CHIL @I6@\n')
    assert {'I2', 'I3'} <= set(people_of(text))
    # 한자 이름의 아버지와 한글 "김씨" 딸은 같은 성입니다
    family = x.read_family('t.ged', (AI_HEAD + '0 @I1@ INDI\n1 NAME 金甲東\n1 SEX M\n' + ai_person(2, '김씨', 'F')
                                     + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n0 TRLR\n').encode('utf-8'))
    assert pairs(family) == [('I1', 'I2')]


def test_a_daughter_cannot_have_another_surname():
    # 아버지가 김씨인데 "박씨"가 자녀로 적혔으면 며느리를 자녀 줄에 넣은 것입니다. 딸 "김씨"는 그대로 둡니다.
    text = (AI_HEAD + ai_person(1, '김갑') + ai_person(2, '박씨', 'F') + ai_person(3, '김씨', 'F')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n0 TRLR\n')
    family = x.read_family('daughter.ged', text.encode('utf-8'))
    assert pairs(family) == [('I1', 'I3')]


def test_a_head_written_on_several_pages():
    # 자녀가 세 쪽에 걸친 가장이 쪽마다 다시 적히고, 부인도 함께 다시 적힌 경우: 한 사람, 한 부인으로 합칩니다.
    text = (AI_HEAD + ai_person(1, '김갑') + ai_person(2, '이씨', 'F') + ai_person(3, '김을') + ai_person(4, '최씨', 'F')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n'
            + ai_person(5, '김을') + ai_person(6, '최씨', 'F') + ai_person(7, '김병') + '0 @F2@ FAM\n1 HUSB @I5@\n1 WIFE @I6@\n1 CHIL @I7@\n'
            + ai_person(8, '김을') + ai_person(9, '최씨', 'F') + ai_person(10, '김정') + '0 @F3@ FAM\n1 HUSB @I8@\n1 WIFE @I9@\n1 CHIL @I10@\n0 TRLR\n')
    family = x.read_family('heads.ged', text.encode('utf-8'))
    assert sorted(p['key'] for p in family['people']) == ['I1', 'I10', 'I2', 'I3', 'I4', 'I7']
    assert ('I3', 'I7') in pairs(family) and ('I3', 'I10') in pairs(family)
    assert sorted(family['spouses']) == [['I1', 'I2', 1], ['I3', 'I4', 1]]


def test_wife_written_as_a_child():
    text = (AI_HEAD + ai_person(1, '김장유') + ai_person(2, '김중손') + ai_person(3, '이씨', 'F')
            + '0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n0 @F2@ FAM\n1 HUSB @I2@\n1 WIFE @I3@\n0 TRLR\n')
    family = x.read_family('wife.ged', text.encode('utf-8'))
    assert pairs(family) == [('I1', 'I2')] and sorted(family['spouses']) == [['I2', 'I3', 1]]
    assert '이씨(I3)' in family['warnings'][0]


def test_generation_written_with_a_word():
    text = (AI_HEAD + ai_person(1, '김갑', extra='1 _GEN 25세\n') + ai_person(2, '김을', extra='1 _GEN 26世\n')
            + ai_person(3, '김정', extra='1 EVEN 28\n2 TYPE 세대\n') + '0 TRLR\n')
    gen = [p['generation'] for p in x.read_family('gen.ged', text.encode('utf-8'))['people']]
    assert gen == [25, 26, 28]


def test_loose_ai_output():
    # 코드 블록 표시(```), 소문자 태그, @ 없는 번호, 가족 기록 없이 사람 쪽에만 적은 관계.
    fenced = '```gedcom\n' + AI_HEAD + ai_person(1, '김갑') + ai_person(2, '김을') + '0 @F1@ fam\n1 husb @I1@\n1 chil @I2@\n```\n'
    bare = AI_HEAD + '0 I1 INDI\n1 NAME 김갑\n0 I2 INDI\n1 NAME 김을\n0 F1 FAM\n1 HUSB I1\n1 CHIL I2\n0 TRLR\n'
    no_fam = AI_HEAD + ai_person(1, '김갑', extra='1 FAMS @F1@\n') + ai_person(2, '김을', extra='1 FAMC @F1@\n') + '0 TRLR\n'
    for text in (fenced, bare, no_fam):
        family = x.read_family('loose.ged', text.encode('utf-8'))
        assert family['errors'] == [] and pairs(family) == [('I1', 'I2')]


def test_tangles_leave_a_sound_family_alone():
    family = x.read_family('Park family.ged', OTHER_PROGRAM.encode('utf-8'))
    by_key = {p['key']: p for p in family['people']}
    assert x.tangles(by_key, family['parents'], family['spouses']) == ([], [])


# 본관은 한자 옆에 한글, 한글 옆에 한자를 괄호로 적고, 다시 불러와도 바뀐 것으로 보지 않습니다.
def test_bongwan_written_with_its_pair():
    assert x.bongwan_cell('金海') == '金海(김해)'
    assert x.bongwan_cell('김해') == '김해(金海)'
    assert x.bongwan_cell('昌寧') == '昌寧(창녕)'
    assert x.bongwan_cell('') == ''
    assert x.bongwan_value('金海(김해)') == '金海'
    assert x.bongwan_value('김해 (金海)') == '김해'
    assert x.same_bongwan('金海', '김해') and x.same_bongwan('金海', '金海(김해)')
    assert not x.same_bongwan('金海', '全州') and not x.same_bongwan('金海', '')


def test_bongwan_in_either_script_comes_back_unchanged(client):
    account(client)
    bid = client.post('/api/books', json={'title': '본관'}).json()['id']
    for name, bon in (('김갑', '金海'), ('김을', '김해')):
        client.post(f'/api/books/{bid}/persons', json={'korean_name': name, 'generation': 1, 'bon_gwan': bon})
    sent = client.get(f'/api/books/{bid}/export', params={'format': 'xlsx'}).content
    cells = {v for row in x.read_xlsx(sent, x.TREE_SHEET, fallback=False) for v in row if isinstance(v, str)}
    assert {'金海(김해)', '김해(金海)'} <= cells
    family = client.post('/api/import/preview', files={'file': ('a.xlsx', sent)}).json()
    plan = client.post(f'/api/books/{bid}/merge/preview', json=body(family)).json()['plan']
    assert plan['changed'] == [] and plan['erased'] == [] and plan['same'] == 2
    assert client.post(f'/api/books/{bid}/merge', json=body(family)).status_code == 200
    kept = {p['korean_name']: p['bon_gwan'] for p in client.get(f'/api/books/{bid}').json()['persons']}
    assert kept == {'김갑': '金海', '김을': '김해'}


# 이름 없이 성에 씨를 붙인 부인도 다른 족보 프로그램에서 성으로 묶이고, 돌아와도 이름이 그대로입니다.
def test_wife_known_by_clan_keeps_her_name_and_gets_a_surname():
    assert x.gedcom_name('崔氏') == ('氏 /崔/', '氏', '崔')
    assert x.gedcom_name('전주최씨') == ('전주최씨', '', '최')
    assert x.gedcom_name('김영조') == ('영조 /김/', '영조', '김')
    for line, name in (('씨 /최/', '최씨'), ('전주최씨 /최/', '전주최씨'), ('全州崔氏 //', '全州崔氏'), ('영조 /김/', '김영조')):
        assert x._name_text({'value': line, 'children': []}) == name


def test_lunar_dates_round_trip():
    """음력 2월 30일은 음력으로만 맞는 날짜이며, GEDCOM으로 내보내고 다시 읽어도 음력이 남습니다."""
    assert x.dated('1920-02-30', 'lunar') and not x.dated('1920-02-30', '')
    assert x.split_cal('1920-03-05(음)') == ('1920-03-05', 'lunar')
    assert x.split_cal('음력 윤달 1920.3.5')[1] == 'leap'
    assert x.sheet_date('1920-03-05', 'lunar').endswith('(음)')
    book = {'title': '시험', 'clan_name': '', 'book_key': 'k1', 'description': '',
            'persons': [{'id': 1, 'korean_name': '김갑', 'hanja_name': '', 'generation': 1, 'gender': '남', 'bon_gwan': '',
                         'birth_date': '1920-02-30', 'birth_cal': 'lunar', 'death_date': '1990-05-01', 'death_cal': 'solar',
                         'note': ''}], 'relations': []}
    person = x.read_family('l.ged', x.gedcom(book).encode('utf-8'))['people'][0]
    assert (person['birth_date'], person['birth_cal'], person['death_cal']) == ('1920-02-30', 'lunar', 'solar')


def test_birth_and_adoptive_fathers_are_not_a_couple():
    """생부와 양부(둘 다 남자, 부부 아님)를 가진 아들을 GEDCOM으로 내보내고 다시 읽어도 두 아버지는 부부가 아닙니다.
    아버지와 어머니는 전처럼 한 가족으로 적혀 부부로 남습니다."""
    def man(i, name, gen, gender='남'):
        return {'id': i, 'korean_name': name, 'hanja_name': '', 'generation': gen, 'gender': gender, 'bon_gwan': '',
                'birth_date': None, 'death_date': None, 'note': ''}
    rel = lambda i, kind, s, t, adopted=0: {'id': i, 'kind': kind, 'source_id': s, 'target_id': t, 'marriage_order': 0, 'adopted': adopted}
    book = {'title': '시험', 'clan_name': '', 'book_key': 'k2', 'description': '',
            'persons': [man(1, '김생부', 1), man(2, '김양부', 1), man(3, '김아들', 2), man(4, '이어머니', 1, '여'),
                        man(5, '김딸', 2, '여')],
            'relations': [rel(1, 'parent', 1, 3), rel(2, 'parent', 2, 3, 1),
                          rel(3, 'parent', 1, 5), rel(4, 'parent', 4, 5), rel(5, 'spouse', 1, 4)]}
    family = x.read_family('a.ged', x.gedcom(book).encode('utf-8'))
    names = {p['key']: p['korean_name'] for p in family['people']}
    couples = {frozenset((names[a], names[b])) for a, b, *_ in family['spouses']}
    assert couples == {frozenset(('김생부', '이어머니'))}
    parents = {(names[p[0]], names[p[1]], bool(p[2]) if len(p) > 2 else False) for p in family['parents']}
    assert parents == {('김생부', '김아들', False), ('김양부', '김아들', True), ('김생부', '김딸', False), ('이어머니', '김딸', False)}


def test_book_style_is_saved_reset_and_carried_by_gedcom(client):
    """족보책에서 드래그해 바꾼 글자 모양: 저장, 인물 수정 뒤 유지, GEDCOM 왕복, 되돌리기."""
    account(client)
    bid = client.post('/api/books', json={'title': '글자 모양', 'clan_name': '金氏', 'volume': '1'}).json()['id']
    pid = client.post(f'/api/books/{bid}/persons', json={'korean_name': '김시험', 'note': '字 仁甫 @가@'}).json()['id']
    style = json.dumps({'h:n': {'t': '字仁甫@가@' + '가' * 600, 'r': [[0, 3, 11, -5, 1]], 'l': 120}}, ensure_ascii=False)
    assert client.put(f'/api/books/{bid}/book-styles', json={'styles': {str(pid): style}}).status_code == 200
    assert client.put(f'/api/books/{bid}/book-styles', json={'styles': {str(pid): 'x'}}).status_code == 400
    assert client.put(f'/api/persons/{pid}', json={'korean_name': '김시험', 'note': '字 仁甫'}).status_code == 200
    book = client.get(f'/api/books/{bid}').json()
    assert book['persons'][0]['book_style'] == style
    family = x.gedcom_family(x.gedcom(book).encode('utf-8'))
    assert json.loads(family['people'][0]['book_style']) == json.loads(style)
    assert client.delete(f'/api/books/{bid}/book-styles').status_code == 200
    person = client.get(f'/api/books/{bid}').json()['persons'][0]
    assert (person['book_style'], person['note']) == ('', '字 仁甫')


def test_reading_of_lu_and_gold_places():
    # 2026-12-22 손님: 간체자 吕도 성씨 여, 金水面 같은 지명의 金은 금(김해·김포처럼 김으로 읽는 지명은 그대로).
    assert x.hangul_of('星山吕氏星州樹村叔派') == '성산여씨성주수촌숙파'
    assert x.hangul_of('星山呂氏') == '성산여씨'
    assert x.hangul_of('墓 金水面平村') == '묘 금수면평촌'
    assert x.hangul_of('金海郡') == '김해군'
    assert x.hangul_of('金浦郡') == '김포군'
    assert x.hangul_of('金海金氏') == '김해김씨'
    assert x.hangul_of('英憲公(金之岱)') == '영헌공(김지대)'
    assert x.hangul_of('金魯錫') == '김노석'
    # 사람 이름은 늘 김(사장님): 이름 칸, 괄호 안, 父·配 뒤.
    assert x.hangul_of('金東里') == '김동리'
    assert x.hangul_of('父 金東里') == '부 김동리'
    assert x.hangul_of('配 金谷里') == '배 김곡리'
    assert x.hangul_of('英憲公(金東里)') == '영헌공(김동리)'
    assert x.hangul_of('居 金谷里') == '거 금곡리'
    assert x.hangul_of('金水面平村') == '금수면평촌'
