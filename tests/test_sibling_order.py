"""가계도에서 바꾼 형제 순서: 저장, 막아야 할 것, 파일로 나갔다 돌아오기, 바꾸지 않은 족보는 그대로."""
from backend import exchange as x
from backend import share
from tests.test_api import account, book, client  # noqa: F401  (client는 pytest 준비물)


def family(client):
    account(client)
    bid = book(client)

    def add(name, gender='남', birth=''):
        answer = client.post(f'/api/books/{bid}/persons', json={'korean_name': name, 'generation': 1, 'gender': gender, 'birth_date': birth})
        assert answer.status_code == 201
        return answer.json()['id']

    def link(a, b, kind='parent'):
        answer = client.post('/api/relations', json={'source_id': a, 'target_id': b, 'kind': kind})
        assert answer.status_code == 201, answer.text

    ids = {'부': add('부'), '모': add('이씨', '여')}
    link(ids['부'], ids['모'], 'spouse')
    for name, gender, birth in (('장남', '남', '1950-01-01'), ('차남', '남', '1952-01-01'), ('삼남', '남', '1954-01-01'), ('장녀', '여', '1940-01-01')):
        ids[name] = add(name, gender, birth)
        link(ids['부'], ids[name])
    ids['남'] = add('남')
    return bid, ids


def order_of(client, bid):
    return {p['korean_name']: p['sibling_order'] for p in client.get(f'/api/books/{bid}').json()['persons']}


def put(client, bid, orders):
    return client.put(f'/api/books/{bid}/sibling-order', json={'orders': orders})


def kids_in_rows(book_):
    names = {p['id']: p['korean_name'] for p in book_['persons']}
    found = [names[row['pid']] for row in x.lay_out(book_)[0]]
    return [name for name in found if name in ('장남', '차남', '삼남', '장녀')]


def test_save_undo_and_refuse(client):
    bid, ids = family(client)
    assert put(client, bid, {ids['장녀']: 1, ids['장남']: 2, ids['삼남']: 3, ids['차남']: 4}).status_code == 200
    assert order_of(client, bid) == {'부': 0, '이씨': 0, '장남': 2, '차남': 4, '삼남': 3, '장녀': 1, '남': 0}
    assert put(client, bid, {ids['장남']: 1, ids['남']: 2}).status_code == 400
    assert put(client, bid, {ids['장남']: 1, ids['부']: 2}).status_code == 400
    assert put(client, bid, {ids['장남']: -1, ids['차남']: 2}).status_code == 400
    assert put(client, bid, {}).status_code == 422
    assert order_of(client, bid)['장남'] == 2
    # 처음 순서로
    assert put(client, bid, {ids[k]: 0 for k in ('장남', '차남', '삼남', '장녀')}).status_code == 200
    assert not any(order_of(client, bid).values())


def test_a_sibling_with_only_the_mother_is_in_the_same_house(client):
    bid, ids = family(client)
    child = client.post(f'/api/books/{bid}/persons', json={'korean_name': '막내', 'generation': 1}).json()['id']
    client.post('/api/relations', json={'source_id': ids['모'], 'target_id': child, 'kind': 'parent'})
    assert put(client, bid, {child: 1, ids['장남']: 2}).status_code == 200


def test_another_account_cannot(client):
    bid, ids = family(client)
    account(client)
    assert put(client, bid, {ids['장남']: 2, ids['차남']: 1}).status_code == 404


def test_unlinking_a_parent_forgets_the_order(client):
    bid, ids = family(client)
    put(client, bid, {ids['장남']: 2, ids['차남']: 1, ids['삼남']: 3, ids['장녀']: 4})
    link = next(r for r in client.get(f'/api/books/{bid}').json()['relations'] if r['kind'] == 'parent' and r['target_id'] == ids['장남'])
    assert client.delete(f"/api/relations/{link['id']}").status_code == 200
    assert order_of(client, bid)['장남'] == 0 and order_of(client, bid)['차남'] == 1


def test_files_carry_the_order(client):
    bid, ids = family(client)
    ours = client.get(f'/api/books/{bid}').json()
    assert kids_in_rows(ours) == ['장남', '차남', '삼남', '장녀']
    assert '_SIBORDER' not in x.gedcom(ours)
    assert all('sibling_order' not in p for p in share.snapshot(ours)['persons'])
    put(client, bid, {ids['장녀']: 1, ids['장남']: 2, ids['삼남']: 3, ids['차남']: 4})
    ours = client.get(f'/api/books/{bid}').json()
    assert kids_in_rows(ours) == ['장녀', '장남', '삼남', '차남']
    assert {p['korean_name']: p['sibling_order'] for p in share.snapshot(ours)['persons'] if 'sibling_order' in p} == {'장녀': 1, '장남': 2, '삼남': 3, '차남': 4}
    want = {p['korean_name']: p['sibling_order'] for p in ours['persons']}
    for name, data in (('a.ged', x.gedcom(ours).encode('utf-8')), ('a.xlsx', x.tree_xlsx(ours))):
        read = x.read_family(name, data)
        assert {p['korean_name']: p['sibling_order'] for p in read['people']} == want, name
    # 다른 프로그램은 자녀를 적은 차례로 읽습니다.
    text = x.gedcom(ours)
    kids = [line.split()[2] for line in text.splitlines() if ' CHIL ' in line]
    names, current = {}, None
    for line in text.splitlines():
        if line.startswith('0 ') and line.endswith('INDI'):
            current = line.split()[1]
        elif line.startswith('1 NAME') and current not in names:
            names[current] = line
    assert [next(n for n in ('장남', '차남', '삼남', '장녀') if all(letter in names[k] for letter in n)) for k in kids] == ['장녀', '장남', '삼남', '차남']


def test_added_later_stands_after_its_elder():
    def p(pid, birth, order=0):
        return {'id': pid, 'gender': '남', 'birth_date': birth, 'sibling_order': order}
    people = [p(1, '1920'), p(2, '1950', 3), p(3, '1952', 1), p(4, '1954', 2), p(5, '1953')]
    parents = {1: [], 2: [1], 3: [1], 4: [1], 5: [1]}
    stands = x.sibling_stands(people, parents, {}, {})
    by_id = {one['id']: one for one in people}
    assert sorted(stands, key=lambda i: x.sibling_rule(by_id[stands[i]])) == [3, 5, 4, 2]
    # 한 사람만 번호가 있으면(남은 번호) 처음 순서 그대로입니다.
    assert x.sibling_stands([p(1, '1920'), p(2, '1950', 1), p(3, '1940')], {1: [], 2: [1], 3: [1]}, {}, {}) == {}
