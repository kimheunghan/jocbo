"""Family book MVP. SQLite for a quick start; PostgreSQL for shared deployments."""
import hashlib
import hmac
import os
import re
import secrets
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Literal

import json
from fastapi import FastAPI, Depends, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ConfigDict, model_validator
from sqlalchemy import (create_engine, MetaData, Table, Column, Integer, String, Text, func,
                        ForeignKey, UniqueConstraint, CheckConstraint, select, event, delete,
                        inspect, text)
from sqlalchemy.exc import IntegrityError

from backend import exchange
from backend import license as paid
from backend import share as web_share
from backend import update as app_update

ROOT = Path(__file__).resolve().parents[1]
UPLOADS = Path(os.getenv('UPLOAD_DIR', str(ROOT / 'uploads')))
engine = create_engine(os.getenv('DATABASE_URL', 'sqlite:///' + str(ROOT / 'jocbo.db')))
if engine.dialect.name == 'sqlite':
    @event.listens_for(engine, 'connect')
    def foreign_keys(conn, _):
        conn.execute('PRAGMA foreign_keys=ON')
        # WAL: 30만 명 족보를 저장하는 2~3분 동안 DB가 잠겨, 그 사이의 로그인·목록·프린터
        # 요청이 모두 "database is locked"로 실패했습니다(2026-12-12 시험). WAL에서는 쓰는
        # 동안에도 읽을 수 있고, 쓰기끼리는 30초까지 기다렸다가 이어 갑니다.
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('PRAGMA busy_timeout=30000')
meta = MetaData()
# A free account holds up to FREE_PERSONS people across its books; adding past
# that asks for the paid plan. An account from before this ('' plan) has no limit.
FREE_PERSONS = 20
users = Table('users', meta, Column('id', Integer, primary_key=True), Column('email', String(255), nullable=False, unique=True), Column('password_hash', String(255), nullable=False), Column('plan', String(10), nullable=False, server_default='free'), Column('license_key', String(100), nullable=False, server_default=''), Column('license_instance', String(100), nullable=False, server_default=''), Column('license_pc', String(100), nullable=False, server_default=''), Column('license_checked', Integer, nullable=False, server_default='0'), Column('license_note', Text, nullable=False, server_default=''), Column('license_last', String(100), nullable=False, server_default=''))
sessions = Table('sessions', meta, Column('token_hash', String(64), primary_key=True), Column('user_id', ForeignKey('users.id', ondelete='CASCADE'), nullable=False), Column('expires', Integer, nullable=False))
books = Table('family_books', meta, Column('id', Integer, primary_key=True), Column('user_id', ForeignKey('users.id', ondelete='CASCADE'), nullable=False), Column('title', String(200), nullable=False), Column('clan_name', String(200), nullable=False), Column('bon_gwan', String(200), nullable=False, server_default=''), Column('branch_name', String(200), nullable=False, server_default=''), Column('volume', String(50), nullable=False, server_default=''), Column('founder', String(200), nullable=False, server_default=''), Column('page', String(50), nullable=False, server_default=''), Column('lineage', String(200), nullable=False, server_default=''), Column('page_breaks', String(200), nullable=False, server_default=''), Column('description', Text, nullable=False), Column('book_key', String(32), nullable=False, server_default=''), Column('parents_filled', Integer, nullable=False, server_default='0'), Column('cover_title', String(200), nullable=False, server_default=''), Column('inner_title', String(200), nullable=False, server_default=''))
persons = Table('persons', meta, Column('id', Integer, primary_key=True), Column('book_id', ForeignKey('family_books.id', ondelete='CASCADE'), nullable=False, index=True), Column('korean_name', String(100), nullable=False), Column('hanja_name', String(100), nullable=False), Column('bon_gwan', String(200), nullable=False, server_default=''), Column('generation', Integer, nullable=False), Column('gender', String(10), nullable=False), Column('birth_date', String(10), nullable=False), Column('death_date', String(10), nullable=False), Column('note', Text, nullable=False), Column('birth_cal', String(10), nullable=False, server_default=''), Column('death_cal', String(10), nullable=False, server_default=''), CheckConstraint('generation > 0'), Column('book_style', Text, nullable=False, server_default=''), Column('sibling_order', Integer, nullable=False, server_default='0'))
relations = Table('relations', meta, Column('id', Integer, primary_key=True), Column('source_id', ForeignKey('persons.id', ondelete='CASCADE'), nullable=False), Column('target_id', ForeignKey('persons.id', ondelete='CASCADE'), nullable=False), Column('kind', String(20), nullable=False), Column('marriage_order', Integer, nullable=False, server_default='0'), Column('adopted', Integer, nullable=False, server_default='0'), UniqueConstraint('source_id', 'target_id', 'kind'), CheckConstraint('source_id <> target_id'), CheckConstraint("kind IN ('parent', 'spouse')"))
scans = Table('scans', meta, Column('id', Integer, primary_key=True), Column('book_id', ForeignKey('family_books.id', ondelete='CASCADE'), nullable=False, index=True), Column('name', String(255), nullable=False), Column('storage_key', String(80), nullable=False, unique=True))
files = Table('files', meta, Column('id', Integer, primary_key=True), Column('person_id', ForeignKey('persons.id', ondelete='CASCADE'), nullable=False), Column('name', String(255), nullable=False), Column('storage_key', String(80), nullable=False, unique=True),
              # 1이면 그 인물의 대표 사진(2026-12-25 사장님). 아무것도 고르지 않으면 맨 마지막에 올린 사진.
              Column('main', Integer, nullable=False, server_default='0'))
# A book shown on the share site: where it went, the key to send to it, and
# what was last sent.
shares = Table('shares', meta, Column('book_id', ForeignKey('family_books.id', ondelete='CASCADE'), primary_key=True), Column('server', String(255), nullable=False), Column('share_id', String(40), nullable=False), Column('token', String(128), nullable=False), Column('synced', String(64), nullable=False, server_default=''), Column('error', Text, nullable=False, server_default=''), Column('synced_at', Integer, nullable=False, server_default='0'), Column('print_locked', Integer, nullable=False, server_default='0'), Column('contact_on', Integer, nullable=False, server_default='0'), Column('contact_name', String(100), nullable=False, server_default=''), Column('contact_phone', String(100), nullable=False, server_default=''), Column('contact_email', String(200), nullable=False, server_default=''), Column('view_prefs', Text, nullable=False, server_default=''), Column('living_hidden', Integer, nullable=False, server_default='0'))
# 관계를 끊고 이은 기록(2026-12-26 사장님: 배우자에게서 뗀 사람을 브라우저가 아니라 DB에 남겨, 다른 PC·브라우저를 지운 뒤에도 같게).
# action 'out'은 배우자 자리에서 떨어짐, 'back'은 그 표시를 거둠. 한 사람의 마지막 'out'·'back' 줄이 'out'이면 배우자에게서 떨어진 사람입니다.
# action 'parent_add'는 빠진 부모 줄을 넣음(person_id 자녀, other_id 넣은 부모, reason fill_parent).
# reason: spouse_cut(배우자 관계를 끊음), spouse_join(배우자로 다시 이음), parent_cut(부모 관계를 끊음),
# undo(옮기기 되돌림), migrate(전에 브라우저에 적어 둔 표시), import(불러온 파일). 사람을 지우면 그 사람의 기록도 지워집니다.
relation_log = Table('relation_log', meta, Column('id', Integer, primary_key=True),
                     Column('book_id', ForeignKey('family_books.id', ondelete='CASCADE'), nullable=False, index=True),
                     Column('person_id', ForeignKey('persons.id', ondelete='CASCADE'), nullable=False, index=True),
                     Column('other_id', Integer, nullable=True), Column('action', String(10), nullable=False),
                     Column('reason', String(20), nullable=False, server_default=''), Column('at', Integer, nullable=False))
# 지운 족보: 그 족보의 백업을 주인이 계속 볼 수 있게 하고, 새 족보가 같은 번호를
# 다시 받지 않게 합니다(번호가 같으면 지운 족보의 백업을 물려받습니다).
deleted_books = Table('deleted_books', meta, Column('id', Integer, primary_key=True), Column('user_id', ForeignKey('users.id', ondelete='CASCADE'), nullable=False), Column('title', String(200), nullable=False), Column('deleted_at', Integer, nullable=False))

@asynccontextmanager
async def lifespan(app):
    meta.create_all(engine)
    additions = {
        'family_books': {'bon_gwan': 'VARCHAR(200)', 'branch_name': 'VARCHAR(200)', 'volume': 'VARCHAR(50)', 'founder': 'VARCHAR(200)',
                         'page': 'VARCHAR(50)', 'lineage': 'VARCHAR(200)', 'page_breaks': 'VARCHAR(200)',
                         'book_key': 'VARCHAR(32)',
                         # 1이면 빠진 부모 줄을 한 번 채운 족보(fill_missing_parents). 0은 처음 열 때 채움.
                         'parents_filled': 'INTEGER',
                         # 족보책 인쇄 창의 표지·속지 제목(2026-12-30 사장님, 손님 문의: 표지와 속지가 같게 나옴).
                         # 지금 있는 족보는 ''로 시작해 표지·속지가 전과 같습니다.
                         'cover_title': 'VARCHAR(200)', 'inner_title': 'VARCHAR(200)'},
        # 생졸의 양력·음력(2026-12-12 손님 건의). 지금 있는 날짜는 ''(구분 안 함)으로 시작합니다.
        'persons': {'bon_gwan': 'VARCHAR(200)', 'birth_cal': 'VARCHAR(10)', 'death_cal': 'VARCHAR(10)',
                    # 족보책에서 드래그해 바꾼 글자 크기·자간·굵게(JSON, 화면이 읽고 씀). ''는 바꾼 것 없음.
                    'book_style': 'TEXT',
                    # 가계도에서 바꾼 형제 순서(1부터). 0은 바꾸지 않음: 아들 먼저, 출생일 순서를 따름.
                    'sibling_order': 'INTEGER'},
        # Accounts already here take '' — no limit — since they began before it.
        'users': {'plan': 'VARCHAR(10)', 'license_key': 'VARCHAR(100)', 'license_instance': 'VARCHAR(100)',
                  # 키를 등록한 PC(해시)와 마지막으로 서버에 확인한 때, 정식판이 풀렸을 때 보여 줄 글(2026-12-27 사장님).
                  # 지금 있는 정식판 계정은 ''로 시작해, 처음 열 때 이 PC를 적습니다.
                  'license_pc': 'VARCHAR(100)', 'license_checked': 'INTEGER', 'license_note': 'TEXT',
                  # 다른 PC로 옮겨 와 무료판이 된 계정의 키. 정식판 창의 키 칸에 미리 넣어 둡니다.
                  'license_last': 'VARCHAR(100)'},
        # 혼인 순서(0: 등록 순서를 따름)와 입양 여부. 지금 있는 관계는 0으로 시작합니다.
        'relations': {'marriage_order': 'INTEGER', 'adopted': 'INTEGER'},
        # 인물의 대표 사진(2026-12-25 사장님). 지금 있는 사진은 0(고르지 않음)으로 시작합니다.
        'files': {'main': 'INTEGER'},
        # 공유 화면에서 인쇄·PDF 막기(2026-12-23 손님 요청). 0은 지금처럼 인쇄할 수 있음.
        'shares': {'print_locked': 'INTEGER',
                   # 공유 화면 하단 오른쪽 관리자 연락처(2026-12-19 손님 요청). 처음에는 꺼 둠(개인정보).
                   'contact_on': 'INTEGER', 'contact_name': 'VARCHAR(100)', 'contact_phone': 'VARCHAR(100)',
                   'contact_email': 'VARCHAR(200)',
                   # 앱에서 정한 보기 설정(가계도 글자 크기·확대 등, JSON). 공유 화면이 열 때 그대로 씁니다(2026-12-24 사장님).
                   'view_prefs': 'TEXT',
                   # 1이면 공유 화면에서 살아 계신 분(사망일 없고 출생 100년 안)의 생년월일을 감춤. 0은 지금처럼 보임.
                   'living_hidden': 'INTEGER'},
    }
    with engine.begin() as connection:
        for table, columns in additions.items():
            existing = {column['name'] for column in inspect(engine).get_columns(table)}
            for name, column_type in columns.items():
                if name not in existing:
                    default = '0' if column_type == 'INTEGER' else "''"
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {column_type} NOT NULL DEFAULT {default}"))
    UPLOADS.mkdir(parents=True, exist_ok=True)
    # Shared books go up on their own; anything changed while offline goes now.
    web_share.worker.start()
    web_share.worker.changed()
    yield
    web_share.worker.stop()

app = FastAPI(title='우리의 족보', lifespan=lifespan)

@app.middleware('http')
async def send_changes_up(request: Request, call_next):
    """Any change that went through has the shared books sent up again."""
    response = await call_next(request)
    if request.method != 'GET' and request.url.path.startswith('/api/') and response.status_code < 400:
        web_share.worker.changed()
    return response

# When the desktop window last said it is open. The launcher keeps the server up
# while it hears from the window, whatever the window's title has become.
last_seen = 0.0

@app.get('/api/alive')
def alive():
    global last_seen
    last_seen = time.time()
    return {}

# 판 번호와 새 판 알림(설치 파일판). 자세한 것은 backend/update.py.
@app.get('/api/app')
def app_info():
    return {'version': app_update.version(), 'channel': app_update.channel()}

@app.get('/api/update')
def update_check():
    info = app_update.available()
    return {'available': bool(info), 'version': info['version'] if info else '',
            'notes': str(info.get('notes', ''))[:300] if info else ''}

class UpdateAction(BaseModel):
    # 본문을 JSON 으로만 받아, 다른 사이트가 이 PC 의 서버로 보내는 요청을 막습니다.
    model_config = ConfigDict(extra='forbid')

@app.post('/api/update/later')
def update_later(_: UpdateAction):
    app_update.later()
    return {}

@app.get('/api/update/progress')
def update_progress():
    return dict(app_update.progress)

@app.post('/api/update/install')
def update_install(_: UpdateAction):
    app_update.set_progress('')
    try:
        if app_update.channel() == 'store':
            # Store 판: Store 가 받아 설치하고, 설치되면 Windows 가 앱을 닫습니다(다시 켜지지 않음).
            state = app_update.store_install()
            if state == app_update.NOT_YET:
                return {'version': '', 'store': True, 'opened': False, 'notyet': True}
            return {'version': '', 'store': True, 'opened': state is None}
        info = app_update.available()
        if not info:
            raise HTTPException(400, '설치할 새 버전이 없습니다.')
        app_update.download(info)
    except app_update.UpdateError as error:
        raise HTTPException(502, str(error))
    return {'version': info['version']}

class Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')

class Credentials(Input):
    email: str = Field(min_length=3, max_length=255, pattern=r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
    password: str = Field(min_length=10, max_length=128)

class Book(Input):
    title: str = Field(min_length=1, max_length=200)
    clan_name: str = Field(default='', max_length=200)
    bon_gwan: str = Field(default='', max_length=200)
    branch_name: str = Field(default='', max_length=200)
    volume: str = Field(default='', max_length=50)
    founder: str = Field(default='', max_length=200)
    # The page of the printed book the record begins on, and whose line (系統圖)
    # the book traces: 芝淑.
    page: str = Field(default='', max_length=50)
    lineage: str = Field(default='', max_length=200)
    # Where the printed book jumps to another page as a generation begins:
    # '31세 660쪽' — the sheet that opens with 31世 is page 660.
    page_breaks: str = Field(default='', max_length=200)
    description: str = Field(default='', max_length=5000)
    # 인쇄 창의 표지·속지 제목. 불러온 파일에 실려 오면 받고, [선택한 족보 정보] 저장은 보내지 않아 그대로 둡니다.
    cover_title: str = Field(default='', max_length=200)
    inner_title: str = Field(default='', max_length=200)

# A book often knows only part of a date: the year alone, the year and month, or
# the month and day a spouse is remembered on with no year at all. Each is kept
# as far as it is known — 1956, 1956-03, 1956-03-02, or --03-02 without a year.
# The check lives with the file readers, which hold dates to the same rule.
from backend.exchange import dated, partial_date, same_bongwan  # noqa: E402

class Person(Input):
    korean_name: str = Field(min_length=1, max_length=100)
    hanja_name: str = Field(default='', max_length=100)
    bon_gwan: str = Field(default='', max_length=200)
    generation: int = Field(default=1, ge=1, le=200)
    gender: Literal['미상', '남', '여'] = '미상'
    birth_date: str = ''
    death_date: str = ''
    note: str = Field(default='', max_length=10000)
    # 날짜가 양력인지 음력인지: '' 구분 안 함, solar 양력, lunar 음력, leap 음력 윤달.
    birth_cal: Literal['', 'solar', 'lunar', 'leap'] = ''
    death_cal: Literal['', 'solar', 'lunar', 'leap'] = ''

    @model_validator(mode='after')
    def dates(self):
        # A calendar belongs to a date: none is kept for a date not given.
        if not self.birth_date:
            self.birth_cal = ''
        if not self.death_date:
            self.death_cal = ''
        # A day of slack, because the browser goes by its own clock and may be a
        # date ahead of this one.
        latest = (date.today() + timedelta(days=1)).isoformat()
        for label, value, cal in (('출생일', self.birth_date, self.birth_cal), ('사망일', self.death_date, self.death_cal)):
            if not value:
                continue
            if not dated(value, cal):
                raise ValueError(f'{label}에 없는 날짜가 적혀 있습니다. 월은 1~12, 일은 그 달의 마지막 날까지(음력은 30일까지)입니다.')
            if not value.startswith('--') and value > latest[:len(value)]:
                raise ValueError(f'{label}에 아직 오지 않은 날이 적혀 있습니다.')
        # Only as far as both are known: 1956 and 1956-03-02 do not contradict.
        birth, death = self.birth_date, self.death_date
        if birth and death and not birth.startswith('--') and not death.startswith('--'):
            known = min(len(birth), len(death))
            if birth[:known] > death[:known]:
                raise ValueError('사망일은 출생일보다 빠를 수 없습니다.')
        return self

class PersonLine(Person):
    # Set when the line is a clearer reading of someone already in the book
    # rather than a new person.
    id: int | None = None
    # Set when the line shows the record as it is to be kept, corrections and
    # all: it is written as it stands, not only into what was blank.
    replace: bool = False

class PersonBatch(Input):
    people: list[PersonLine] = Field(min_length=1, max_length=200)

class Relation(Input):
    source_id: int
    target_id: int
    kind: Literal['parent', 'spouse']

def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()
    return salt + ':' + digest

def auth(request: Request):
    token = request.cookies.get('session', '')
    with engine.connect() as c:
        uid = c.execute(select(sessions.c.user_id).where(sessions.c.token_hash == hashlib.sha256(token.encode()).hexdigest(), sessions.c.expires > int(time.time()))).scalar()
    if uid is None:
        raise HTTPException(401, '로그인이 필요합니다.')
    return uid

def own_book(c, book_id, uid):
    row = c.execute(select(books).where(books.c.id == book_id, books.c.user_id == uid)).mappings().first()
    if not row:
        raise HTTPException(404, '족보를 찾을 수 없습니다.')
    return row

def next_book_id(c):
    """새 족보의 번호: 있는 족보와 지운 족보의 번호보다 큰 수."""
    highest = c.execute(select(func.max(books.c.id))).scalar() or 0
    gone = c.execute(select(func.max(deleted_books.c.id))).scalar() or 0
    return max(highest, gone) + 1

def own_person(c, pid, uid):
    row = c.execute(select(persons).where(persons.c.id == pid)).mappings().first()
    if not row:
        raise HTTPException(404, '인물을 찾을 수 없습니다.')
    own_book(c, row['book_id'], uid)
    return row

@app.post('/api/register', status_code=201)
def register(data: Credentials):
    try:
        with engine.begin() as c:
            c.execute(users.insert().values(email=data.email.lower(), password_hash=password_hash(data.password), plan='free'))
    except IntegrityError:
        raise HTTPException(409, '이미 등록된 이메일입니다.')
    return {'message': '가입되었습니다. 로그인해 주세요.'}

@app.post('/api/login')
def login(data: Credentials, response: Response):
    with engine.begin() as c:
        user = c.execute(select(users).where(users.c.email == data.email.lower())).mappings().first()
        if not user or not hmac.compare_digest(user['password_hash'], password_hash(data.password, user['password_hash'].split(':')[0])):
            raise HTTPException(401, '이메일 또는 비밀번호가 올바르지 않습니다.')
        token = secrets.token_urlsafe(32)
        c.execute(delete(sessions).where(sessions.c.expires < int(time.time())))
        c.execute(sessions.insert().values(token_hash=hashlib.sha256(token.encode()).hexdigest(), user_id=user['id'], expires=int(time.time()) + 86400))
    response.set_cookie('session', token, httponly=True, samesite='strict', secure=os.getenv('COOKIE_SECURE') == '1', max_age=86400)
    return {'email': user['email']}

@app.post('/api/logout')
def logout(request: Request, response: Response):
    with engine.begin() as c:
        c.execute(delete(sessions).where(sessions.c.token_hash == hashlib.sha256(request.cookies.get('session', '').encode()).hexdigest()))
    response.delete_cookie('session')
    return {'ok': True}

def people_count(c, uid):
    return c.execute(select(func.count()).select_from(persons.join(books, persons.c.book_id == books.c.id))
                     .where(books.c.user_id == uid)).scalar()

def room_for(c, uid, adding):
    """Refuse, with 402, people beyond what a free account holds."""
    if adding <= 0 or c.execute(select(users.c.plan).where(users.c.id == uid)).scalar() != 'free':
        return
    if people_count(c, uid) + adding > FREE_PERSONS:
        raise HTTPException(402, f'무료 이용은 인물 {FREE_PERSONS}명까지입니다. 더 등록하려면 정식판으로 전환해 주십시오.')

# 정식판 키 다시 확인(2026-12-27 사장님): 정식판 자료 폴더를 다른 PC에 복사해 가도 정식판이 되던 허점을 막습니다.
# - 다른 PC에서 열리면 그 PC를 키에 다시 등록합니다(키 하나에 PC 2대). 자리가 다 찼으면 무료판으로 돌립니다.
# - 하루 한 번 서버에 키를 묻습니다. 환불·등록 해제처럼 서버가 확정해 거절할 때만 무료판으로 돌립니다.
# - 인터넷이 끊겨 서버에 닿지 못하면 지금 상태를 그대로 둡니다.
LICENSE_CHECK_EVERY = 24 * 3600
_license_checking = set()
# 옮겨 온 PC에서 서버에 닿지 못했을 때, 화면을 열 때마다 기다리지 않게 다음에 물을 때(사용자별).
LICENSE_RETRY_AFTER = 3600
_license_retry_at = {}
# 화면은 /api/me를 여러 번 한꺼번에 부릅니다. 다른 PC 등록이 두 번 되어 자리 둘을 쓰지 않게 한 번에 하나씩.
import threading as _threading
_license_lock = _threading.Lock()


def drop_license(uid, note, keep=''):
    with engine.begin() as c:
        c.execute(users.update().where(users.c.id == uid).values(
            plan='free', license_key='', license_instance='', license_pc='', license_checked=0, license_note=note,
            license_last=keep))


def recheck_license(uid, key, instance):
    try:
        ok = paid.still_valid(key, instance)
        if ok is True:
            with engine.begin() as c:
                c.execute(users.update().where(users.c.id == uid, users.c.license_key == key)
                          .values(license_checked=int(time.time())))
        elif ok is False:
            # 첫 줄은 왼쪽 칸에, 둘째 줄부터는 정식판 창에 함께 보입니다.
            # 다른 PC에서 풀었다면 같은 키를 다시 넣을 수 있게 키 칸에 미리 넣어 둡니다.
            drop_license(uid, '정식판 확인 안 됨 · 무료판으로 전환\n환불되었거나 이 PC의 등록이 풀린 키입니다.', keep=key)
    finally:
        _license_checking.discard(uid)


def check_license(uid, user):
    if not user['license_key']:
        return
    here = paid.this_pc()
    if not user['license_pc']:
        # 이 기능이 생기기 전에 등록한 계정: 지금 PC를 등록한 PC로 적습니다.
        with engine.begin() as c:
            c.execute(users.update().where(users.c.id == uid).values(license_pc=here))
    elif user['license_pc'] != here:
        # 다른 PC에서 옮겨 온 자료(복사, 윈도우 다시 설치): 이 PC를 키에 다시 등록합니다.
        if time.time() < _license_retry_at.get(uid, 0):
            return
        import platform
        try:
            instance = paid.activate(user['license_key'], platform.node() or 'PC')
        except paid.LicenseError as error:
            if error.reached:
                drop_license(uid, '다른 PC에서 옮겨 온 자료 · 이 PC에 키 다시 등록 필요', keep=user['license_key'])
            else:
                # 서버에 닿지 못함: 정식판은 그대로 두고, 한 시간 뒤에 다시 묻습니다.
                _license_retry_at[uid] = time.time() + LICENSE_RETRY_AFTER
            return
        with engine.begin() as c:
            c.execute(users.update().where(users.c.id == uid).values(
                license_instance=instance, license_pc=here, license_checked=int(time.time())))
        return
    if time.time() - (user['license_checked'] or 0) >= LICENSE_CHECK_EVERY and uid not in _license_checking:
        # 서버가 늦어도 화면이 기다리지 않게 따로 묻습니다. 결과는 다음에 열 때 보입니다.
        import threading
        _license_checking.add(uid)
        threading.Thread(target=recheck_license, args=(uid, user['license_key'], user['license_instance']),
                         daemon=True).start()


@app.get('/api/me')
def me(uid=Depends(auth)):
    with _license_lock:
        with engine.connect() as c:
            user = c.execute(select(users.c.license_key, users.c.license_instance, users.c.license_pc,
                                    users.c.license_checked).where(users.c.id == uid)).mappings().first()
        check_license(uid, user)
    with engine.connect() as c:
        user = c.execute(select(users.c.email, users.c.plan, users.c.license_key, users.c.license_note, users.c.license_last)
                         .where(users.c.id == uid)).mappings().first()
        return {'email': user['email'], 'plan': user['plan'] or 'paid', 'people': people_count(c, uid),
                'free_people': FREE_PERSONS, 'licensed': bool(user['license_key']),
                'license_note': user['license_note'], 'license_last': user['license_last'],
                'checkout_url': paid.CHECKOUT_URL}

class LicenseKey(Input):
    key: str = Field(min_length=8, max_length=100)

def license_refused(error):
    # 자리가 다 찼으면 등록된 PC 목록을 함께 돌려줘, 정식판 창에서 하나를 풀 수 있게 합니다(2026-12-27 사장님).
    if error.body.get('full'):
        from fastapi.responses import JSONResponse
        return JSONResponse({'detail': str(error), 'pcs': error.body.get('pcs') or []}, status_code=409)
    raise HTTPException(400, str(error))


@app.post('/api/license')
def put_in_license(data: LicenseKey, uid=Depends(auth)):
    """Turn the account into the full version with a key bought on the checkout page."""
    import platform
    try:
        instance = paid.activate(data.key, platform.node() or 'PC')
    except paid.LicenseError as error:
        return license_refused(error)
    with engine.begin() as c:
        c.execute(users.update().where(users.c.id == uid)
                  .values(plan='paid', license_key=data.key, license_instance=instance, license_pc=paid.this_pc(),
                          license_checked=int(time.time()), license_note='', license_last=''))
    return {'plan': 'paid'}

class LicenseRelease(LicenseKey):
    instance: str = Field(min_length=1, max_length=100)
    code: str = Field(default='', max_length=12)


@app.post('/api/license/release')
def release_other_pc(data: LicenseRelease, uid=Depends(auth)):
    """자리가 다 찼을 때 고른 다른 PC의 등록을 풀고, 바로 이 PC를 등록합니다.
    키 하나를 여러 사람이 돌려 쓰지 못하게, 구매 메일로 온 확인 번호가 있어야 풀립니다(2026-12-27 사장님)."""
    try:
        body = paid.release(data.key, data.instance, data.code)
    except paid.LicenseError as error:
        raise HTTPException(400, str(error))
    if not body.get('released'):
        return {'code_sent': True, 'email': body.get('email', '')}
    return put_in_license(LicenseKey(key=data.key), uid)


class LicenseMail(Input):
    email: str = Field(min_length=3, max_length=200)


@app.post('/api/license/resend')
def find_license_key(data: LicenseMail):
    """키 찾기: 구매한 메일 주소로 키를 다시 보냅니다(로그인 전에도 씀)."""
    try:
        return {'detail': paid.resend(data.email)}
    except paid.LicenseError as error:
        raise HTTPException(400, str(error))


@app.delete('/api/license')
def take_out_license(uid=Depends(auth)):
    """Free this PC's place under the key, so it can go on another PC."""
    with engine.connect() as c:
        user = c.execute(select(users.c.license_key, users.c.license_instance).where(users.c.id == uid)).mappings().first()
    if not user['license_key']:
        raise HTTPException(400, '이 계정에는 등록된 라이선스 키가 없습니다.')
    try:
        paid.deactivate(user['license_key'], user['license_instance'])
    except paid.LicenseError as error:
        raise HTTPException(400, str(error))
    with engine.begin() as c:
        c.execute(users.update().where(users.c.id == uid).values(plan='free', license_key='', license_instance='',
                                                                  license_pc='', license_checked=0, license_note='',
                                                                  license_last=''))
    return {'plan': 'free'}

@app.get('/api/books')
def list_books(uid=Depends(auth)):
    # people: how many each book holds, so books of the same name can be told apart.
    counts = select(persons.c.book_id, func.count().label('people')).group_by(persons.c.book_id).subquery()
    with engine.connect() as c:
        return list(c.execute(select(books, func.coalesce(counts.c.people, 0).label('people'))
                              .select_from(books.outerjoin(counts, counts.c.book_id == books.c.id))
                              .where(books.c.user_id == uid).order_by(books.c.id)).mappings())

@app.post('/api/books', status_code=201)
def create_book(data: Book, uid=Depends(auth)):
    with engine.begin() as c:
        values = data.model_dump()
        values['volume'] = values['volume'] or '1'
        return {'id': c.execute(books.insert().values(id=next_book_id(c), user_id=uid, **values)).inserted_primary_key[0]}

@app.post('/api/books/sample', status_code=201)
def add_sample_book(uid=Depends(auth)):
    """A fictional 金海金氏 book of twenty people, every field in use."""
    from backend.sample import create_sample, PEOPLE
    with engine.begin() as c:
        room_for(c, uid, len(PEOPLE))
        return {'id': create_sample(c, uid, books, persons, relations, next_book_id(c))}

@app.put('/api/books/{bid}')
def edit_book(bid: int, data: Book, uid=Depends(auth)):
    with engine.begin() as c:
        own_book(c, bid, uid)
        # 보내지 않은 표지·속지 제목은 지우지 않습니다(족보 정보 [수정] 저장에는 없음).
        values = data.model_dump(exclude={'cover_title', 'inner_title'} - data.model_fields_set)
        c.execute(books.update().where(books.c.id == bid).values(**values))
    return {'ok': True}

class CoverTitles(Input):
    cover_title: str = Field(default='', max_length=200)
    inner_title: str = Field(default='', max_length=200)

@app.put('/api/books/{bid}/cover-titles')
def save_cover_titles(bid: int, data: CoverTitles, uid=Depends(auth)):
    """족보책 인쇄 창의 표지·속지 제목. ''이면 전처럼 본관·성씨·파명(없으면 족보명)을 씁니다."""
    with engine.begin() as c:
        own_book(c, bid, uid)
        c.execute(books.update().where(books.c.id == bid).values(cover_title=data.cover_title.strip(), inner_title=data.inner_title.strip()))
    return {'ok': True}

@app.get('/api/books/{bid}')
def get_book(bid: int, uid=Depends(auth)):
    # 새 판에서 처음 여는 족보(불러온 족보 포함)는 빠진 부모 줄을 한 번 채웁니다.
    with engine.begin() as c:
        if not own_book(c, bid, uid)['parents_filled']:
            fill_missing_parents(c, bid)
    with engine.connect() as c:
        book = exchange.show_wives(book_detail(c, bid, uid))
    # Written out directly: FastAPI's own encoder looks at every value first, which
    # for a book of 300,000 people took 21 of its 35 seconds. The values are plain
    # text and numbers already.
    return Response(json.dumps(book, ensure_ascii=False, separators=(',', ':'), default=plain_value).encode('utf-8'),
                    media_type='application/json')

def in_book(bid):
    """The ids of a book's people, as a subquery for IN."""
    return select(persons.c.id).where(persons.c.book_id == bid).scalar_subquery()

def plain_value(value):
    """Dates as text; anything else unexpected is an error, never quietly turned into a string."""
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    raise TypeError(f'{type(value).__name__} cannot be sent as JSON')

def rows_of(result):
    """Every row as a dict, read all at once: row by row through .mappings() was the slow half of opening a big book."""
    keys = list(result.keys())
    return [dict(zip(keys, row)) for row in result.fetchall()]

def spouse_out_ids(c, bid):
    """배우자 자리에서 떨어진 사람: relation_log에서 그 사람의 마지막 줄이 'out'인 사람."""
    last = {}
    for person_id, action in c.execute(select(relation_log.c.person_id, relation_log.c.action)
                                       .where(relation_log.c.book_id == bid, relation_log.c.action.in_(('out', 'back')))
                                       .order_by(relation_log.c.id)):
        last[person_id] = action
    return sorted(pid for pid, action in last.items() if action == 'out')

def log_relation(c, book_id, person_id, action, reason, other_id=None):
    c.execute(relation_log.insert().values(book_id=book_id, person_id=person_id, other_id=other_id,
                                           action=action, reason=reason, at=int(time.time())))

def fill_missing_parents(c, bid):
    """부부가 서로 배우자 한 분뿐인데 자녀가 한쪽 부모에게만 이어져 있으면 다른 쪽 부모 줄을 DB에 넣습니다.

    화면은 이런 자녀를 두 분의 자녀로 짐작해 그렸지만 DB에는 한쪽 줄만 있어, 배우자를 뗐다 붙이거나
    내보낼 때 어긋났습니다(2026-12-26 사장님: 김상석·최삼순의 자녀 5명). 넣은 줄은 relation_log에 남깁니다.
    배우자가 둘 이상이면 누구의 자녀인지 알 수 없어 넣지 않습니다. 넣은 수를 돌려줍니다."""
    gen = dict(c.execute(select(persons.c.id, persons.c.generation).where(persons.c.book_id == bid)).all())
    mates, parents, kids, adopted = {}, {}, {}, {}
    for r in c.execute(select(relations.c.source_id, relations.c.target_id, relations.c.kind, relations.c.adopted)
                       .where(relations.c.source_id.in_(in_book(bid)))):
        if r.source_id not in gen or r.target_id not in gen:
            continue
        if r.kind == 'spouse':
            mates.setdefault(r.source_id, set()).add(r.target_id)
            mates.setdefault(r.target_id, set()).add(r.source_id)
        else:
            parents.setdefault(r.target_id, set()).add(r.source_id)
            kids.setdefault(r.source_id, set()).add(r.target_id)
            adopted[(r.source_id, r.target_id)] = r.adopted
    added = 0
    gender = dict(c.execute(select(persons.c.id, persons.c.gender).where(persons.c.book_id == bid)).all())
    for pid, mine in kids.items():
        if len(mates.get(pid, ())) != 1:
            continue
        mate = next(iter(mates[pid]))
        # 족보는 자녀를 아버지 밑에 적습니다. 어머니에게만 이어진 자녀는 전혼 자녀일 수 있어 남편을 넣지 않습니다.
        if len(mates.get(mate, ())) != 1 or gender[pid] != '남' or gender[mate] != '여':
            continue
        for child in sorted(mine):
            if parents[child] != {pid} or gen[mate] >= gen[child]:
                continue
            c.execute(relations.insert().values(source_id=mate, target_id=child, kind='parent', adopted=adopted[(pid, child)]))
            parents[child].add(mate)
            log_relation(c, bid, child, 'parent_add', 'fill_parent', mate)
            added += 1
    c.execute(books.update().where(books.c.id == bid).values(parents_filled=1))
    return added

def book_detail(c, bid, uid):
    """The book with everyone in it, as the page and the share site show it."""
    book = dict(own_book(c, bid, uid))
    book['persons'] = rows_of(c.execute(select(persons).where(persons.c.book_id == bid).order_by(persons.c.generation, persons.c.id)))
    # The book's people asked for by the book, not as a list of ids: SQLite takes
    # at most 32,766 values in one statement, and a book may hold 100,000 people.
    ids = in_book(bid)
    book['relations'] = rows_of(c.execute(select(relations).where(relations.c.source_id.in_(ids)).order_by(relations.c.id)))
    # v: 파일마다 다른 표시. 지운 파일의 번호를 새 파일이 다시 받아도 사진 주소가 달라져, 브라우저가 예전 사진을 쓰지 않습니다.
    book['files'] = rows_of(c.execute(select(files.c.id, files.c.person_id, files.c.name, files.c.main, func.substr(files.c.storage_key, 1, 8).label('v')).where(files.c.person_id.in_(ids))))
    book['scans'] = rows_of(c.execute(select(scans.c.id, scans.c.name).where(scans.c.book_id == bid).order_by(scans.c.id)))
    book['spouse_out'] = spouse_out_ids(c, bid)
    # Legacy records may still have the default generation (1).  Derive the
    # displayed generation from parent-child relationships so every view is
    # consistent even before the record is edited again.
    generations = {p['id']: p['generation'] for p in book['persons']}
    parent_relations = [r for r in book['relations'] if r['kind'] == 'parent']
    # Husband and wife stand in one generation, so someone who married in,
    # entered at the default 1, takes the generation of the one married.
    spouse_relations = [r for r in book['relations'] if r['kind'] == 'spouse']
    for _ in range(len(book['persons'])):
        changed = False
        for relation in parent_relations:
            expected = generations[relation['source_id']] + 1
            if generations[relation['target_id']] < expected:
                generations[relation['target_id']] = expected
                changed = True
        for relation in spouse_relations:
            one, other = relation['source_id'], relation['target_id']
            if one in generations and other in generations and generations[one] != generations[other]:
                generations[one] = generations[other] = max(generations[one], generations[other])
                changed = True
        if not changed:
            break
    for person in book['persons']:
        person['generation'] = generations[person['id']]
    return book

def share_row(c, bid):
    return c.execute(select(shares).where(shares.c.book_id == bid)).mappings().first()

def share_status(row):
    if not row:
        return {'shared': False}
    return {'shared': True, 'link': web_share.link(row), 'synced_at': row['synced_at'],
            'error': row['error'], 'pending': not row['synced'], 'print_locked': bool(row['print_locked']),
            'contact_on': bool(row['contact_on']), 'contact_name': row['contact_name'],
            'contact_phone': row['contact_phone'], 'contact_email': row['contact_email'], 'view_prefs': row['view_prefs'],
            'living_hidden': bool(row['living_hidden'])}

@app.get('/api/books/{bid}/share')
def get_share(bid: int, uid=Depends(auth)):
    with engine.connect() as c:
        own_book(c, bid, uid)
        return share_status(share_row(c, bid))

@app.post('/api/books/{bid}/share', status_code=201)
def start_share(bid: int, uid=Depends(auth)):
    with engine.begin() as c:
        own_book(c, bid, uid)
        if share_row(c, bid):
            raise HTTPException(409, '이미 공유 중인 족보입니다.')
        try:
            made = web_share.create()
        except web_share.ShareError as error:
            raise HTTPException(502, str(error))
        c.execute(shares.insert().values(book_id=bid, server=web_share.SERVER, share_id=made['id'], token=made['token']))
        state = share_status(share_row(c, bid))
    # The link is given now; the book and its photos go up behind it, and the
    # page shows 올리는 중 until they are there.
    web_share.worker.changed(now=True)
    return state

class ShareSettings(BaseModel):
    # 보낸 것만 바꿉니다.
    print_locked: bool | None = None
    contact_on: bool | None = None
    contact_name: str | None = Field(None, max_length=100)
    contact_phone: str | None = Field(None, max_length=100)
    contact_email: str | None = Field(None, max_length=200)
    view_prefs: str | None = Field(None, max_length=50000)
    living_hidden: bool | None = None

@app.patch('/api/books/{bid}/share')
def set_share(bid: int, data: ShareSettings, uid=Depends(auth)):
    """공유 설정을 바꿉니다. 바뀐 것은 곧 공유 사이트로 올라가, 앱을 닫아도 그대로 남습니다."""
    with engine.begin() as c:
        own_book(c, bid, uid)
        if not share_row(c, bid):
            raise HTTPException(404, '공유 중인 족보가 아닙니다.')
        values = {name: (int(value) if isinstance(value, bool) else value.strip())
                  for name, value in data.model_dump(exclude_none=True).items()}
        c.execute(shares.update().where(shares.c.book_id == bid).values(**values, synced=''))
        state = share_status(share_row(c, bid))
    web_share.worker.changed(now=True)
    return state

@app.delete('/api/books/{bid}/share')
def stop_share(bid: int, uid=Depends(auth)):
    with engine.connect() as c:
        own_book(c, bid, uid)
        row = share_row(c, bid)
    if row:
        # The copy on the site goes first; a share left there would stay open.
        try:
            web_share.remove(row)
        except web_share.ShareError as error:
            raise HTTPException(502, f'공유를 끝내지 못했습니다. {error}')
        with engine.begin() as c:
            c.execute(delete(shares).where(shares.c.book_id == bid))
    return {'shared': False}

def erase_book_rows(bid, uid, title):
    """족보와 거기에 딸린 행을 지우고, 지울 파일 이름을 돌려줍니다.

    관계와 사진은 사람을 거쳐 cascade로도 지워지지만, relations.target_id에는 색인이
    없어 사람 한 명마다 관계 표 전체를 훑습니다. 30만 명 족보라면 끝나지 않으므로
    외래키 검사를 잠시 끄고 딸린 행을 한 번씩 직접 지웁니다."""
    if engine.dialect.name != 'sqlite':
        with engine.begin() as c:
            ids = select(persons.c.id).where(persons.c.book_id == bid)
            keys = list(c.execute(select(files.c.storage_key).where(files.c.person_id.in_(ids))).scalars())
            keys += list(c.execute(select(scans.c.storage_key).where(scans.c.book_id == bid)).scalars())
            c.execute(delete(books).where(books.c.id == bid, books.c.user_id == uid))
            c.execute(deleted_books.insert().values(id=bid, user_id=uid, title=title, deleted_at=int(time.time())))
        return keys
    people = 'SELECT id FROM persons WHERE book_id = ?'
    raw = engine.raw_connection()
    try:
        cur = raw.cursor()
        cur.execute('PRAGMA foreign_keys=OFF')
        try:
            keys = [r[0] for r in cur.execute(f'SELECT storage_key FROM files WHERE person_id IN ({people})', (bid,)).fetchall()]
            keys += [r[0] for r in cur.execute('SELECT storage_key FROM scans WHERE book_id = ?', (bid,)).fetchall()]
            cur.execute(f'DELETE FROM relations WHERE source_id IN ({people}) OR target_id IN ({people})', (bid, bid))
            cur.execute('DELETE FROM relation_log WHERE book_id = ?', (bid,))
            cur.execute(f'DELETE FROM files WHERE person_id IN ({people})', (bid,))
            cur.execute('DELETE FROM scans WHERE book_id = ?', (bid,))
            cur.execute('DELETE FROM shares WHERE book_id = ?', (bid,))
            cur.execute('DELETE FROM persons WHERE book_id = ?', (bid,))
            cur.execute('DELETE FROM family_books WHERE id = ? AND user_id = ?', (bid, uid))
            cur.execute('INSERT INTO deleted_books (id, user_id, title, deleted_at) VALUES (?, ?, ?, ?)',
                        (bid, uid, title, int(time.time())))
            raw.commit()
        except Exception:
            raw.rollback()
            raise
        finally:
            cur.execute('PRAGMA foreign_keys=ON')
    finally:
        raw.close()
    return keys

@app.delete('/api/books/{bid}')
def remove_book(bid: int, uid=Depends(auth)):
    """족보 하나를 지웁니다. 지우기 직전의 족보를 백업으로 남겨 불러오기로 되살릴 수
    있게 하고(사진과 족보 이미지는 남지 않음), 가족에게 보낸 공유본은 먼저 내립니다."""
    with engine.connect() as c:
        own_book(c, bid, uid)
        detail = book_detail(c, bid, uid)
        row = share_row(c, bid)
    backup = write_backup(detail)
    if row:
        try:
            web_share.remove(row)
        except web_share.ShareError as error:
            raise HTTPException(502, f'가족에게 보낸 공유를 끝내지 못해 족보를 지우지 않았습니다. {error}')
    from backend import printing
    for job in list(printing.JOBS.values()):
        if job.book_id == bid and job.stage not in ('done', 'error'):
            job.cancel()
    keys = erase_book_rows(bid, uid, detail['title'])
    for key in keys:
        (UPLOADS / key).unlink(missing_ok=True)
        for thumb in (UPLOADS / 'thumbs').glob(f'{Path(key).stem}-*.jpg'):
            thumb.unlink(missing_ok=True)
    return {'ok': True, 'backup': backup.name}

# ── 내보내기 · 불러오기 ─────────────────────────────────────
# A book goes out as GEDCOM (for other genealogy programs) or as an Excel tree,
# and comes in from either. A file is read first and shown; nothing is filed
# until the reading is sent back, and then as a new book, all or nothing.

def attachment(content, media_type, name):
    from urllib.parse import quote
    ascii_name = re.sub(r'[^A-Za-z0-9._-]', '_', name) or 'jocbo'
    return Response(content, media_type=media_type, headers={
        'Content-Disposition': f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"})

def file_stem(title):
    return re.sub(r'[\\/:*?"<>|\r\n]+', ' ', title or '').strip()[:80] or '족보'

@app.get('/api/books/{bid}/export')
def export_book(bid: int, format: Literal['xlsx', 'ged'] = 'xlsx', uid=Depends(auth)):
    with engine.begin() as c:
        detail = book_detail(c, bid, uid)
        # The file carries this key, so that once edited it can be brought back
        # into this book (기존 족보에 반영) rather than only as a new one.
        if not detail['book_key']:
            detail['book_key'] = secrets.token_hex(12)
            c.execute(books.update().where(books.c.id == bid).values(book_key=detail['book_key']))
    stem = file_stem(detail['title'])
    if format == 'ged':
        return attachment(exchange.gedcom(detail).encode('utf-8'), 'text/plain; charset=utf-8', stem + '.ged')
    return attachment(exchange.tree_xlsx(detail), XLSX, stem + ' 가계도.xlsx')

XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@app.get('/api/import/template')
def import_template(format: Literal['xlsx', 'ged'] = 'xlsx', uid=Depends(auth)):
    if format == 'ged':
        return attachment(exchange.template_gedcom().encode('utf-8'), 'text/plain; charset=utf-8', 'GEDCOM 양식.ged')
    return attachment(exchange.template_xlsx(), XLSX, '가계도 양식.xlsx')

@app.post('/api/import/preview')
async def import_preview(file: UploadFile, uid=Depends(auth)):
    data = await file.read(MAX_IMPORT + 1)
    if len(data) > MAX_IMPORT:
        raise HTTPException(413, f'파일은 {MAX_IMPORT // (1024 * 1024)}MB까지 불러올 수 있습니다.')
    if not data:
        raise HTTPException(400, '빈 파일입니다.')
    return preview_family(file.filename, data, uid)

# ── 백업 ──
# Before a file changes a book, the book is saved as GEDCOM in backups/, named
# <book id>_<title>_<time>.ged. The id keeps one account from seeing another's
# backups where several share a server.
BACKUP_NAME = re.compile(r'(\d+)_(.+)_(\d{8})-(\d{6})\.ged')

def backup_folder():
    return UPLOADS.parent / 'backups'

def own_backups(c, uid):
    ids = set(c.execute(select(books.c.id).where(books.c.user_id == uid)).scalars())
    # 지운 족보의 백업도 주인에게 보여, 불러오기로 되살릴 수 있게 합니다.
    ids |= set(c.execute(select(deleted_books.c.id).where(deleted_books.c.user_id == uid)).scalars())
    found = []
    if backup_folder().is_dir():
        for path in backup_folder().iterdir():
            match = BACKUP_NAME.fullmatch(path.name)
            if match and int(match[1]) in ids:
                day, clock = match[3], match[4]
                found.append({'name': path.name, 'title': match[2], 'book_id': int(match[1]),
                              'time': f'{day[:4]}-{day[4:6]}-{day[6:]} {clock[:2]}:{clock[2:4]}'})
    return sorted(found, key=lambda b: (b['time'], b['name']), reverse=True)

@app.get('/api/backups')
def list_backups(uid=Depends(auth)):
    with engine.connect() as c:
        return own_backups(c, uid)

class BackupName(Input):
    name: str = Field(min_length=1, max_length=255)

@app.post('/api/import/backup')
def import_backup(data: BackupName, uid=Depends(auth)):
    with engine.connect() as c:
        if data.name not in {b['name'] for b in own_backups(c, uid)}:
            raise HTTPException(404, '백업 파일을 찾을 수 없습니다.')
    return preview_family(data.name, (backup_folder() / data.name).read_bytes(), uid)

def preview_family(name, data, uid):
    try:
        family = exchange.read_family(name, data)
    except exchange.ExchangeError as error:
        raise HTTPException(400, str(error))
    # 이 프로그램에서 내보낸 파일이면 원래 족보를 찾아, 반영하면 무엇이 바뀌는지 먼저 계산해 둡니다.
    # 다른 파일은 화면에서 반영할 족보를 고르면 그때 계산합니다(merge_preview).
    family['target'] = None
    if family.get('book_key') and not family['errors']:
        with engine.connect() as c:
            bid = c.execute(select(books.c.id).where(books.c.user_id == uid, books.c.book_key == family['book_key'])).scalar()
            if bid is not None:
                detail = book_detail(c, bid, uid)
                plan = exchange.merge_plan(detail, family, by_number=True)
                plan.pop('matched')
                family['target'] = {'id': bid, 'title': detail['title'], 'plan': plan}
    return family

# 30만 명 족보: 한 사람에 기록이 길면 400바이트쯤이라 약 120MB.
MAX_IMPORT = 200 * 1024 * 1024
PERSON_COLUMNS = [field for field, _ in exchange.PERSON_FIELDS]

BOOK_STYLE_MAX = 200000

def good_style(value):
    if not value:
        return True
    try:
        return isinstance(json.loads(value), dict)
    except ValueError:
        return False

class ImportPerson(Person):
    key: str = Field(min_length=1, max_length=40)
    id: int | None = None
    # 파일에 실제로 있는 칸. None이면 모든 칸이 있는 것으로 봅니다.
    present: list[Literal[tuple(PERSON_COLUMNS)]] | None = None
    # 백업·내보낸 파일에 담긴 족보책 글자 모양. 읽을 수 없는 것은 버립니다.
    book_style: str = Field(default='', max_length=BOOK_STYLE_MAX)
    # 가계도에서 바꾼 형제 순서. 0은 바꾸지 않음.
    sibling_order: int = Field(default=0, ge=0, le=exchange.MAX_PEOPLE)
    # 배우자 자리에서 떨어진 사람(백업·내보낸 파일에 적힌 표시).
    spouse_out: bool = False

    @model_validator(mode='after')
    def style(self):
        if not good_style(self.book_style):
            self.book_style = ''
        return self

class ImportFamily(Input):
    book: Book
    book_key: str = Field(default='', max_length=32)
    people: list[ImportPerson] = Field(min_length=1, max_length=exchange.MAX_PEOPLE)
    # 부모-자녀: [부모, 자녀, 입양 0/1]. 배우자: [한 사람, 다른 사람, 혼인 순서(0은 모름)].
    parents: list[tuple[str, str] | tuple[str, str, int]] = Field(default=[], max_length=exchange.MAX_PEOPLE * 4)
    spouses: list[tuple[str, str] | tuple[str, str, int]] = Field(default=[], max_length=exchange.MAX_PEOPLE * 4)

def checked_family(data):
    """불러올 사람과 관계를 검사하고 세를 맞춥니다."""
    keys = [p.key for p in data.people]
    if len(set(keys)) != len(keys):
        raise HTTPException(400, '같은 번호의 인물이 둘 이상 있습니다.')
    known = set(keys)
    if any(link[0] not in known or link[1] not in known for link in data.parents + data.spouses):
        raise HTTPException(400, '관계가 가리키는 인물을 찾지 못했습니다.')
    people = [p.model_dump() for p in data.people]
    parents, spouses = {}, {}
    for a, b, *rest in data.parents:
        if a != b:
            parents[(a, b)] = max(parents.get((a, b), 0), int(bool(rest and rest[0])))
    for a, b, *rest in data.spouses:
        if a != b:
            pair = tuple(sorted((a, b)))
            order = int(rest[0]) if rest else 0
            if pair not in spouses or (not spouses[pair] and order):
                spouses[pair] = order
    parents = [(a, b, adopted) for (a, b), adopted in sorted(parents.items())]
    spouses = [(a, b, order) for (a, b), order in sorted(spouses.items())]
    try:
        exchange.settle_generations(people, parents, spouses)
    except exchange.ExchangeError as error:
        raise HTTPException(400, str(error))
    return people, parents, spouses

def write_backup(detail):
    """반영하기 직전의 족보를 GEDCOM으로 저장해 둡니다."""
    folder = backup_folder()
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{detail['id']}_{file_stem(detail['title'])}_{time.strftime('%Y%m%d-%H%M%S')}.ged"
    path.write_text(exchange.gedcom(detail), encoding='utf-8')
    return path

def plan_for(c, bid, uid, data, people, parents, spouses):
    detail = book_detail(c, bid, uid)
    # 이 족보에서 내보낸 파일이면 번호로, 아니면 이름·세·부모로 같은 사람을 찾습니다.
    by_number = bool(detail['book_key']) and data.book_key == detail['book_key']
    plan = exchange.merge_plan(detail, {'people': people, 'parents': parents, 'spouses': spouses}, by_number=by_number)
    return detail, plan

@app.post('/api/books/{bid}/merge/preview')
def merge_preview(bid: int, data: ImportFamily, uid=Depends(auth)):
    """고른 족보에 이 파일을 반영하면 무엇이 바뀌는지(저장하지 않음)."""
    people, parents, spouses = checked_family(data)
    with engine.connect() as c:
        detail, plan = plan_for(c, bid, uid, data, people, parents, spouses)
    plan.pop('matched')
    return {'id': bid, 'title': detail['title'], 'plan': plan}

@app.post('/api/books/{bid}/merge')
def merge_into_book(bid: int, data: ImportFamily, uid=Depends(auth)):
    """파일의 내용을 기존 족보에 반영합니다.

    같은 사람은 번호(또는 이름·세·부모)로 찾습니다. 같은 내용은 그대로, 다른 내용은 파일대로
    고치고, 파일에 있는 칸이 비어 있으면 지웁니다. 족보에 없는 사람은 추가하고, 파일에 없는
    사람은 지우지 않습니다. 파일에 있는 사람끼리의 관계(혼인 순서, 입양 포함)는 파일대로
    맞춥니다. 반영 직전의 족보는 백업하고, 전부 반영되거나 하나도 반영되지 않습니다.
    """
    people, parents, spouses = checked_family(data)
    with engine.begin() as c:
        detail, plan = plan_for(c, bid, uid, data, people, parents, spouses)
        room_for(c, uid, len(plan['added']))
        backup = write_backup(detail)
        ids = dict(plan['matched'])
        old_bongwan = {p['id']: p['bon_gwan'] for p in detail['persons']}
        for person in people:
            # 金海와 김해(金海)처럼 적는 모양만 다른 본관은 족보에 적힌 그대로 둡니다.
            if person['key'] in ids and same_bongwan(old_bongwan.get(ids[person['key']]), person['bon_gwan']):
                person['bon_gwan'] = old_bongwan[ids[person['key']]]
            fields = PERSON_COLUMNS if person['key'] not in ids or person.get('present') is None else person['present']
            values = {field: person[field] for field in PERSON_COLUMNS if field in fields}
            if person['key'] in ids:
                if values.get('gender') == '미상':
                    values.pop('gender')  # 모른다는 뜻이지 지우라는 뜻이 아닙니다.
                if person.get('book_style'):
                    values['book_style'] = person['book_style']
                if person.get('sibling_order'):
                    values['sibling_order'] = person['sibling_order']
                if values:
                    c.execute(persons.update().where(persons.c.id == ids[person['key']]).values(**values))
            else:
                values = {field: person[field] for field in [*PERSON_COLUMNS, 'book_style', 'sibling_order']}
                ids[person['key']] = c.execute(persons.insert().values(book_id=bid, **values)).inserted_primary_key[0]
        # 파일에 "배우자에게서 떨어진 사람"으로 적힌 사람은 기록에 남깁니다(이미 그런 사람은 그대로).
        out = set(spouse_out_ids(c, bid))
        for person in people:
            if person.get('spouse_out') and ids[person['key']] not in out:
                log_relation(c, bid, ids[person['key']], 'out', 'import')
        # The links are found through the book, not by lists of ids: SQLite takes
        # at most 32,766 values in one statement, and a file of 23,519 people
        # reflected into its book was refused.
        inside = set(plan['matched'].values())
        if inside:
            gone = [r.id for r in c.execute(select(relations.c.id, relations.c.source_id, relations.c.target_id)
                                            .where(relations.c.source_id.in_(in_book(bid))))
                    if r.source_id in inside and r.target_id in inside]
            for at in range(0, len(gone), 500):
                c.execute(delete(relations).where(relations.c.id.in_(gone[at:at + 500])))
        kept = {(r['kind'], r['source_id'], r['target_id'])
                for r in c.execute(select(relations).where(relations.c.source_id.in_(in_book(bid)) | relations.c.target_id.in_(in_book(bid)))).mappings()}
        for a, b, order in spouses:
            x, y = sorted((ids[a], ids[b]))
            if ('spouse', x, y) not in kept:
                c.execute(relations.insert().values(source_id=x, target_id=y, kind='spouse', marriage_order=order))
            elif order:
                c.execute(relations.update().where(relations.c.source_id == x, relations.c.target_id == y,
                                                   relations.c.kind == 'spouse').values(marriage_order=order))
        for a, b, adopted in parents:
            if ('parent', ids[a], ids[b]) not in kept:
                c.execute(relations.insert().values(source_id=ids[a], target_id=ids[b], kind='parent', adopted=adopted))
        # 반영한 뒤에도 족보 전체가 맞아야 합니다: 순환이 없고, 자녀는 부모보다 아래 세대.
        everyone = [{'key': str(p['id']), 'generation': p['generation'], 'korean_name': p['korean_name'], 'hanja_name': p['hanja_name']}
                    for p in c.execute(select(persons.c.id, persons.c.generation, persons.c.korean_name, persons.c.hanja_name)
                                       .where(persons.c.book_id == bid)).mappings()]
        links = list(c.execute(select(relations).where(relations.c.source_id.in_(in_book(bid)))).mappings())
        before = {p['key']: p['generation'] for p in everyone}
        try:
            exchange.settle_generations(everyone, [(str(r['source_id']), str(r['target_id'])) for r in links if r['kind'] == 'parent'],
                                        [(str(r['source_id']), str(r['target_id'])) for r in links if r['kind'] == 'spouse'])
        except exchange.ExchangeError as error:
            raise HTTPException(400, str(error))
        for p in everyone:
            if p['generation'] != before[p['key']]:
                c.execute(persons.update().where(persons.c.id == int(p['key'])).values(generation=p['generation']))
    return {'id': bid, 'added': len(plan['added']), 'changed': len(plan['changed']), 'erased': len(plan['erased']),
            'backup': backup.name}

@app.post('/api/books/import', status_code=201)
def import_book(data: ImportFamily, uid=Depends(auth)):
    people, parents, spouses = checked_family(data)
    with engine.begin() as c:
        room_for(c, uid, len(people))
        values = data.book.model_dump()
        values['volume'] = values['volume'] or '1'
        bid = c.execute(books.insert().values(id=next_book_id(c), user_id=uid, **values)).inserted_primary_key[0]
        ids = {}
        for person in people:
            ids[person['key']] = c.execute(persons.insert().values(
                book_id=bid, **{field: person[field] for field in [*PERSON_COLUMNS, 'book_style', 'sibling_order']})).inserted_primary_key[0]
            if person.get('spouse_out'):
                log_relation(c, bid, ids[person['key']], 'out', 'import')
        for a, b, order in spouses:
            x, y = sorted((ids[a], ids[b]))
            c.execute(relations.insert().values(source_id=x, target_id=y, kind='spouse', marriage_order=order))
        for a, b, adopted in parents:
            c.execute(relations.insert().values(source_id=ids[a], target_id=ids[b], kind='parent', adopted=adopted))
    return {'id': bid, 'people': len(people)}

@app.post('/api/books/{bid}/persons', status_code=201)
def add_person(bid: int, data: Person, uid=Depends(auth)):
    with engine.begin() as c:
        own_book(c, bid, uid)
        room_for(c, uid, 1)
        return {'id': c.execute(persons.insert().values(book_id=bid, **data.model_dump())).inserted_primary_key[0]}

# What counts as nothing on record yet, per column. A clearer reading of a page
# may fill these in; it may never write over something already there.
BLANK = {'hanja_name': '', 'bon_gwan': '', 'birth_date': '', 'death_date': '', 'note': '', 'gender': '미상', 'birth_cal': '', 'death_cal': ''}

# The words a note item begins with, of which a person has one: a second 父 is a
# misreading of the first, not news.
# A grave is one place too: the one on record, perhaps set right by hand, is
# kept over another reading of it.
NOTE_LABELS = {'父', '夫', '字', '初名', '一名', '號', '諱', '墓', '墓는'}

def merged_note(old, new):
    """The note on record with the items of a new reading it lacks added on.

    Items are the parts between · or on lines of their own. An item counts as
    said already when, readings in brackets and spacing aside, the old note
    holds it: 父 敬鎭 is in 父 敬鎭(경진).
    """
    import re
    bare = lambda text: re.sub(r'[\s·]|[(（][^)）]*[)）]', '', text)
    held = bare(old)
    # A reading's 父 or 字 where the note already names one is another reading
    # of the same thing, and more likely the misread one: it is not added.
    # 墓는 and 墓 are the one label.
    head = lambda item: item.split()[0].removesuffix('는') if item.split() else ''
    said = {head(item.strip()) for item in re.split(r'\s*·\s*|\n', old)}
    extra = [item.strip() for item in re.split(r'\s*·\s*|\n', new)
             if item.strip() and bare(item) and bare(item) not in held
             and not (head(item.strip()) in NOTE_LABELS and head(item.strip()) in said)]
    return old + ''.join('\n' + item for item in extra) if extra else old

@app.post('/api/books/{bid}/persons/bulk', status_code=201)
def add_people(bid: int, data: PersonBatch, uid=Depends(auth)):
    # A page is read as a whole. One bad line must not leave half a page filed,
    # so the lot goes in together or not at all.
    added, filled = [], []
    with engine.begin() as c:
        own_book(c, bid, uid)
        room_for(c, uid, sum(line.id is None for line in data.people))
        for line in data.people:
            values = line.model_dump(exclude={'id', 'replace'})
            if line.id is None:
                added.append(c.execute(persons.insert().values(book_id=bid, **values)).inserted_primary_key[0])
                continue
            row = c.execute(select(persons).where(persons.c.id == line.id, persons.c.book_id == bid)).mappings().first()
            if not row:
                raise HTTPException(404, '고쳐 쓸 인물을 이 족보에서 찾을 수 없습니다.')
            if line.replace:
                fill = {name: value for name, value in values.items() if value != row[name]}
                if fill:
                    c.execute(persons.update().where(persons.c.id == line.id).values(**fill))
                filled.append({'id': line.id, 'fields': sorted(fill)})
                continue
            # 세대 and 한글명 are what the line was matched on, so a reading never
            # moves them; everything else is filled only where nothing was known.
            fill = {name: values[name] for name, blank in BLANK.items()
                    if values.get(name) and values[name] != blank and row[name] == blank}
            # A note already on record keeps all it says, and gains whatever the
            # reading found that it does not say yet.
            if values.get('note') and row['note'] and 'note' not in fill:
                merged = merged_note(row['note'], values['note'])
                if merged != row['note']:
                    fill['note'] = merged
            if fill:
                c.execute(persons.update().where(persons.c.id == line.id).values(**fill))
            filled.append({'id': line.id, 'fields': sorted(fill)})
    return {'added': added, 'filled': filled}

@app.put('/api/persons/{pid}')
def edit_person(pid: int, data: Person, uid=Depends(auth)):
    with engine.begin() as c:
        own_person(c, pid, uid)
        c.execute(persons.update().where(persons.c.id == pid).values(**data.model_dump()))
    return {'ok': True}

class BookStyles(Input):
    styles: dict[int, str] = Field(max_length=exchange.MAX_PEOPLE)

@app.put('/api/books/{bid}/book-styles')
def save_book_styles(bid: int, data: BookStyles, uid=Depends(auth)):
    """족보책에서 드래그해 바꾼 글자 모양. 사람의 기록은 건드리지 않습니다."""
    if any(len(style) > BOOK_STYLE_MAX or not good_style(style) for style in data.styles.values()):
        raise HTTPException(400, '글자 모양을 저장할 수 없습니다.')
    with engine.begin() as c:
        own_book(c, bid, uid)
        for pid, style in data.styles.items():
            c.execute(persons.update().where(persons.c.id == pid, persons.c.book_id == bid).values(book_style=style))
    return {'ok': True}

class SiblingOrder(Input):
    # 인물 번호 → 형제 가운데 몇 번째(1부터). 0은 처음 순서.
    orders: dict[int, int] = Field(min_length=1, max_length=500)

@app.put('/api/books/{bid}/sibling-order')
def save_sibling_order(bid: int, data: SiblingOrder, uid=Depends(auth)):
    """가계도에서 바꾼 형제 순서. 부모가 같은 사람들끼리만 바꿀 수 있고 관계는 건드리지 않습니다."""
    if any(order < 0 or order > 500 for order in data.orders.values()):
        raise HTTPException(400, '형제 순서를 저장할 수 없습니다.')
    with engine.begin() as c:
        own_book(c, bid, uid)
        parents = {pid: set() for pid in data.orders}
        for r in c.execute(select(relations.c.source_id, relations.c.target_id).where(
                relations.c.kind == 'parent', relations.c.target_id.in_(list(data.orders)), relations.c.source_id.in_(in_book(bid)))):
            parents[r.target_id].add(r.source_id)
        # 아버지만, 또는 어머니만 적힌 형제도 같은 집입니다.
        known = list(set().union(*parents.values()))
        for r in c.execute(select(relations.c.source_id, relations.c.target_id).where(
                relations.c.kind == 'spouse', relations.c.source_id.in_(known) | relations.c.target_id.in_(known))):
            for group in parents.values():
                if {r.source_id, r.target_id} & group:
                    group.update((r.source_id, r.target_id))
        if not set.intersection(*parents.values()):
            raise HTTPException(400, '부모가 같은 형제끼리만 순서를 바꿀 수 있습니다.')
        for pid, order in data.orders.items():
            c.execute(persons.update().where(persons.c.id == pid, persons.c.book_id == bid).values(sibling_order=order))
    return {'ok': True}

@app.delete('/api/books/{bid}/book-styles')
def reset_book_styles(bid: int, uid=Depends(auth)):
    with engine.begin() as c:
        own_book(c, bid, uid)
        c.execute(persons.update().where(persons.c.book_id == bid, persons.c.book_style != '').values(book_style=''))
    return {'ok': True}

@app.delete('/api/persons/{pid}')
def remove_person(pid: int, uid=Depends(auth)):
    with engine.begin() as c:
        own_person(c, pid, uid)
        keys = list(c.execute(select(files.c.storage_key).where(files.c.person_id == pid)).scalars())
        c.execute(delete(persons).where(persons.c.id == pid))
    for key in keys:
        (UPLOADS / key).unlink(missing_ok=True)
    return {'ok': True}

@app.post('/api/relations', status_code=201)
def add_relation(data: Relation, uid=Depends(auth)):
    with engine.begin() as c:
        a, b = own_person(c, data.source_id, uid), own_person(c, data.target_id, uid)
        if a['book_id'] != b['book_id'] or a['id'] == b['id']:
            raise HTTPException(400, '같은 족보의 서로 다른 인물을 선택하세요.')
        # Serialize relation writes per book on PostgreSQL to prevent concurrent cycles.
        c.execute(select(books.c.id).where(books.c.id == a['book_id']).with_for_update())
        if data.kind == 'parent':
            # A child stands below the parent. One entered at the default 1 has
            # no generation of its own yet and takes it from the parent; one
            # already at the parent's generation or above is someone else
            # (金讚煥 30세 is no father of 金起煥 30세).
            if b['generation'] > 1 and b['generation'] <= a['generation']:
                raise HTTPException(400, f"세대가 맞지 않습니다: 부모 {a['generation']}세대, 자녀 {b['generation']}세대")
            edges = list(c.execute(select(relations).where(relations.c.kind == 'parent')).mappings())
            pending, seen = [b['id']], set()
            while pending:
                node = pending.pop()
                if node == a['id']:
                    raise HTTPException(400, '부모-자녀 관계가 순환합니다.')
                if node not in seen:
                    seen.add(node)
                    pending.extend(e['target_id'] for e in edges if e['source_id'] == node)
            c.execute(persons.update().where(persons.c.id == b['id']).values(generation=max(b['generation'], a['generation'] + 1)))
        else:
            data.source_id, data.target_id = sorted([data.source_id, data.target_id])
        try:
            rid = c.execute(relations.insert().values(**data.model_dump())).inserted_primary_key[0]
        except IntegrityError:
            raise HTTPException(409, '이미 등록된 관계입니다.')
        # 배우자로 다시 이으면 "배우자에게서 떨어진 사람" 표시를 거둡니다(어느 창에서 이었든 같게).
        if data.kind == 'spouse':
            out = set(spouse_out_ids(c, a['book_id']))
            for one, other in ((a['id'], b['id']), (b['id'], a['id'])):
                if one in out:
                    log_relation(c, a['book_id'], one, 'back', 'spouse_join', other)
    return {'id': rid}

class SpouseOut(Input):
    on: bool
    reason: Literal['spouse_cut', 'spouse_join', 'parent_cut', 'undo', 'migrate'] = 'spouse_cut'
    other_id: int | None = None

@app.post('/api/persons/{pid}/spouse-out')
def mark_spouse_out(pid: int, data: SpouseOut, uid=Depends(auth)):
    """배우자 자리에서 떨어진 사람 표시를 켜고 끕니다. 지금과 같으면 기록을 더하지 않습니다."""
    with engine.begin() as c:
        person = own_person(c, pid, uid)
        out = pid in spouse_out_ids(c, person['book_id'])
        if out != data.on:
            log_relation(c, person['book_id'], pid, 'out' if data.on else 'back', data.reason, data.other_id)
        return {'spouse_out': spouse_out_ids(c, person['book_id'])}

class RelationDetail(Input):
    # 배우자 관계: 혼인 순서(1 본처, 2 이후 후처, 0 등록 순서). 부모-자녀 관계: 입양 여부.
    marriage_order: int | None = Field(default=None, ge=0, le=20)
    adopted: bool | None = None

@app.put('/api/relations/{rid}')
def edit_relation(rid: int, data: RelationDetail, uid=Depends(auth)):
    with engine.begin() as c:
        row = c.execute(select(relations).where(relations.c.id == rid)).mappings().first()
        if not row:
            raise HTTPException(404, '관계가 없습니다.')
        own_person(c, row['source_id'], uid)
        values = {}
        if data.marriage_order is not None:
            if row['kind'] != 'spouse':
                raise HTTPException(400, '혼인 순서는 배우자 관계에만 정할 수 있습니다.')
            values['marriage_order'] = data.marriage_order
        if data.adopted is not None:
            if row['kind'] != 'parent':
                raise HTTPException(400, '입양 여부는 부모-자녀 관계에만 정할 수 있습니다.')
            values['adopted'] = int(data.adopted)
        if values:
            c.execute(relations.update().where(relations.c.id == rid).values(**values))
    return {'ok': True}

@app.delete('/api/relations/{rid}')
def remove_relation(rid: int, uid=Depends(auth)):
    with engine.begin() as c:
        row = c.execute(select(relations).where(relations.c.id == rid)).mappings().first()
        if not row:
            raise HTTPException(404, '관계가 없습니다.')
        own_person(c, row['source_id'], uid)
        c.execute(delete(relations).where(relations.c.id == rid))
        # 다른 부모에게 옮겨 가면 앞 집에서 정한 형제 순서는 쓰지 않습니다.
        if row['kind'] == 'parent':
            c.execute(persons.update().where(persons.c.id == row['target_id']).values(sibling_order=0))
    return {'ok': True}

SIGNATURES = {'.pdf': b'%PDF-', '.png': b'\x89PNG\r\n\x1a\n', '.jpg': b'\xff\xd8\xff', '.jpeg': b'\xff\xd8\xff'}
# A scan of a whole page is larger than a portrait, so it is given more room.
async def stored_upload(file: UploadFile, limit):
    name = Path((file.filename or 'file').replace('\\', '/')).name[:255]
    suffix = Path(name).suffix.lower()
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f'파일은 {limit // (1024 * 1024)}MB 이하만 가능합니다.')
    if suffix not in SIGNATURES or not data.startswith(SIGNATURES[suffix]):
        raise HTTPException(400, 'PNG, JPG, PDF 파일만 업로드할 수 있습니다.')
    key = secrets.token_hex(24) + suffix
    (UPLOADS / key).write_bytes(data)
    return name, key

# A PNG or a JPG is handed back as the picture it was checked to be, so it can be
# shown rather than downloaded; a PDF stays an attachment, since a PDF can carry
# more than it shows.
def served(row, key_column='storage_key'):
    suffix = Path(row[key_column]).suffix.lower()
    kinds = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'}
    if suffix in kinds:
        return FileResponse(UPLOADS / row[key_column], media_type=kinds[suffix],
                            headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-cache'})
    return FileResponse(UPLOADS / row[key_column], filename=row['name'],
                        media_type='application/octet-stream',
                        headers={'X-Content-Type-Options': 'nosniff'})

@app.post('/api/books/{bid}/scans', status_code=201)
async def upload_scan(bid: int, file: UploadFile, uid=Depends(auth)):
    with engine.connect() as c:
        own_book(c, bid, uid)
    name, key = await stored_upload(file, 20 * 1024 * 1024)
    try:
        with engine.begin() as c:
            own_book(c, bid, uid)
            sid = c.execute(scans.insert().values(book_id=bid, name=name, storage_key=key)).inserted_primary_key[0]
    except Exception:
        (UPLOADS / key).unlink(missing_ok=True)
        raise
    return {'id': sid, 'name': name}

class ClaudeKey(Input):
    key: str = Field(default='', max_length=300)

@app.get('/api/claude')
def claude_status(uid=Depends(auth)):
    from backend import claude_read
    return {'available': claude_read.available(), 'configured': bool(claude_read.stored_key())}

@app.put('/api/claude/key')
def claude_key(data: ClaudeKey, uid=Depends(auth)):
    # The key is tried against Anthropic before it is kept, so a mistyped one
    # is caught here rather than on the first reading.
    from backend import claude_read
    if not claude_read.available():
        raise HTTPException(503, 'anthropic 꾸러미가 설치되어 있지 않습니다. start.bat을 다시 실행해 주세요.')
    if data.key:
        import anthropic
        try:
            claude_read.check_key(data.key)
        except anthropic.AuthenticationError:
            raise HTTPException(400, 'API 키가 올바르지 않습니다.')
        except anthropic.APIConnectionError:
            raise HTTPException(502, 'Anthropic에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')
    claude_read.save_key(data.key)
    return {'configured': bool(data.key)}

def claude_reading(path, book):
    import anthropic
    from backend import claude_read
    if not claude_read.available():
        raise HTTPException(503, 'anthropic 꾸러미가 설치되어 있지 않습니다. start.bat을 다시 실행해 주세요.')
    try:
        return claude_read.read(path, dict(book))
    except anthropic.AuthenticationError:
        raise HTTPException(401, 'Claude API 키가 없거나 올바르지 않습니다. 키를 다시 넣어 주세요.')
    except anthropic.PermissionDeniedError:
        raise HTTPException(403, '이 API 키로는 Claude를 쓸 수 없습니다.')
    except anthropic.RateLimitError:
        raise HTTPException(429, 'Claude 사용량 한도에 걸렸습니다. 잠시 뒤 다시 해 주십시오.')
    except anthropic.APIConnectionError:
        raise HTTPException(502, 'Anthropic에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')
    except anthropic.APIStatusError as problem:
        raise HTTPException(502, f'Claude 판독 실패 ({problem.status_code}): {problem.message}')

@app.post('/api/scans/{sid}/read')
def read_page(sid: int, reader: str = Query('', alias='engine'), uid=Depends(auth)):
    # The reading is only ever a proposal: it is handed back for correction and
    # nothing is written to the record here.
    from backend import readscan
    if reader != 'claude' and not readscan.available():
        raise HTTPException(503, '판독기가 설치되어 있지 않습니다. requirements.txt의 rapidocr-onnxruntime을 설치해 주세요.')
    with engine.connect() as c:
        row = c.execute(select(scans).where(scans.c.id == sid)).mappings().first()
        if not row:
            raise HTTPException(404, '스캔이 없습니다.')
        book = own_book(c, row['book_id'], uid)
    if reader == 'claude':
        return claude_reading(str(UPLOADS / row['storage_key']), book)
    # The page leaves the family name off a child of the line, so it is taken
    # from the book itself.
    surname = (book['clan_name'] or '').replace('氏', '').strip()[:1]
    try:
        return readscan.read(str(UPLOADS / row['storage_key']), surname=surname)
    except Exception as problem:
        raise HTTPException(500, f'판독하지 못했습니다: {problem}')

@app.get('/api/scans/{sid}')
def read_scan(sid: int, uid=Depends(auth)):
    with engine.connect() as c:
        row = c.execute(select(scans).where(scans.c.id == sid)).mappings().first()
        if not row:
            raise HTTPException(404, '스캔이 없습니다.')
        own_book(c, row['book_id'], uid)
    return served(row)

@app.delete('/api/scans/{sid}')
def remove_scan(sid: int, uid=Depends(auth)):
    with engine.begin() as c:
        row = c.execute(select(scans).where(scans.c.id == sid)).mappings().first()
        if not row:
            raise HTTPException(404, '스캔이 없습니다.')
        own_book(c, row['book_id'], uid)
        c.execute(delete(scans).where(scans.c.id == sid))
    (UPLOADS / row['storage_key']).unlink(missing_ok=True)
    return {'ok': True}

@app.post('/api/persons/{pid}/files', status_code=201)
async def upload(pid: int, file: UploadFile, uid=Depends(auth)):
    with engine.connect() as c:
        own_person(c, pid, uid)
    name, key = await stored_upload(file, 5 * 1024 * 1024)
    try:
        with engine.begin() as c:
            own_person(c, pid, uid)
            fid = c.execute(files.insert().values(person_id=pid, name=name, storage_key=key)).inserted_primary_key[0]
    except Exception:
        (UPLOADS / key).unlink(missing_ok=True)
        raise
    return {'id': fid}

@app.get('/api/files/{fid}')
def download(fid: int, size: int = Query(0, ge=0, le=1200), uid=Depends(auth)):
    with engine.connect() as c:
        row = c.execute(select(files).where(files.c.id == fid)).mappings().first()
        if not row:
            raise HTTPException(404, '파일이 없습니다.')
        own_person(c, row['person_id'], uid)
    if size:
        small = thumbnail(row['storage_key'], size)
        if small:
            # 파일을 지우고 새로 올리면 같은 번호를 다시 쓸 수 있어, 하루 동안 그대로 쓰게 두면 예전 사진이
            # 남았습니다(2026-12-25). 쓸 때마다 바뀌었는지 물어(ETag) 같으면 보관본을 씁니다.
            return FileResponse(small, media_type='image/jpeg',
                                headers={'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-cache'})
    return served(row)


def thumbnail(key, size):
    """A photo made small for a card, kept beside the uploads once it is made.

    A card shows a photo a few dozen pixels wide; sent whole, a phone's 4MB
    picture has the list, the tree and above all the print preview decode it
    at full size for every card it appears on. None when it cannot be made
    (not a picture, or Pillow missing), and the original is sent instead.
    """
    source = UPLOADS / key
    if source.suffix.lower() not in ('.png', '.jpg', '.jpeg') or not source.exists():
        return None
    small = UPLOADS / 'thumbs' / f'{source.stem}-{size}.jpg'
    if small.exists() and small.stat().st_mtime >= source.stat().st_mtime:
        return small
    try:
        from PIL import Image, ImageOps
        with Image.open(source) as picture:
            picture = ImageOps.exif_transpose(picture).convert('RGB')
            picture.thumbnail((size, size))
            small.parent.mkdir(parents=True, exist_ok=True)
            picture.save(small, 'JPEG', quality=85)
    except Exception:
        return None
    return small

@app.put('/api/files/{fid}/main')
def choose_main_photo(fid: int, uid=Depends(auth)):
    """그 인물의 대표 사진으로 정합니다. 같은 인물의 다른 사진은 대표에서 빠집니다."""
    with engine.begin() as c:
        row = c.execute(select(files).where(files.c.id == fid)).mappings().first()
        if not row:
            raise HTTPException(404, '파일이 없습니다.')
        own_person(c, row['person_id'], uid)
        if Path(row['storage_key']).suffix.lower() not in ('.png', '.jpg', '.jpeg'):
            raise HTTPException(400, '대표 사진은 PNG·JPG만 정할 수 있습니다.')
        c.execute(files.update().where(files.c.person_id == row['person_id']).values(main=0))
        c.execute(files.update().where(files.c.id == fid).values(main=1))
    return {'ok': True}

@app.delete('/api/files/{fid}/main')
def clear_main_photo(fid: int, uid=Depends(auth)):
    """대표 체크를 풉니다. 그 인물은 다시 맨 마지막에 올린 사진이 대표입니다."""
    with engine.begin() as c:
        row = c.execute(select(files).where(files.c.id == fid)).mappings().first()
        if not row:
            raise HTTPException(404, '파일이 없습니다.')
        own_person(c, row['person_id'], uid)
        c.execute(files.update().where(files.c.person_id == row['person_id']).values(main=0))
    return {'ok': True}

@app.delete('/api/files/{fid}')
def remove_file(fid: int, uid=Depends(auth)):
    with engine.begin() as c:
        row = c.execute(select(files).where(files.c.id == fid)).mappings().first()
        if not row:
            raise HTTPException(404, '파일이 없습니다.')
        own_person(c, row['person_id'], uid)
        c.execute(delete(files).where(files.c.id == fid))
    (UPLOADS / row['storage_key']).unlink(missing_ok=True)
    return {'ok': True}

# ── 인쇄 / PDF 저장(backend/printing.py) ────────────────────────
class PrintJob(BaseModel):
    kind: Literal['book', 'tree']
    book_id: int
    target: Literal['pdf', 'printer']
    printer: str = Field('', max_length=300)
    copies: int = Field(1, ge=1, le=99)
    pages: str = Field('', max_length=200)
    settings: dict[str, str] = {}
    scale: float = Field(1.0, ge=0.5, le=4.0)
    color: Literal['', 'color', 'monochrome'] = ''
    duplex: Literal['', 'simplex', 'duplexlong', 'duplexshort'] = ''
    tray: str = Field('', max_length=200)
    # 장을 다 만들기 전에 누르면 그때까지 만든 장 수(0이면 모두).
    upto: int = Field(0, ge=0, le=10_000_000)
    # 화면에서 다 만든 족보책의 장 수(모르면 0). 낼 장을 먼저 정해 필요한 장까지만 만듭니다.
    total: int = Field(0, ge=0, le=10_000_000)

def printing_here(request: Request):
    from backend import printing
    if not printing.available(request.client.host if request.client else ''):
        raise HTTPException(404, '이 PC에서는 앱이 직접 인쇄할 수 없습니다.')
    return printing

@app.get('/api/print/printers')
def print_printers(request: Request, uid=Depends(auth)):
    printing = printing_here(request)
    return {'printers': printing.printers(), 'printer_tool': printing.sumatra() is not None}

@app.get('/api/print/printer')
def print_printer(name: str, request: Request, uid=Depends(auth)):
    return printing_here(request).printer_caps(name[:300])

@app.post('/api/print')
def print_start(data: PrintJob, request: Request, uid=Depends(auth)):
    printing = printing_here(request)
    with engine.connect() as c:
        row = own_book(c, data.book_id, uid)
    if data.target == 'printer' and not data.printer:
        raise HTTPException(400, '프린터를 골라 주십시오.')
    # 족보책 인쇄 창에서 표지·속지·뒷지 한 장을 고르면 파일 이름도 그 이름으로(족보책 PDF와 섞이지 않게).
    part = {'front': '표지', 'inner': '속지', 'back': '뒷지'}.get(data.settings.get('jocbo.bookPrintWhat', '')) if data.kind == 'book' else None
    title = f"{row['title']} {part or ('가계도' if data.kind == 'tree' else '족보책')}"
    settings = {k: v for k, v in data.settings.items() if k.startswith('jocbo.')}
    job = printing.start(base=str(request.base_url), token=request.cookies.get('session', ''), kind=data.kind,
                         book_id=data.book_id, title=title, settings=settings, pages=data.pages,
                         target=data.target, printer=data.printer, copies=data.copies, scale=data.scale,
                         color=data.color, duplex=data.duplex, tray=data.tray, upto=data.upto,
                         total=data.total)
    return job.state()

@app.get('/api/print/{job_id}')
def print_state(job_id: str, request: Request, uid=Depends(auth)):
    job = printing_here(request).JOBS.get(job_id)
    if not job:
        raise HTTPException(404, '인쇄 작업을 찾을 수 없습니다.')
    return job.state()

@app.delete('/api/print/{job_id}')
def print_cancel(job_id: str, request: Request, uid=Depends(auth)):
    job = printing_here(request).JOBS.get(job_id)
    if job and job.stage not in ('done', 'error'):
        job.cancel()
    return {'ok': True}

@app.post('/api/print/{job_id}/show')
def print_show(job_id: str, request: Request, uid=Depends(auth)):
    printing = printing_here(request)
    job = printing.JOBS.get(job_id)
    if not job or not job.file:
        raise HTTPException(404, '저장한 파일이 없습니다. 다시 [PDF 저장]을 누르십시오.')
    try:
        printing.reveal(job.file)
    except FileNotFoundError as error:
        raise HTTPException(404, str(error))
    except OSError:
        raise HTTPException(500, 'PDF를 열 프로그램이 없습니다. 파일 위치: ' + job.file)
    return {'ok': True}

class FreshStatic(StaticFiles):
    """Ask the browser to revalidate every file.

    Without a Cache-Control header the browser is free to guess how long a file
    stays good, and it guesses long enough that an edited page keeps loading the
    old script until someone forces a reload.
    """

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers['Cache-Control'] = 'no-cache'
        return response


@app.get('/', include_in_schema=False)
@app.get('/index.html', include_in_schema=False)
def front_page():
    """The page, naming its script and styles by when they last changed.

    A browser that keeps an old app.js in its cache goes on running it after an
    update, however often the page is reloaded; a new name is a file it has
    never seen, so it fetches it.
    """
    front = ROOT / 'frontend'
    page = (front / 'index.html').read_text(encoding='utf-8')
    for name in ('app.js', 'style.css', 'ux.css', 'theme.css'):
        stamp = int((front / name).stat().st_mtime)
        page = page.replace(f'"{name}"', f'"{name}?v={stamp}"')
    return Response(page, media_type='text/html; charset=utf-8', headers={'Cache-Control': 'no-cache'})

app.mount('/', FreshStatic(directory=ROOT / 'frontend', html=True), name='frontend')
