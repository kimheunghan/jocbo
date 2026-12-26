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
