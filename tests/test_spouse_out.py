"""배우자에게서 떨어진 사람 표시: DB 관계 기록에 남고, 다시 이으면 거두고, 사람을 지우면 함께 지워지고, 파일로 나갔다 돌아옵니다."""
from backend import exchange as x
from backend import share
from tests.test_api import account, book, client  # noqa: F401  (client는 pytest 준비물)


def setup(client):
    account(client)
    bid = book(client)

    def add(name, gender='남'):
        answer = client.post(f'/api/books/{bid}/persons', json={'korean_name': name, 'generation': 1, 'gender': gender})
        assert answer.status_code == 201
        return answer.json()['id']

    husband, wife, other = add('남편'), add('부인', '여'), add('다른 사람')
    rid = client.post('/api/relations', json={'source_id': husband, 'target_id': wife, 'kind': 'spouse'}).json()['id']
    return bid, husband, wife, other, rid


def out_of(client, bid):
    return client.get(f'/api/books/{bid}').json()['spouse_out']


def mark(client, pid, on, reason='spouse_cut', other=None):
    answer = client.post(f'/api/persons/{pid}/spouse-out', json={'on': on, 'reason': reason, 'other_id': other})
    assert answer.status_code == 200, answer.text
    return answer.json()['spouse_out']


def test_cut_join_and_log(client):
    from backend import main
    bid, husband, wife, other, rid = setup(client)
    assert out_of(client, bid) == []
    client.delete(f'/api/relations/{rid}')
    assert mark(client, wife, True, 'spouse_cut', husband) == [wife]
    # 같은 표시를 다시 보내도 기록이 늘지 않습니다.
    mark(client, wife, True)
    assert out_of(client, bid) == [wife]
    # 어느 창에서든 배우자로 다시 이으면 표시가 거둬집니다.
    assert client.post('/api/relations', json={'source_id': wife, 'target_id': husband, 'kind': 'spouse'}).status_code == 201
    assert out_of(client, bid) == []
    with main.engine.connect() as c:
        rows = [(r.person_id, r.action, r.reason, r.other_id) for r in c.execute(main.select(main.relation_log).order_by(main.relation_log.c.id))]
    assert rows == [(wife, 'out', 'spouse_cut', husband), (wife, 'back', 'spouse_join', husband)]
    # 남의 족보 사람에게는 쓸 수 없고, 정해진 까닭만 받습니다.
    assert client.post('/api/persons/999999/spouse-out', json={'on': True}).status_code == 404
    assert client.post(f'/api/persons/{other}/spouse-out', json={'on': True, 'reason': 'x'}).status_code == 422


def test_deleting_the_person_drops_the_log(client):
    from backend import main
    bid, husband, wife, other, rid = setup(client)
    client.delete(f'/api/relations/{rid}')
    mark(client, wife, True)
    assert client.delete(f'/api/persons/{wife}').status_code == 200
    assert out_of(client, bid) == []
    with main.engine.connect() as c:
        assert c.execute(main.select(main.relation_log).where(main.relation_log.c.person_id == wife)).first() is None
    # 족보를 지워도 남지 않습니다.
    mark(client, other, True, 'migrate')
    assert client.delete(f'/api/books/{bid}').status_code == 200
    with main.engine.connect() as c:
        assert c.execute(main.select(main.relation_log).where(main.relation_log.c.book_id == bid)).first() is None


def test_files_carry_the_mark(client):
    bid, husband, wife, other, rid = setup(client)
    client.delete(f'/api/relations/{rid}')
    mark(client, wife, True)
    ours = client.get(f'/api/books/{bid}').json()
    assert 'spouse_out' not in share.snapshot(ours)
    for name, data in (('a.ged', x.gedcom(ours).encode('utf-8')), ('a.xlsx', x.tree_xlsx(ours))):
        read = x.read_family(name, data)
        assert {p['korean_name'] for p in read['people'] if p['spouse_out']} == {'부인'}, name
        # 새 족보로 불러오면 그 사람에게 표시가 따라옵니다.
        answer = client.post('/api/books/import', json={'book': {**read['book'], 'title': '불러옴'}, 'people': read['people'],
                                                        'parents': read['parents'], 'spouses': read['spouses']})
        assert answer.status_code == 201, answer.text
        new = client.get(f"/api/books/{answer.json()['id']}").json()
        names = {p['id']: p['korean_name'] for p in new['persons']}
        assert [names[i] for i in new['spouse_out']] == ['부인'], name
    # 다른 프로그램 파일처럼 표시가 없으면 아무도 표시되지 않습니다.
    assert '_SPOUSEOUT' not in x.gedcom({**ours, 'spouse_out': []})


def test_missing_parent_lines_are_filled_once(client):
    """부부가 서로 배우자 한 분뿐이면 아버지에게만 이어진 자녀를 어머니에게도 잇습니다. 부인이 둘이면 넣지 않습니다."""
    from backend import main
    account(client)
    bid = book(client)

    def add(name, gender='남', generation=1):
        return client.post(f'/api/books/{bid}/persons', json={'korean_name': name, 'generation': generation, 'gender': gender}).json()['id']

    def link(a, b, kind='parent'):
        assert client.post('/api/relations', json={'source_id': a, 'target_id': b, 'kind': kind}).status_code == 201

    father, mother = add('김상석', generation=29), add('최삼순', '여', 29)
    link(father, mother, 'spouse')
    kids = [add(n, generation=30) for n in ('김기환', '김경환')]
    both = add('김종환', generation=30)
    for k in kids:
        link(father, k)
    link(father, both)
    link(mother, both)
    # 부인이 둘인 사람의 자녀는 누구의 자녀인지 모르므로 그대로 둡니다.
    two, w1, w2 = add('둘', generation=29), add('갑', '여', 29), add('을', '여', 29)
    link(two, w1, 'spouse')
    link(two, w2, 'spouse')
    unknown = add('누구', generation=30)
    link(two, unknown)
    # 이 족보를 처음 연 것처럼 되돌립니다.
    with main.engine.begin() as c:
        c.execute(main.books.update().where(main.books.c.id == bid).values(parents_filled=0))
    got = client.get(f'/api/books/{bid}').json()
    parents_of = lambda kid: {r['source_id'] for r in got['relations'] if r['kind'] == 'parent' and r['target_id'] == kid}
    assert all(parents_of(k) == {father, mother} for k in kids)
    assert parents_of(both) == {father, mother}
    assert parents_of(unknown) == {two}
    with main.engine.connect() as c:
        log = [(r.person_id, r.other_id, r.action, r.reason) for r in c.execute(main.select(main.relation_log).where(main.relation_log.c.book_id == bid))]
    assert sorted(log) == sorted((k, mother, 'parent_add', 'fill_parent') for k in kids)
    assert got['spouse_out'] == []
    # 한 번만: 다시 열면 아버지에게만 이은 새 자녀는 그대로 둡니다(화면 규칙이 보여 줌).
    late = add('김순희', '여', 30)
    link(father, late)
    again = client.get(f'/api/books/{bid}').json()
    assert {r['source_id'] for r in again['relations'] if r['kind'] == 'parent' and r['target_id'] == late} == {father}
