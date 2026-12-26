"""인쇄 / PDF 저장을 이 PC에서 직접 합니다(2026-12-12).

브라우저 인쇄 창(window.print)은 앱 창 위에 또 하나의 창을 띄우고, 미리보기를 만드는
데 557장에 약 110초가 걸렸습니다. 여기서는 화면 밖(headless) 브라우저 하나에 탭 몇 개를
열어 장을 나눠 동시에 PDF로 만들고, 하나로 합쳐 다운로드 폴더에 저장하거나 고른
프린터로 보냅니다. 앱 창에는 앱의 인쇄 창 하나만 보입니다.

설치판처럼 서버가 이 PC에서 돌 때(Windows, 127.0.0.1)만 씁니다.
"""
import base64
import ctypes
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
from pathlib import Path

CHUNK = 30            # 한 번에 PDF로 만드는 장 수: 작을수록 진행이 자주 보입니다.
PDF_PART = 500        # 탭 하나가 printToPDF 한 번에 만드는 최대 장 수(진행이 보이고 10분 제한에 걸리지 않게).
STALL = 300           # 장 만들기가 이만큼(초) 조금도 나아가지 않으면 멈춘 것으로 봅니다.
NO_WINDOW = 0x08000000 if os.name == 'nt' else 0


def browser():
    """화면 밖 브라우저: 크롬, 없으면 엣지(desktop/launcher.py 와 같은 순서)."""
    bases = [os.environ.get(name) for name in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA')]
    places = [Path(base) / 'Google' / 'Chrome' / 'Application' / 'chrome.exe' for base in bases if base]
    places += [Path(base) / 'Microsoft' / 'Edge' / 'Application' / 'msedge.exe' for base in bases if base]
    return next((str(p) for p in places if p.exists()), None)


def sumatra():
    """프린터로 보내는 SumatraPDF: 설치 폴더(앱과 같은 곳)의 tools 에 함께 들어 있습니다."""
    root = Path(sys.executable).resolve().parent
    for place in (root / 'tools' / 'SumatraPDF.exe', root.parent / 'tools' / 'SumatraPDF.exe',
                  Path(__file__).resolve().parents[1] / 'tools' / 'SumatraPDF.exe'):
        if place.exists():
            return str(place)
    return None


def available(client_host):
    return os.name == 'nt' and client_host in ('127.0.0.1', '::1', 'localhost') and browser() is not None


def printers():
    """이 PC의 프린터와 기본 프린터. 'Microsoft Print to PDF' 같은 파일 프린터도 그대로 둡니다."""
    script = ('Get-CimInstance Win32_Printer | Select-Object Name,Default | ConvertTo-Json -Compress')
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command',
                              '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + script],
                             capture_output=True, timeout=20, creationflags=NO_WINDOW).stdout.decode('utf-8', 'replace').strip()
        rows = json.loads(out) if out else []
    except Exception:
        return []
    rows = rows if isinstance(rows, list) else [rows]
    return [{'name': r['Name'], 'default': bool(r.get('Default'))} for r in rows if r.get('Name')]


CAPS = {}


def printer_caps(name):
    """프린터가 할 수 있는 것과 지금 기본값: 컬러, 양면, 용지 공급함(드라이버가 알려 주는 이름)."""
    if name in CAPS:
        return CAPS[name]
    script = ('Add-Type -AssemblyName System.Drawing;'
              '$p=New-Object System.Drawing.Printing.PrinterSettings;$p.PrinterName=$env:JOCBO_PRINTER;'
              '@{valid=$p.IsValid;color=$p.SupportsColor;colorOn=$p.DefaultPageSettings.Color;duplex=$p.CanDuplex;'
              'duplexOn=[string]$p.Duplex;trays=@($p.PaperSources|ForEach-Object{$_.SourceName})}|ConvertTo-Json -Compress')
    caps = {'color': False, 'color_on': False, 'duplex': False, 'duplex_on': 'simplex', 'trays': []}
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command',
                              '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + script],
                             capture_output=True, timeout=20, creationflags=NO_WINDOW,
                             env={**os.environ, 'JOCBO_PRINTER': name}).stdout.decode('utf-8', 'replace').strip()
        r = json.loads(out) if out else {}
        if r.get('valid'):
            trays = r.get('trays') or []
            caps = {'color': bool(r.get('color')), 'color_on': bool(r.get('colorOn')),
                    'duplex': bool(r.get('duplex')),
                    'duplex_on': {'Vertical': 'duplexlong', 'Horizontal': 'duplexshort'}.get(r.get('duplexOn'), 'simplex'),
                    'trays': [t for t in (trays if isinstance(trays, list) else [trays]) if t]}
    except Exception:
        pass
    CAPS[name] = caps
    return caps


def print_settings(copies, color, duplex, tray, paper=''):
    """SumatraPDF -print-settings: 매수, 원래 크기, 컬러/흑백, 단면/양면, 공급함, 용지(A3를 고르면 A3)."""
    parts = [f'{max(1, int(copies))}x', 'noscale']
    if paper in ('A3', 'A4'):
        parts.append(f'paper={paper}')
    if color in ('color', 'monochrome'):
        parts.append(color)
    if duplex in ('simplex', 'duplexlong', 'duplexshort'):
        parts.append(duplex)
    tray = re.sub(r'[,"]', ' ', tray or '').strip()
    if tray:
        parts.append(f'bin={tray}')
    return ','.join(parts)


def downloads():
    """다운로드 폴더(사용자가 옮겨 두었으면 옮긴 곳)."""
    if os.name == 'nt':
        try:
            guid = (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID('374DE290-123F-4565-9164-39C4925E467B').bytes_le)
            path = ctypes.c_wchar_p()
            if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(path)) == 0:
                found = Path(path.value)
                ctypes.windll.ole32.CoTaskMemFree(path)
                if found.is_dir():
                    return found
        except Exception:
            pass
    return Path.home() / 'Downloads'


def free_name(folder, stem):
    stem = re.sub(r'[\\/:*?"<>|]+', ' ', stem).strip() or '족보'
    target = folder / f'{stem}.pdf'
    n = 2
    while target.exists():
        target = folder / f'{stem} ({n}).pdf'
        n += 1
    return target


def page_list(text, total):
    """'1-5, 8' → [1,2,3,4,5,8]. 비었으면 모든 장, 'odd'·'even'은 홀수·짝수 장.
    범위를 벗어나면 ValueError."""
    if not str(text or '').strip():
        return list(range(1, total + 1))
    if str(text).strip() in ('odd', 'even'):
        return list(range(1 if str(text).strip() == 'odd' else 2, total + 1, 2)) or [1]
    # 양면 수동(화면이 두 번에 나눠 보냄): 'odd:1-5, 8'은 적은 장 가운데 홀수 장만, 'even:'은 짝수 장만.
    m = re.fullmatch(r'(odd|even):(.*)', str(text).strip(), re.S)
    if m:
        want = 1 if m.group(1) == 'odd' else 0
        return [p for p in page_list(m.group(2), total) if p % 2 == want] or [1]
    pages = []
    for part in re.split(r'[,\s]+', str(text).strip()):
        if not part:
            continue
        m = re.fullmatch(r'(\d+)(?:-(\d+))?', part)
        if not m:
            raise ValueError(f'페이지를 알아볼 수 없습니다: {part} (예: 1-5, 8)')
        a, b = int(m.group(1)), int(m.group(2) or m.group(1))
        if a < 1 or b > total or a > b:
            raise ValueError(f'페이지는 1부터 {total}까지입니다: {part}')
        pages.extend(range(a, b + 1))
    seen = set()
    return [p for p in pages if not (p in seen or seen.add(p))]


def chunks(pages, parts=1):
    """연속한 장끼리 printToPDF 한 번 분량으로. 한 번 부를 때마다 브라우저가 문서 전체를
    다시 배치하므로(557장에서 30장씩 19번 → 150초) 잘게 나누지 않고 탭마다 두 덩이 정도로."""
    # 덩이마다 그 장만 남기고 숨기므로 장이 이어지지 않아도(홀수 장, '1-3, 8') 한 덩이로 됩니다.
    size = max(CHUNK, -(-len(pages) // max(1, parts)))
    return [pages[i:i + size] for i in range(0, len(pages), size)]


def trimmed(data, pages):
    """숨긴 장 뒤에 빈 종이가 하나 붙어 나오면 떼어 냅니다."""
    from pypdf import PdfReader, PdfWriter
    import io
    reader = PdfReader(io.BytesIO(data))
    if len(reader.pages) <= pages:
        return data
    writer = PdfWriter()
    for page in reader.pages[:pages]:
        writer.add_page(page)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class Tab:
    def __init__(self, port):
        import websocket
        # 탭마다 창을 따로 엽니다: 한 창에 탭을 여럿 두면 앞에 없는 탭은 숨은 탭이 되어 그리기가
        # 멈추고, 족보를 여는 데서 서서 PDF가 끝나지 않았습니다(2026-12-13).
        version = json.loads(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=20).read())
        browser_ws = websocket.create_connection(version['webSocketDebuggerUrl'], timeout=60, suppress_origin=True)
        try:
            browser_ws.send(json.dumps({'id': 1, 'method': 'Target.createTarget',
                                        'params': {'url': 'about:blank', 'newWindow': True}}))
            while True:
                m = json.loads(browser_ws.recv())
                if m.get('id') == 1:
                    if 'error' in m:
                        raise RuntimeError(m['error'].get('message', 'error'))
                    target = m['result']['targetId']
                    break
        finally:
            browser_ws.close()
        self.ws = websocket.create_connection(f'ws://127.0.0.1:{port}/devtools/page/{target}', timeout=600,
                                              suppress_origin=True)
        self.n = 0

    def call(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({'id': self.n, 'method': method, 'params': params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == self.n:
                if 'error' in m:
                    raise RuntimeError(m['error'].get('message', 'error'))
                return m.get('result', {})

    def js(self, expr):
        r = self.call('Runtime.evaluate', expression=expr, awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description') or 'script error')
        return r.get('result', {}).get('value')

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


class Job:
    def __init__(self, base, token, kind, book_id, title, settings, pages, target, printer, copies, scale=1.0,
                 color='', duplex='', tray='', upto=0, total=0):
        self.id = uuid.uuid4().hex
        self.upto = max(0, int(upto or 0))
        # 화면에서 다 만든 족보책의 장 수(모르면 0).
        self.known = max(0, int(total or 0))
        self.color, self.duplex, self.tray = color, duplex, tray
        self.scale = min(4.0, max(0.5, float(scale or 1)))
        self.base, self.token, self.kind, self.book_id = base.rstrip('/'), token, kind, book_id
        self.title, self.settings, self.pages_text = title, settings, pages
        self.target, self.printer, self.copies = target, printer, copies
        self.stage, self.done, self.total, self.file, self.error = 'start', 0, 0, '', ''
        self.cancelled = False
        self.proc = None
        threading.Thread(target=self.run, daemon=True).start()

    def paper(self):
        """인쇄 창에서 고른 용지(화면이 넘긴 저장소 값). A3를 고르지 않았으면 프린터 기본 그대로."""
        # 족보책은 늘 A4(2026-12-24 사장님). A3는 가계도만.
        if self.kind != 'tree':
            return ''
        return 'A3' if (self.settings or {}).get('jocbo.treePrintPaper') == 'A3' else ''

    def state(self):
        return {'id': self.id, 'stage': self.stage, 'done': self.done, 'total': self.total,
                'file': self.file, 'error': self.error}

    def cancel(self):
        self.cancelled = True
        self.stop_browser()

    def stop_browser(self):
        if self.proc and self.proc.poll() is None:
            subprocess.run(['taskkill', '/F', '/T', '/PID', str(self.proc.pid)], capture_output=True, creationflags=NO_WINDOW)

    def prepare(self, tab, run=None):
        """탭에 앱을 열고, 화면에서 쓰던 표기·보기 설정 그대로 인쇄할 장을 만들기 시작합니다.

        run: 이 탭이 맡은 장 번호들. 그 첫 장부터 마지막 장까지만 남기고 만듭니다. 만들기는 탭 안에서
        이어지고, 진행은 progress()로 읽습니다: 한 번의 호출로 다 만들 때까지 기다리면 30만 명 족보에서
        10분 제한(웹소켓)에 걸려 끊겼습니다(2026-12-13).
        """
        tab.call('Network.enable')
        tab.call('Network.setCookie', name='session', value=self.token, url=self.base)
        tab.call('Page.enable')
        # 화면과 같은 배율로: 배율이 다르면 글자 폭이 조금 달리 재어져 장 나누는 자리가
        # 바뀝니다(125% 화면 556장 → 100% 탭 557장). 같은 배율이면 재어 둔 폭도 그대로 씁니다.
        tab.call('Emulation.setDeviceMetricsOverride', width=1280, height=900,
                 deviceScaleFactor=self.scale, mobile=False)
        # 설정은 같은 주소의 저장소에 먼저 넣고 앱을 엽니다(가벼운 그림 한 장으로).
        tab.call('Page.navigate', url=self.base + '/icon.png')
        for _ in range(100):
            if tab.js('document.readyState') == 'complete':
                break
            time.sleep(0.1)
        # 지난 인쇄 때 넣은 설정은 지웁니다: 저장소를 남겨 두므로, 지금 창에 없는 설정(예: 가계도
        # 카드 항목을 기본값으로 둔 창)도 지난번 값이 그대로 쓰여 장이 다르게 나뉘었습니다.
        # 탭 여럿이 함께 하므로 모두 지웠다 넣지 않고, 이번에 없는 것만 지웁니다.
        tab.js('(s=>{for(const k of Object.keys(localStorage))if(!(k in s))try{localStorage.removeItem(k)}catch{}'
               'for(const [k,v] of Object.entries(s))try{localStorage.setItem(k,v)}catch{}})(%s)' % json.dumps(self.settings))
        tab.call('Page.navigate', url=self.base + '/?printing')
        for _ in range(300):
            if tab.js("typeof printPrepare==='function'&&document.readyState==='complete'"):
                break
            time.sleep(0.1)
        first, last = (min(run), max(run)) if run else (1, self.upto)
        # 장 아래 `n / 전체`의 전체: 알려 받은 장 수, 족보책은 그때까지 만든 장 수. 가계도의 upto는 고른 장의
        # 마지막 번호일 뿐(미리보기가 아직 만드는 중)이라 전체로 쓰지 않습니다(0이면 번호만).
        total = self.known or (self.upto if self.kind == 'book' else 0)
        tab.js("(window.printPrepared={made:0,work:0,of:0,count:null,error:''},"
               f"printPrepare({json.dumps(self.kind)},{int(self.book_id)},{int(last)},{int(first)},{int(total)})"
               ".then(n=>{printPrepared.count=n||0;},e=>{printPrepared.error=String(e&&e.message||e)||'error';}),0)")

    @staticmethod
    def progress(tab):
        return json.loads(tab.js('JSON.stringify(window.printPrepared||null)') or 'null') or {}

    def run(self):
        # 한 번에 하나만: 같은 브라우저 저장소(글꼴을 담아 둔 곳)를 씁니다.
        with RUNNING:
            self.work()

    def work(self):
        # 저장소는 남겨 둡니다: 족보 글꼴(Noto Serif KR 조각들)을 처음 한 번만 받고, 다음
        # 인쇄부터는 담아 둔 것을 씁니다(새 저장소마다 받느라 2장에 26초가 걸렸음).
        profile = Path(tempfile.gettempdir()) / 'jocbo-print-browser'
        profile.mkdir(exist_ok=True)
        port_file = profile / 'DevToolsActivePort'
        try:
            port_file.unlink(missing_ok=True)
            self.stage = 'prepare'
            self.proc = subprocess.Popen([browser(), '--headless=new', '--remote-debugging-port=0',
                                          f'--user-data-dir={profile}', '--no-first-run', '--no-default-browser-check',
                                          '--disable-extensions',
                                          # 탭 여럿 가운데 앞에 없는 탭도 멈추지 않고 장을 만들게 합니다(숨은 탭은 그리기를
                                          # 멈춰 족보를 여는 데서 서 있었음).
                                          '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
                                          '--disable-backgrounding-occluded-windows', 'about:blank'],
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
            for _ in range(200):
                if port_file.exists() and port_file.read_text().strip():
                    break
                time.sleep(0.1)
            port = int(port_file.read_text().split()[0])
            # 탭 몇 개를 한꺼번에 열어 장을 나눠 만들고 PDF로 만듭니다. 탭 수: CPU 절반까지, 최대 4개.
            workers = max(1, min(4, (os.cpu_count() or 2) // 2))
            # 족보책의 장 수를 알면(화면에서 다 만들었거나 그때까지 만든 장 수) 낼 장을 먼저 정하고, 탭마다
            # 맡은 장까지만 만듭니다: 1장만 인쇄해도 탭 넷이 46,524장을 다 만들어 십몇 분을 기다렸고, 메모리가
            # 모자라 PC가 느려졌습니다(2026-12-13 사장님, 30만 명).
            # 가계도도 같습니다(30만 명이면 약 27만 장).
            known = self.upto or self.known
            pages = page_list(self.pages_text, known) if known else None
            # 장 수를 모르면(가계도 미리보기가 아직 만드는 중에 모두·홀수·짝수) 탭마다 끝까지 같은 장을 만들게
            # 되므로 탭 하나만 씁니다: 넷이면 메모리를 네 배 먹어 PC가 멈춥니다.
            runs = chunks(pages, workers) if known else [None]
            tabs, failure = [None] * len(runs), []

            def open_tab(i):
                try:
                    t = Tab(port)
                    self.prepare(t, runs[i])
                    tabs[i] = t
                except Exception as e:
                    failure.append(e)
            ths = [threading.Thread(target=open_tab, args=(i,)) for i in range(len(runs))]
            [t.start() for t in ths]
            [t.join() for t in ths]
            if self.cancelled:
                return
            if failure or not all(tabs):
                raise failure[0] if failure else RuntimeError('인쇄할 장을 만들지 못했습니다.')
            # 다 만들 때까지 몇 초마다 진행을 묻습니다. 5분 동안 조금도 나아가지 않으면 멈춘 것으로 봅니다.
            counts, seen = [None] * len(tabs), [None] * len(tabs)
            moved = [time.time()] * len(tabs)
            while not self.cancelled and None in counts:
                shares = []
                for i, t in enumerate(tabs):
                    p = self.progress(t)
                    if p.get('error'):
                        raise RuntimeError(p['error'])
                    if p.get('count') is not None:
                        counts[i] = int(p['count'])
                        shares.append(1.0)
                        continue
                    now = (p.get('made'), p.get('work'))
                    if now != seen[i]:
                        seen[i], moved[i] = now, time.time()
                    elif time.time() - moved[i] > STALL:
                        raise RuntimeError('인쇄할 장을 만들다 멈췄습니다. 인쇄 창을 닫고 다시 눌러 주십시오.')
                    # 맡은 마지막 장까지 만든 비율과, 사람을 잰 비율 가운데 큰 쪽(재는 동안에는 장 수가 그대로임).
                    last = max(runs[i]) if runs[i] else (self.upto or 0)
                    made = (p.get('made') or 0) / last if last else 0
                    work = (p.get('work') or 0) / p['of'] if p.get('of') else 0
                    shares.append(min(1.0, max(made, work)))
                # 준비 단계의 진행(%): 가장 늦은 탭 기준.
                self.done, self.total = int(min(shares) * 100), 100
                if None in counts:
                    time.sleep(1)
            if self.cancelled:
                return
            if known:
                # 화면과 배율 등이 달라 장 수가 덜 나왔으면 있는 장까지만 냅니다.
                runs = [[n for n in run if n <= counts[i]] for i, run in enumerate(runs)]
            else:
                # 장 수를 몰랐으면(가계도 등) 모든 탭이 다 만들었습니다: 같은 장 수인 탭끼리 나눕니다.
                total = max(counts)
                if not total:
                    raise RuntimeError('인쇄할 장이 없습니다.')
                tabs = [t for i, t in enumerate(tabs) if counts[i] == total]
                pages = page_list(self.pages_text, total)
                runs = chunks(pages, len(tabs))
                tabs = tabs[:max(1, len(runs))]
            if not any(runs):
                raise RuntimeError('인쇄할 장이 없습니다.')
            self.done, self.total = 0, sum(len(run) for run in runs)
            self.stage = 'pdf'
            # 탭마다 맡은 장을 PDF_PART장씩 여러 번에 나눠 PDF로: 한 번에 만 장 넘게 부르면 오래 걸려
            # 진행이 보이지 않고 10분 제한에도 걸립니다.
            parts = [[] for _ in runs]
            lock = threading.Lock()
            failure = []

            def work(i):
                tab, run = tabs[i], runs[i]
                for at in range(0, len(run), PDF_PART):
                    if self.cancelled or failure:
                        return
                    piece = run[at:at + PDF_PART]
                    try:
                        # 이 덩이의 장만 남기고 나머지는 숨깁니다: 브라우저는 PDF를 만들 때마다
                        # 문서 전체를 다시 배치하므로, 556장 중 5장도 556장 몫의 시간이 걸렸습니다.
                        tab.js('printKeep(%s,%s)' % (json.dumps(self.kind), json.dumps(piece)))
                        r = tab.call('Page.printToPDF', preferCSSPageSize=True, printBackground=True,
                                     transferMode='ReturnAsBase64')
                    except Exception as e:
                        failure.append(e)
                        return
                    parts[i].append(trimmed(base64.b64decode(r['data']), len(piece)))
                    with lock:
                        self.done += len(piece)
            ths = [threading.Thread(target=work, args=(i,)) for i in range(len(runs)) if runs[i]]
            [t.start() for t in ths]
            [t.join() for t in ths]
            for t in tabs:
                t.close()
            self.stop_browser()
            if self.cancelled:
                return
            if failure:
                raise failure[0]
            parts = [part for share in parts for part in share]
            self.stage = 'save'
            from pypdf import PdfWriter
            import io
            writer = PdfWriter()
            for part in parts:
                writer.append(io.BytesIO(part))
            if self.target == 'pdf':
                folder = downloads()
                folder.mkdir(parents=True, exist_ok=True)
                path = free_name(folder, self.title)
            else:
                path = Path(tempfile.gettempdir()) / f'jocbo-print-{self.id}.pdf'
            with open(path, 'wb') as f:
                writer.write(f)
            self.file = str(path)
            if self.target == 'printer':
                self.stage = 'printing'
                tool = sumatra()
                if not tool:
                    raise RuntimeError('프린터로 보내는 도구가 없습니다. 우리의 족보를 다시 설치해 주십시오.')
                args = [tool, '-print-to', self.printer, '-print-settings', print_settings(self.copies, self.color, self.duplex, self.tray, self.paper()), '-silent', '-exit-when-done', str(path)]
                done = subprocess.run(args, capture_output=True, timeout=1800, creationflags=NO_WINDOW)
                if done.returncode != 0:
                    raise RuntimeError('프린터로 보내지 못했습니다. 프린터가 켜져 있는지 확인해 주십시오.')
                try:
                    os.remove(path)
                except OSError:
                    pass
                self.file = ''
            self.stage = 'done'
        except Exception as e:
            if not self.cancelled:
                self.error = str(e) or '인쇄하지 못했습니다.'
                self.stage = 'error'
        finally:
            self.stop_browser()


JOBS = {}
RUNNING = threading.Lock()


def start(**kw):
    job = Job(**kw)
    JOBS[job.id] = job
    for old in [k for k, j in JOBS.items() if j.stage in ('done', 'error') and k != job.id][:-10]:
        JOBS.pop(old, None)
    return job


def reveal(path):
    """[저장한 파일 보기]: 저장한 PDF를 PC의 PDF 프로그램으로 엽니다.

    전에는 탐색기에서 파일을 골라 보이게 했는데, 탐색기 창이 앱 창 뒤에 떠 눌러도 열리지 않는 것처럼
    보였습니다(2026-12-26 사장님)."""
    if os.name != 'nt' or not path or not Path(path).exists():
        raise FileNotFoundError('저장한 파일이 없습니다. 옮겼거나 지웠는지 확인하십시오.')
    os.startfile(str(path))
