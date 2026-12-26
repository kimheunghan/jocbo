"""Web sharing: the book goes up to the share site (share/, on Netlify) on its own.

Once a book is shared, every change made in this program is sent up a few
seconds later, so the family's link always shows the book as it stands. When
the internet is down the change waits and goes up when it comes back.

The site keeps a copy for viewing only; the book itself stays here.
"""
import hashlib
from concurrent.futures import ThreadPoolExecutor
import json
import os
import threading
import time
import urllib.error
import urllib.request

# The share site. Set JOCBO_SHARE_SERVER to try another (netlify dev: http://localhost:8888).
SERVER = os.getenv('JOCBO_SHARE_SERVER', 'https://jocbo.pages.dev').rstrip('/')
# A file larger than this is not sent: the share site keeps each one in a single
# database cell, which holds 2MB. Photos go up resized and stay well under it.
LARGEST = 1_900_000
AGENT = 'jocbo-desktop/1.0'
# Photos go up this many at a time: one after another, a book with a few dozen
# photos took half a minute.
AT_ONCE = 6
# One sync at a time, so a change made while photos are going up does not send
# them all a second time.
_syncing = threading.Lock()


class ShareError(Exception):
    pass


def call(method, url, token='', body=None, content_type='application/json'):
    data = json.dumps(body).encode() if content_type == 'application/json' and body is not None else body
    request = urllib.request.Request(url, data=data, method=method)
    # Cloudflare turns away Python's own name ("Python-urllib") as a bot (error 1010).
    request.add_header('User-Agent', AGENT)
    request.add_header('Content-Type', content_type)
    if token:
        request.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            detail = json.loads(error.read()).get('detail')
        except Exception:
            detail = None
        raise ShareError(detail or f'공유 사이트가 요청을 받지 않았습니다 ({error.code}).')
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ShareError('공유 사이트에 연결하지 못했습니다. 인터넷 연결을 확인해 주십시오.')


def create():
    return call('POST', SERVER + '/api/share', body={})


def remove(row):
    call('DELETE', f"{row['server']}/api/share/{row['share_id']}", row['token'])


def link(row):
    return f"{row['server']}/s/{row['share_id']}"


def snapshot(book):
    """What the family sees: the book without the scans of its pages."""
    # book_key only ties exported files back to this book on this PC; the site has no use for it.
    book = {key: value for key, value in book.items() if key not in ('scans', 'user_id', 'book_key', 'spouse_out', 'parents_filled')}
    book['files'] = [dict(f) for f in book['files']]
    book['relations'] = [dict(r) for r in book['relations']]
    # 족보책에서 바꾼 글자 모양은 공유 화면이 쓰지 않으므로 보내지 않습니다.
    book['persons'] = [{key: value for key, value in p.items() if key not in ('book_style', 'korean_typed', 'hanja_typed')
                        and not (key == 'sibling_order' and not value)} for p in book['persons']]
    return book


def push(row, book):
    """Send the book up if it changed since the last time, then any photo the site lacks.

    Gives back the fingerprint of what was sent.
    """
    from backend import main
    copy = snapshot(book)
    fingerprint = hashlib.sha256(json.dumps(copy, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    if fingerprint == row['synced']:
        return fingerprint
    base = f"{row['server']}/api/share/{row['share_id']}"
    there = set(call('PUT', base, row['token'], {'book': copy}).get('files', []))
    missing = [file['id'] for file in copy['files'] if str(file['id']) not in there]
    with main.engine.connect() as c:
        keys = dict(c.execute(main.select(main.files.c.id, main.files.c.storage_key)
                              .where(main.files.c.id.in_(missing))).all()) if missing else {}

    def send(fid):
        key = keys.get(fid)
        if not key:
            return
        small = main.thumbnail(key, 240)
        if small:
            call('PUT', f'{base}/files/{fid}?size=thumb', row['token'], small.read_bytes(), 'image/jpeg')
        large = main.thumbnail(key, 1600)
        source = large or (main.UPLOADS / key)
        if source.exists() and source.stat().st_size <= LARGEST:
            call('PUT', f'{base}/files/{fid}', row['token'], source.read_bytes(),
                 'image/jpeg' if large else 'application/octet-stream')

    with ThreadPoolExecutor(AT_ONCE) as pool:
        # list() so that the first failure is raised here, after the rest have finished.
        list(pool.map(send, missing))
    return fingerprint


def moved(row):
    """A book shared on a site no longer in use is shared anew on this one.

    The share site moved from Netlify to Cloudflare. The new share gets its own
    link, which the web share panel shows; the copy on the old site is removed
    if that site still answers, and left alone if not.
    """
    from backend import main
    made = create()
    try:
        remove(row)
    except ShareError:
        pass
    values = {'server': SERVER, 'share_id': made['id'], 'token': made['token'], 'synced': ''}
    with main.engine.begin() as c:
        c.execute(main.shares.update().where(main.shares.c.book_id == row['book_id']).values(**values))
    return {**row, **values}


def sync_all():
    """Bring every shared book up to date. Gives True when everything went up."""
    with _syncing:
        return _sync_all()


def hide_living_births(book):
    """사망일이 없고 출생이 100년 안인 분의 생년월일(양력·음력 표시 포함)을 뺍니다."""
    this_year = time.localtime().tm_year
    for person in book.get('persons', []):
        born = str(person.get('birth_date') or '')
        if person.get('death_date') or len(born) < 4 or not born[:4].isdigit():
            continue
        if this_year - int(born[:4]) < 100:
            person['birth_date'] = ''
            # 공유 화면 인물 목록에 "출생일 미상" 대신 "출생일 비공개"로 적게 합니다.
            person['birth_hidden'] = True
            if 'birth_cal' in person:
                person['birth_cal'] = ''


def _sync_all():
    from backend import main
    with main.engine.connect() as c:
        rows = [dict(r) for r in c.execute(main.select(main.shares)).mappings()]
    done = True
    for row in rows:
        try:
            if row['server'] != SERVER:
                row = moved(row)
            with main.engine.connect() as c:
                owner = c.execute(main.select(main.books.c.user_id).where(main.books.c.id == row['book_id'])).scalar()
                book = main.exchange.show_wives(main.book_detail(c, row['book_id'], owner))
            # 인쇄 막기는 켰을 때만 실어 보냅니다. 끈 족보는 보내는 내용이 전과 같아 다시 올리지 않습니다.
            if row.get('print_locked'):
                book['print_locked'] = True
            # 관리자 연락처도 켰고 적은 칸이 있을 때만 실어 보냅니다.
            contact = {key: (row.get('contact_' + key) or '').strip() for key in ('name', 'phone', 'email')}
            if row.get('contact_on') and any(contact.values()):
                book['contact'] = contact
            # 살아 계신 분의 생년월일 감추기: 사이트로 보내기 전에 빼므로 공유 화면 어디에도 나오지 않습니다.
            if row.get('living_hidden'):
                hide_living_births(book)
            # 앱에서 정한 보기 설정. 공유 화면은 열 때 이 값으로 시작합니다.
            try:
                prefs = json.loads(row.get('view_prefs') or '{}')
            except ValueError:
                prefs = {}
            if prefs:
                book['view_prefs'] = prefs
            fingerprint = push(row, book)
            values = {'synced': fingerprint, 'error': '', 'synced_at': int(time.time())}
        except ShareError as error:
            values, done = {'error': str(error)}, False
        except Exception as error:  # a book removed meanwhile, a photo gone missing
            values, done = {'error': f'올리지 못했습니다: {error}'}, False
        with main.engine.begin() as c:
            c.execute(main.shares.update().where(main.shares.c.book_id == row['book_id']).values(**values))
    return done


class Worker:
    """Sends changes up in the background, a moment after they are made."""

    def __init__(self):
        self.wake = threading.Event()
        self.now = False
        self.stopping = False
        self.thread = None

    def changed(self, now=False):
        # A new share goes up at once; ordinary edits wait a moment to go up together.
        self.now = self.now or now
        self.wake.set()

    def start(self):
        if self.thread is None or not self.thread.is_alive():
            self.stopping = False
            self.thread = threading.Thread(target=self.run, name='share-sync', daemon=True)
            self.thread.start()

    def stop(self):
        self.stopping = True
        self.wake.set()

    def run(self):
        done = True
        while not self.stopping:
            # Waits for a change; tries again every minute while something failed.
            self.wake.wait(60 if not done else 600)
            if self.stopping:
                break
            self.wake.clear()
            # A family added in one go is many requests; they go up together.
            if not self.now:
                time.sleep(3)
            self.now = False
            self.wake.clear()
            try:
                done = sync_all()
            except Exception:
                done = False


worker = Worker()
