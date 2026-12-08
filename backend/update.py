"""설치 파일판(exe)의 새 판 알림과 설치 파일 받기.

홈페이지의 최신 판 정보(latest.json)를 하루에 한 번 읽어, 지금 판보다 새 버전이 있으면
화면에 알립니다. [지금 업데이트]를 누르면 설치 파일을 받아 확인값(SHA-256)을 맞춰 보고,
맞으면 실행기(desktop/launcher.py)가 프로그램을 닫은 뒤 설치합니다.

Store 판은 Store 가 업데이트하므로 묻지 않습니다. 개발 중 실행(start.bat)과 공유 서버도
판 번호가 없으므로 묻지 않습니다.

latest.json 형식(FindInside 와 같음):
    {"version": "2026.11.11", "url": "https://jocbo.pages.dev/download/store-v2026.11.11/jocbo-setup.exe",
     "sha256": "64자리 확인값", "notes": "바뀐 점 한두 줄"}
"""
import hashlib
import json
import os
import re
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LATEST_URL = os.getenv('JOCBO_LATEST_URL', 'https://jocbo.pages.dev/latest.json')
# 설치 파일은 이 주소에서만 받습니다.
ALLOWED = tuple(os.getenv('JOCBO_DOWNLOAD_PREFIX', 'https://jocbo.pages.dev/download/').split())
ONE_DAY = 24 * 60 * 60

# 받아서 확인을 마친 설치 파일. 실행기가 이것을 보고 프로그램을 닫은 뒤 설치합니다.
pending = None

# 업데이트 진행 상황. 화면이 [지금 업데이트] 뒤에 0.5초마다 읽어 진행 창에 보여 줍니다.
# stage: 'download'(설치 파일 받는 중), 'check'(확인값 맞춰 보는 중), 'store'(Store 에서 받는 중),
# 'install'(Store 가 설치하는 중). percent 는 알 수 있을 때만 0~100, 모르면 None.
progress = {'stage': '', 'percent': None}


def set_progress(stage, percent=None):
    progress.update(stage=stage, percent=None if percent is None else max(0, min(100, int(percent))))


def version():
    """이 프로그램의 판 번호. 빌드할 때 version.txt 에 적습니다(desktop/build.py)."""
    try:
        return (ROOT / 'version.txt').read_text(encoding='utf-8').strip()
    except OSError:
        return ''


def channel():
    """실행기가 알려 주는 판 종류: 'exe'(설치 파일판), 'store'(Store 판), ''(그 밖)."""
    return os.getenv('JOCBO_CHANNEL', '')


def parse(text):
    return tuple(int(part) for part in text.split('.')) if re.fullmatch(r'\d+(\.\d+){0,3}', text or '') else None


def newer(candidate, current):
    a, b = parse(candidate), parse(current)
    return bool(a and b and a > b)


def _state_file():
    folder = os.getenv('JOCBO_DATA_DIR')
    return Path(folder) / 'update.json' if folder else None


def _load():
    path = _state_file()
    try:
        return json.loads(path.read_text(encoding='utf-8')) if path else {}
    except (OSError, ValueError):
        return {}


def _save(state):
    path = _state_file()
    if path:
        try:
            path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
        except OSError:
            pass


def valid(info, current):
    """믿고 받을 수 있는 정보인가: 더 새 판, 허용한 주소, 64자리 확인값."""
    return (isinstance(info, dict) and newer(str(info.get('version', '')), current)
            and str(info.get('url', '')).startswith(ALLOWED)
            and re.fullmatch(r'[0-9a-fA-F]{64}', str(info.get('sha256', ''))) is not None)


def fetch():
    request = urllib.request.Request(LATEST_URL, headers={'User-Agent': 'jocbo-desktop/1.0', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.loads(response.read(65536))


def _store_updates():
    """Store 판: Microsoft Store 에 이 앱의 새 버전을 묻습니다. (StoreContext, 업데이트 목록)."""
    import asyncio
    from winrt.windows.services.store import StoreContext

    async def ask():
        context = StoreContext.get_default()
        return context, list(await context.get_app_and_optional_store_package_updates_async())
    return asyncio.run(ask())


def store_available():
    """Store 에 새 버전이 있으면 {'version': …}. 켤 때마다 묻습니다(Store 가 빠르게 답합니다)."""
    try:
        _, updates = _store_updates()
    except Exception as error:
        print('Store 새 판 확인 실패:', error)
        return None
    if not updates:
        return None
    # Store 는 새 버전이 있다는 것만 알려 줍니다. updates[0].package 는 지금 설치된
    # 패키지라 그 판 번호는 새 버전이 아닙니다(2026.11.12 에서 이것을 읽다 오류가 나
    # 업데이트 창이 뜨지 않았습니다). 그래서 판 번호 없이 알립니다.
    return {'version': '', 'notes': ''}


def store_install():
    """Store 판: 새 버전을 창 없이 받아 설치합니다. 설치되면 Windows 가 이 앱을 닫습니다.
    다시 켜지지는 않습니다(2026-12-08 이 PC에서 2026.11.12 → 2026.12.1 로 실제 확인).
    그래서 화면은 시작 전에 "끝나면 닫히니 다시 열어 주십시오"라고 알립니다."""
    import asyncio
    from winrt.windows.services.store import StoreContext

    async def run():
        context = StoreContext.get_default()
        updates = await context.get_app_and_optional_store_package_updates_async()
        if updates.size == 0 or not context.can_silently_download_store_package_updates:
            return None
        set_progress('store', 0)
        operation = context.try_silent_download_and_install_store_package_updates_async(updates)
        try:
            operation.progress = lambda _, status: report_store_progress(status)
        except Exception as error:
            print('Store 진행률을 받지 못함:', error)
        result = await operation
        return int(result.overall_state)
    try:
        state = asyncio.run(run())
    except Exception as error:
        print('Store 업데이트 실패:', error)
        state = None
    # StorePackageUpdateState: 0 Pending, 1 Downloading, 2 Deploying, 3 Completed, 4 Canceled, 5 OtherError, ...
    if state in (0, 1, 2, 3):
        return state
    # Store 가 아직 새 버전을 내려 주지 않거나 창 없이 받을 수 없으면, Store 의 이 앱 화면을
    # 열어 [업데이트]를 바로 누를 수 있게 합니다.
    open_store_page()
    return None


def report_store_progress(status):
    """Store 가 알려 주는 진행 상황을 진행 창에 옮깁니다. 받는 동안 0~80%, 설치하는 동안 80~100%.

    Store 는 StorePackageUpdateStatus 를 한 건씩 넘겨줍니다. 목록으로 알고 하나씩 꺼내다
    오류가 나 진행률이 0%에 멈춰 있었습니다(2026-12-09 집 PC, 2026.11.12 → 2026.12.1).
    """
    try:
        statuses = list(status)
    except TypeError:
        statuses = [status]
    for one in statuses:
        value = float(one.package_download_progress) * 100
        set_progress('store' if value < 80 else 'install', value)


STORE_PAGE = 'ms-windows-store://pdp/?ProductId=9P94F6T7DVWW'


def open_store_page():
    try:
        os.startfile(STORE_PAGE)
    except Exception as error:
        print('Store 화면 열기 실패:', error)
        raise UpdateError('Microsoft Store를 열지 못했습니다. Store에서 "우리의 족보"를 찾아 업데이트해 주십시오.')


def available(now=None):
    """알릴 새 버전이 있으면 그 정보, 없으면 None. 실패하면 조용히 None 입니다."""
    current = version()
    if channel() == 'store':
        return store_from_site(current, now)
    if channel() != 'exe' or not parse(current):
        return None
    now = now or time.time()
    state = _load()
    if 'later' in state and now - state['later'] < ONE_DAY:
        return None
    if 'checked' not in state or now - state['checked'] >= ONE_DAY or not valid(state.get('latest'), current):
        try:
            info = fetch()
        except Exception:
            return None
        state.update(checked=now, latest=info if isinstance(info, dict) else None)
        _save(state)
    info = state.get('latest')
    return info if valid(info, current) else None


def store_from_site(current, now=None):
    """Store 판: 홈페이지 latest.json 의 store_version 이 지금보다 새 판이면 알립니다.

    Store 게시를 확인한 뒤에 store_version 을 올리므로, 창이 뜨는 때를 우리가 정합니다.
    홈페이지에 닿지 못할 때만 Store 에 직접 묻습니다. [나중에]는 하루 동안 지킵니다.
    """
    now = now or time.time()
    state = _load()
    if 'later' in state and now - state['later'] < ONE_DAY:
        return None
    try:
        info = fetch()
    except Exception:
        return store_available()
    latest = str(info.get('store_version', '')) if isinstance(info, dict) else ''
    if not newer(latest, current):
        return None
    return {'version': latest, 'notes': str(info.get('store_notes', '') or '')[:300]}


def later(now=None):
    """[나중에]: 하루 동안 다시 묻지 않습니다."""
    state = _load()
    state['later'] = now or time.time()
    _save(state)


class UpdateError(Exception):
    pass


def download(info):
    """설치 파일을 받아 확인값을 맞춰 보고, 맞으면 그 경로를 pending 에 둡니다."""
    global pending
    if not valid(info, version()):
        raise UpdateError('새 버전 정보가 올바르지 않습니다.')
    folder = Path(os.getenv('JOCBO_DATA_DIR') or ROOT) / 'update'
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob('*.exe'):
        old.unlink(missing_ok=True)
    target = folder / f"jocbo-setup-{info['version']}.exe"
    digest = hashlib.sha256()
    try:
        request = urllib.request.Request(info['url'], headers={'User-Agent': 'jocbo-desktop/1.0'})
        set_progress('download', 0)
        with urllib.request.urlopen(request, timeout=60) as response, open(target, 'wb') as out:
            total = int((getattr(response, 'headers', None) or {}).get('Content-Length') or 0)
            done = 0
            while chunk := response.read(1 << 20):
                digest.update(chunk)
                out.write(chunk)
                done += len(chunk)
                set_progress('download', done * 100 / total if total else None)
    except Exception:
        target.unlink(missing_ok=True)
        raise UpdateError('새 버전을 받지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주십시오.')
    set_progress('check')
    if digest.hexdigest().lower() != info['sha256'].lower():
        target.unlink(missing_ok=True)
        raise UpdateError('받은 파일이 올바르지 않아 설치하지 않았습니다. 지금 판을 그대로 씁니다.')
    pending = target
    return target
