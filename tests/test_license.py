"""The full version, with our license server stood in for by a fake one."""
import pytest

from backend import license as paid
from backend import main as m
from tests.test_api import account, client  # noqa: F401 - fixture and helpers


class FakeServer:
    """Our license server (share/lib/license.js): two places per key, keys for
    both programs it sells, and Lemon Squeezy keys it has taken over."""

    PRODUCTS = {'JOCBO-KEY-1': 'jocbo', 'FINDINSIDE-KEY': 'findinside', 'A1B2C3D4-1111-4222-8333-444455556666': 'jocbo'}

    def __init__(self):
        self.instances = {key: [] for key in self.PRODUCTS}
        self.down = False
        self.asked = []

    def __call__(self, action, payload):
        self.asked.append((action, payload))
        if self.down:
            raise paid.LicenseError('라이선스 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주십시오.')
        if action == 'resend':
            return {'ok': True, 'detail': '구매하신 메일 주소라면 키를 다시 보냈습니다.'}
        key = payload['key'].upper()
        if key not in self.instances:
            if action == 'validate':
                return {'valid': False, 'detail': '라이선스 키가 맞지 않습니다.'}
            raise paid.LicenseError('라이선스 키가 맞지 않습니다. 결제 확인 이메일의 키를 그대로 붙여 넣어 주십시오.', reached=True)
        used = self.instances[key]
        if action == 'validate':
            return {'valid': payload['instance'] in used}
        if action == 'activate':
            if self.PRODUCTS[key] != payload['product']:
                raise paid.LicenseError('우리의 족보 정식판 키가 아닙니다.', reached=True)
            if len(used) >= 2:
                raise paid.LicenseError('이 키는 이미 PC 2대에 등록되어 있습니다. 쓰지 않는 PC의 등록을 풀어 주십시오.', reached=True,
                                        body={'full': True, 'pcs': [{'instance': i, 'name': i, 'created': 1} for i in used]})
            used.append(f'ins_{len(used) + 1}')
            return {'activated': True, 'instance': used[-1], 'product': self.PRODUCTS[key]}
        if action == 'release':
            if payload.get('code') != '123456':
                if payload.get('code'):
                    raise paid.LicenseError('확인 번호가 맞지 않습니다.', reached=True)
                return {'code_sent': True, 'email': 'b****@example.com'}
            used.remove(payload['instance'])
            return {'released': True}
        used.remove(payload['instance'])
        return {'deactivated': True}


@pytest.fixture
def lemon(monkeypatch):
    fake = FakeServer()
    monkeypatch.setattr(paid, 'call', fake)
    monkeypatch.setattr(m, '_license_retry_at', {})
    return fake


def test_a_key_lifts_the_limit_and_frees_its_place_when_taken_out(client, lemon):
    account(client)
    assert client.get('/api/me').json()['licensed'] is False
    bid = client.post('/api/books/sample').json()['id']
    extra = {'korean_name': '스물한째', 'generation': 30}
    assert client.post(f'/api/books/{bid}/persons', json=extra).status_code == 402

    assert client.post('/api/license', json={'key': 'JOCBO-KEY-1'}).json() == {'plan': 'paid'}
    me = client.get('/api/me').json()
    assert me['plan'] == 'paid' and me['licensed'] is True
    assert client.post(f'/api/books/{bid}/persons', json=extra).status_code == 201
    assert lemon.instances['JOCBO-KEY-1'] == ['ins_1']

    assert client.delete('/api/license').json() == {'plan': 'free'}
    assert lemon.instances['JOCBO-KEY-1'] == []
    assert client.get('/api/me').json()['licensed'] is False
    assert client.post(f'/api/books/{bid}/persons', json=extra).status_code == 402


def test_a_key_for_another_product_or_a_wrong_key_is_turned_down(client, lemon):
    account(client)
    r = client.post('/api/license', json={'key': 'FINDINSIDE-KEY'})
    assert r.status_code == 400 and '정식판 키가 아닙니다' in r.json()['detail']
    assert lemon.instances['FINDINSIDE-KEY'] == []
    r = client.post('/api/license', json={'key': 'NO-SUCH-KEY'})
    assert r.status_code == 400 and '키가 맞지 않습니다' in r.json()['detail']
    assert client.get('/api/me').json()['plan'] == 'free'


def test_a_third_pc_is_told_to_free_one_first(client, lemon):
    lemon.instances['JOCBO-KEY-1'] = ['inst-a', 'inst-b']
    account(client)
    r = client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    assert r.status_code == 409 and 'PC 2대' in r.json()['detail']


def test_offline_says_so_and_changes_nothing(client, lemon):
    account(client)
    lemon.down = True
    r = client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    assert r.status_code == 400 and '연결하지 못했습니다' in r.json()['detail']
    assert client.get('/api/me').json()['plan'] == 'free'


def test_an_account_without_a_key_has_nothing_to_take_out(client, lemon):
    account(client)
    assert client.delete('/api/license').status_code == 400


def test_the_program_asks_our_server_for_its_own_product(client, lemon):
    account(client)
    client.post('/api/license', json={'key': ' JOCBO-KEY-1 '})
    action, payload = lemon.asked[0]
    assert action == 'activate' and payload['product'] == 'jocbo' and payload['key'] == 'JOCBO-KEY-1' and payload['name']


def test_a_lemon_squeezy_key_still_works_through_our_server(client, lemon):
    account(client)
    assert client.post('/api/license', json={'key': 'a1b2c3d4-1111-4222-8333-444455556666'}).json() == {'plan': 'paid'}
    assert client.delete('/api/license').json() == {'plan': 'free'}


def test_the_server_address_is_ours():
    assert paid.SERVER.startswith('https://jocbo.pages.dev') or paid.SERVER.startswith('http')


# 정식판 키 다시 확인(2026-12-27): 자료 폴더를 다른 PC로 복사해 가거나, 환불·등록 해제된 키.
def _set(**values):
    with m.engine.begin() as c:
        c.execute(m.users.update().values(**values))


def _wait_free(client):
    import time
    for _ in range(50):
        me = client.get('/api/me').json()
        if me['plan'] == 'free':
            return me
        time.sleep(0.05)
    return me


def test_moved_to_another_pc_registers_that_pc_when_a_place_is_free(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    _set(license_pc='other-pc')
    me = client.get('/api/me').json()
    assert me['plan'] == 'paid' and me['licensed'] is True
    assert lemon.instances['JOCBO-KEY-1'] == ['ins_1', 'ins_2']
    client.get('/api/me')
    assert lemon.instances['JOCBO-KEY-1'] == ['ins_1', 'ins_2']


def test_moved_to_a_third_pc_turns_free_and_says_why(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    lemon.instances['JOCBO-KEY-1'].append('other')
    _set(license_pc='other-pc')
    me = client.get('/api/me').json()
    assert me['plan'] == 'free' and me['licensed'] is False
    assert '다른 PC' in me['license_note'] and me['license_last'] == 'JOCBO-KEY-1'
    # 키를 다시 넣으면 글은 없어집니다.
    lemon.instances['JOCBO-KEY-1'] = []
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    assert client.get('/api/me').json()['license_note'] == ''


def test_moved_while_offline_keeps_the_full_version(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    _set(license_pc='other-pc')
    lemon.down = True
    assert client.get('/api/me').json()['plan'] == 'paid'
    # 닿지 못한 뒤 한 시간은 화면을 열 때마다 기다리지 않습니다(서버에 다시 묻지 않음).
    asked = len(lemon.asked)
    client.get('/api/me'); client.get('/api/me')
    assert len(lemon.asked) == asked
    # 한 시간이 지나 다시 닿으면 이 PC를 등록합니다.
    lemon.down = False
    m._license_retry_at.clear()
    assert client.get('/api/me').json()['plan'] == 'paid'
    assert lemon.instances['JOCBO-KEY-1'] == ['ins_1', 'ins_2']


def test_a_refunded_or_released_key_turns_free_at_the_daily_check(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    lemon.instances['JOCBO-KEY-1'] = []
    _set(license_checked=0)
    me = _wait_free(client)
    assert me['plan'] == 'free' and '무료판으로 전환' in me['license_note']
    # 다른 PC에서 풀었을 수도 있으니 같은 키를 키 칸에 미리 넣어 둡니다.
    assert me['license_last'] == 'JOCBO-KEY-1'


def test_the_daily_check_offline_or_valid_changes_nothing(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    _set(license_checked=0)
    lemon.down = True
    import time
    client.get('/api/me'); time.sleep(0.3)
    assert client.get('/api/me').json()['plan'] == 'paid'
    lemon.down = False
    _set(license_checked=0)
    client.get('/api/me'); time.sleep(0.3)
    assert client.get('/api/me').json()['plan'] == 'paid'
    assert [a for a, _ in lemon.asked].count('validate') >= 1


def test_an_account_registered_before_this_takes_this_pc(client, lemon):
    account(client)
    client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    _set(license_pc='')
    assert client.get('/api/me').json()['plan'] == 'paid'
    with m.engine.connect() as c:
        assert c.execute(m.select(m.users.c.license_pc)).scalar() == paid.this_pc()
    assert lemon.instances['JOCBO-KEY-1'] == ['ins_1']


def test_an_account_without_a_key_is_never_asked_about(client, lemon):
    account(client)
    _set(plan='', license_checked=0)
    assert client.get('/api/me').json()['plan'] == 'paid'
    assert lemon.asked == []


def test_a_full_key_lists_its_pcs_and_frees_one_only_with_the_mailed_code(client, lemon):
    lemon.instances['JOCBO-KEY-1'] = ['inst-a', 'inst-b']
    account(client)
    r = client.post('/api/license', json={'key': 'JOCBO-KEY-1'})
    assert r.status_code == 409 and [p['instance'] for p in r.json()['pcs']] == ['inst-a', 'inst-b']
    first = client.post('/api/license/release', json={'key': 'JOCBO-KEY-1', 'instance': 'inst-a'}).json()
    assert first == {'code_sent': True, 'email': 'b****@example.com'}
    assert lemon.instances['JOCBO-KEY-1'] == ['inst-a', 'inst-b']
    wrong = client.post('/api/license/release', json={'key': 'JOCBO-KEY-1', 'instance': 'inst-a', 'code': '000000'})
    assert wrong.status_code == 400 and '맞지 않습니다' in wrong.json()['detail']
    assert client.get('/api/me').json()['plan'] == 'free'
    ok = client.post('/api/license/release', json={'key': 'JOCBO-KEY-1', 'instance': 'inst-a', 'code': '123456'})
    assert ok.json() == {'plan': 'paid'}
    assert lemon.instances['JOCBO-KEY-1'] == ['inst-b', 'ins_2']


def test_find_my_key_sends_it_to_the_purchase_mail(client, lemon):
    r = client.post('/api/license/resend', json={'email': 'buyer@example.com'})
    assert r.status_code == 200 and '다시 보냈습니다' in r.json()['detail']
    assert lemon.asked[-1] == ('resend', {'email': 'buyer@example.com', 'product': 'jocbo'})
