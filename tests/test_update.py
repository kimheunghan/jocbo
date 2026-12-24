"""설치 파일판의 새 판 알림과 설치 파일 받기(backend/update.py)."""
import hashlib
import json

import pytest

from backend import update
from test_api import client  # noqa: F401  (fixture)

SETUP = b'fake installer bytes'
GOOD = {'version': '2026.11.12', 'url': 'https://jocbo.pages.dev/download/store-v2026.11.12/jocbo-setup.exe',
        'sha256': hashlib.sha256(SETUP).hexdigest(), 'notes': '바뀐 점'}


@pytest.fixture
def exe(tmp_path, monkeypatch):
    """판 번호 2026.11.11 인 설치 파일판처럼 꾸밉니다. 홈페이지 대신 GOOD 을 돌려줍니다."""
    (tmp_path / 'app').mkdir()
    (tmp_path / 'app' / 'version.txt').write_text('2026.11.11\n', encoding='utf-8')
    monkeypatch.setattr(update, 'ROOT', tmp_path / 'app')
    monkeypatch.setenv('JOCBO_CHANNEL', 'exe')
    monkeypatch.setenv('JOCBO_DATA_DIR', str(tmp_path))
    monkeypatch.setattr(update, 'pending', None)
    calls = []

    def fetch():
        calls.append(1)
        return dict(GOOD)
    monkeypatch.setattr(update, 'fetch', fetch)
    return calls


def test_versions_compare_by_number():
    assert update.newer('2026.11.12', '2026.11.11')
    assert update.newer('2026.12.1', '2026.11.30')
    assert not update.newer('2026.11.11', '2026.11.11')
    assert not update.newer('2026.11.9', '2026.11.11')
    assert not update.newer('nonsense', '2026.11.11')


def test_a_newer_version_is_offered_once_a_day(exe):
    assert update.available(now=1000)['version'] == '2026.11.12'
    assert update.available(now=1000 + 3600)['version'] == '2026.11.12'
    assert len(exe) == 1  # 하루 안에는 홈페이지에 다시 묻지 않습니다.
    update.available(now=1000 + update.ONE_DAY)
    assert len(exe) == 2


def test_later_waits_a_day(exe):
    update.later(now=1000)
    assert update.available(now=1000 + 60) is None
    assert update.available(now=1000 + update.ONE_DAY) is not None


def test_development_runs_never_ask(exe, monkeypatch):
    monkeypatch.setenv('JOCBO_CHANNEL', '')
    assert update.available(now=1000) is None
    assert exe == []


def test_store_does_not_take_the_installer_version(exe, monkeypatch):
    # Store 판은 홈페이지의 설치 파일판 version 이 아니라 store_version 만 봅니다. 그것이 없으면 Store 에 묻습니다.
    monkeypatch.setenv('JOCBO_CHANNEL', 'store')
    monkeypatch.setattr(update, '_store_updates', lambda: (None, []))
    assert update.available(now=1000) is None
    assert exe == [1]


def test_store_asks_the_homepage_first(exe, monkeypatch):
    # Store 에 물으면 26초~10분 걸려 창이 늦게 떴습니다(2026-12-16 사장님). 홈페이지의 store_version 이
    # 새 판이면 Store 에 묻지 않고 바로 알립니다.
    monkeypatch.setenv('JOCBO_CHANNEL', 'store')
    asked = []
    monkeypatch.setattr(update, '_store_updates', lambda: asked.append(1) or (None, []))
    site = dict(GOOD, store_version='2026.11.12', store_notes='Store 판 바뀐 점')
    monkeypatch.setattr(update, 'fetch', lambda: dict(site))
    assert update.available() == {'version': '2026.11.12', 'notes': 'Store 판 바뀐 점'}
    assert asked == []
    # 홈페이지 번호가 지금 판과 같으면(아직 올리지 않았으면) 전처럼 Store 에 묻습니다.
    site['store_version'] = '2026.11.11'
    assert update.available() is None and asked == [1]

    def offline():
        raise OSError('no network')
    monkeypatch.setattr(update, 'fetch', offline)
    monkeypatch.setattr(update, '_store_updates', lambda: (None, [object()]))
    assert update.available() == {'version': '', 'notes': ''}  # 홈페이지에 닿지 못하면 Store 에 묻습니다.


@pytest.mark.parametrize('change', [
    {'version': '2026.11.11'},                                   # 같은 판
    {'version': '2026.11.10'},                                   # 옛 판
    {'url': 'https://example.com/jocbo-setup.exe'},              # 우리 주소가 아님
    {'url': 'http://jocbo.pages.dev/download/x/jocbo-setup.exe'},  # https 아님
    {'sha256': 'abc'},                                           # 확인값이 이상함
])
def test_doubtful_information_is_not_offered(exe, monkeypatch, change):
    monkeypatch.setattr(update, 'fetch', lambda: {**GOOD, **change})
    assert update.available(now=1000) is None


def test_no_internet_is_quiet(exe, monkeypatch):
    def fail():
        raise OSError('offline')
    monkeypatch.setattr(update, 'fetch', fail)
    assert update.available(now=1000) is None


class Response:
    def __init__(self, data):
        self.data = data

    def read(self, size=-1):
        chunk, self.data = (self.data, b'') if size < 0 else (self.data[:size], self.data[size:])
        return chunk

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_download_checks_the_file(exe, monkeypatch, tmp_path):
    monkeypatch.setattr(update.urllib.request, 'urlopen', lambda *a, **k: Response(SETUP))
    path = update.download(dict(GOOD))
    assert path.read_bytes() == SETUP and update.pending == path


def test_a_wrong_file_is_thrown_away(exe, monkeypatch, tmp_path):
    monkeypatch.setattr(update.time, 'sleep', lambda s: None)
    calls = []
    monkeypatch.setattr(update.urllib.request, 'urlopen', lambda *a, **k: calls.append(1) or Response(b'something else'))
    with pytest.raises(update.UpdateError) as error:
        update.download(dict(GOOD))
    # 세 번 받아 보고도 맞지 않으면, 손님이 이해할 수 있는 말로 알립니다.
    assert len(calls) == 3
    assert str(error.value) == update.RETRY_MESSAGE
    assert update.pending is None
    assert list((tmp_path / 'update').glob('*.exe')) == []


def test_a_stale_file_is_fetched_again(exe, monkeypatch, tmp_path):
    # 새 버전을 막 올린 직후 캐시가 예전 파일을 주더라도, 다시 받아 맞으면 그대로 설치합니다.
    monkeypatch.setattr(update.time, 'sleep', lambda s: None)
    answers = [b'old file', SETUP]
    monkeypatch.setattr(update.urllib.request, 'urlopen', lambda *a, **k: Response(answers.pop(0)))
    path = update.download(dict(GOOD))
    assert path.read_bytes() == SETUP and update.pending == path


def test_api_reports_version_and_new_version(client, exe):
    assert client.get('/api/app').json() == {'version': '2026.11.11', 'channel': 'exe'}
    body = client.get('/api/update').json()
    assert body['available'] and body['version'] == '2026.11.12'
    assert client.post('/api/update/later', json={}).status_code == 200
    assert client.get('/api/update').json()['available'] is False
    assert json.loads(update._state_file().read_text(encoding='utf-8'))['later'] > 0


def test_install_needs_a_json_body(client, exe):
    # 다른 사이트가 이 PC 의 서버로 보내는 폼 요청은 받지 않습니다.
    assert client.post('/api/update/install', data='x', headers={'Content-Type': 'text/plain'}).status_code == 422


def test_store_asks_the_store_every_time_it_opens(exe, monkeypatch):
    # Store 판은 앱을 열 때마다 Store 에 묻습니다. [나중에]를 눌러도 다음에 열면 다시 묻습니다.
    monkeypatch.setenv('JOCBO_CHANNEL', 'store')
    asked = []
    monkeypatch.setattr(update, '_store_updates', lambda: asked.append(1) or (None, [object()]))
    update.later(now=1000)
    assert update.available(now=1000 + 60) == {'version': '', 'notes': ''}
    assert update.available(now=1000 + 120) == {'version': '', 'notes': ''}
    assert len(asked) == 2 and len(exe) == 2


def test_store_answers_without_reading_a_version(exe, monkeypatch):
    # Store 가 넘겨주는 package 는 지금 설치된 것이라 그 번호를 읽지 않습니다(2026.11.12 오류 원인).
    monkeypatch.setenv('JOCBO_CHANNEL', 'store')
    monkeypatch.setattr(update, '_store_updates', lambda: (None, [object()]))
    assert update.available() == {'version': '', 'notes': ''}
    monkeypatch.setattr(update, '_store_updates', lambda: (None, []))
    assert update.available() is None

    def no_store():
        raise OSError('no store')
    monkeypatch.setattr(update, '_store_updates', no_store)
    assert update.available() is None  # 둘 다 안 되면 조용히 넘어갑니다.


def test_store_reports_an_update_without_reading_its_version(exe, monkeypatch):
    class Update:
        # Store 가 주는 것은 지금 설치된 패키지입니다. 읽으면 오류가 나도록 해, 판 번호를
        # 읽지 않는 것을 확인합니다(2026.11.12 Store 판에서 이 때문에 창이 뜨지 않았습니다).
        @property
        def package(self):
            raise ModuleNotFoundError('winrt.windows.applicationmodel')
    monkeypatch.setattr(update, '_store_updates', lambda: (None, [Update()]))
    assert update.store_available() == {'version': '', 'notes': ''}


def test_store_install_goes_through_the_store(client, exe, monkeypatch):
    monkeypatch.setenv('JOCBO_CHANNEL', 'store')
    called = []
    monkeypatch.setattr(update, 'store_install', lambda: called.append(1) or 3)
    assert client.post('/api/update/install', json={}).json() == {'version': '', 'store': True, 'opened': False}
    assert called == [1] and update.pending is None  # 설치 파일을 받지 않습니다.
    # Store 가 바로 설치하지 못하면 Store 화면을 열었다고 알립니다.
    monkeypatch.setattr(update, 'store_install', lambda: None)
    assert client.post('/api/update/install', json={}).json() == {'version': '', 'store': True, 'opened': True}
    # 홈페이지는 새 판을 알렸지만 Store 가 아직 내려 주지 않으면, Store 화면을 열지 않고 그렇다고 알립니다.
    monkeypatch.setattr(update, 'store_install', lambda: update.NOT_YET)
    assert client.post('/api/update/install', json={}).json() == {'version': '', 'store': True, 'opened': False, 'notyet': True}


def test_progress_is_reported(client, exe, monkeypatch):
    # [지금 업데이트] 뒤 화면이 읽는 진행 상황: 처음엔 비어 있고, 받는 동안 단계와 진행률이 바뀝니다.
    update.set_progress('')
    assert client.get('/api/update/progress').json() == {'stage': '', 'percent': None}
    update.set_progress('download', 45.7)
    assert client.get('/api/update/progress').json() == {'stage': 'download', 'percent': 45}
    update.set_progress('download', 130)
    assert update.progress['percent'] == 100
    update.set_progress('store')
    assert update.progress == {'stage': 'store', 'percent': None}


def test_store_progress_comes_one_status_at_a_time(monkeypatch):
    # Store 는 진행 상황을 목록이 아니라 한 건씩 넘겨줍니다(2026-12-09 집 PC에서 확인).
    monkeypatch.setattr(update, 'progress', {'stage': '', 'percent': None})

    class Status:
        package_download_progress = 0.4
    update.report_store_progress(Status())
    assert update.progress == {'stage': 'store', 'percent': 40}
    Status.package_download_progress = 0.9
    update.report_store_progress([Status()])
    assert update.progress == {'stage': 'install', 'percent': 90}


def test_relaunch_waits_for_this_app_and_shows_no_second_window():
    # 다시 열기 작업은 이 앱의 서버(pid)가 실제로 꺼진 뒤에만 움직이고, 따로 안내 창을 띄우지
    # 않습니다(앱 창이 안내함). 진행 창을 가리거나 창이 둘이 되던 문제(2026-12-09).
    script = update.relaunch_script('Fam_x', '2026.12.2.0', 4321)
    assert '$appPid=4321' in script and 'Get-Process -Id $appPid' in script
    assert 'Windows.Forms' not in script and 'Get-Process pythonw' not in script
    assert 'shell:AppsFolder\\$pfn!Jocbo' in script and '/Delete /TN' in script
