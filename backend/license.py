"""The paid plan: a license key turns an account into the full version.

The key is bought on the checkout page and comes back on the receipt screen and
by e-mail. Putting it in registers this PC as one of the key's places (two PCs
to a key); taking it out frees that place for another PC.

Keys are checked by our own license server (share/lib/license.js on
jocbo.pages.dev), whichever shop sold them: Paddle keys (JOCBO-XXXX-...) are made
there, and keys bought from Lemon Squeezy before it closed (2027-03-31) are taken
over there the first time they come in, so they keep working afterwards.
"""
import json
import os
import urllib.error
import urllib.request

SERVER = os.getenv('JOCBO_LICENSE_SERVER', 'https://jocbo.pages.dev').rstrip('/')
# Where [정식판 구매하기] goes. The site sends /buy on to the live checkout, so a
# new checkout needs no new build (share/build.mjs).
CHECKOUT_URL = os.getenv('JOCBO_CHECKOUT_URL', 'https://jocbo.pages.dev/buy')
# The server holds keys for several programs; this one takes only its own.
PRODUCT = 'jocbo'


class LicenseError(Exception):
    # reached: 서버가 답한 확정된 거절(없는 키, PC 자리 다 참 등). False면 연결이 안 된 것입니다.
    def __init__(self, message, reached=False, body=None):
        super().__init__(message)
        self.reached = reached
        # 서버가 준 답 전체. 자리가 다 찼으면 등록된 PC 목록(pcs)이 들어 있습니다.
        self.body = body or {}


def call(action, payload):
    """POST to the license server; its Korean `detail` becomes the error text."""
    request = urllib.request.Request(
        f'{SERVER}/api/license/{action}', data=json.dumps(payload).encode(), method='POST',
        headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': 'jocbo-desktop/1.0'})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            body = json.loads(error.read() or b'{}')
        except Exception:
            body = {}
        raise LicenseError(body.get('detail') or f'라이선스 서버가 요청을 받지 않았습니다 ({error.code}).',
                           reached=400 <= error.code < 500, body=body)
    except (urllib.error.URLError, TimeoutError, OSError):
        raise LicenseError('라이선스 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주십시오.')


def activate(key, pc_name):
    """Register this PC under the key; gives back the place's id to keep."""
    body = call('activate', {'key': key.strip(), 'name': pc_name, 'product': PRODUCT})
    if not body.get('activated') or body.get('product') != PRODUCT:
        raise LicenseError(body.get('detail') or '라이선스 키를 등록하지 못했습니다.')
    return body.get('instance', '')


def deactivate(key, instance):
    body = call('deactivate', {'key': key.strip(), 'instance': instance})
    if not body.get('deactivated'):
        raise LicenseError(body.get('detail') or '등록을 풀지 못했습니다.')


def this_pc():
    """이 PC를 가리키는 값. 정식판 자료 폴더를 다른 PC에 복사해 가면 달라지므로, 키를 다시 등록하게 합니다.

    Windows가 설치될 때 정하는 MachineGuid를 씁니다(윈도우를 다시 깔면 바뀜). 읽지 못하면 PC 이름과
    네트워크 카드 번호로 대신합니다. 원래 값이 드러나지 않게 해시만 적어 둡니다.
    """
    guid = ''
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'SOFTWARE\Microsoft\Cryptography', 0,
                            winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as key:
            guid = str(winreg.QueryValueEx(key, 'MachineGuid')[0])
    except Exception:
        pass
    if not guid:
        import platform
        import uuid
        guid = f'{platform.node()}-{uuid.getnode()}'
    import hashlib
    return hashlib.sha256(('jocbo-pc:' + guid).encode()).hexdigest()[:32]


def still_valid(key, instance):
    """True: 지금도 쓸 수 있는 키. False: 서버가 확정해 거절(환불·등록 해제·없는 키).
    None: 서버에 닿지 못함 — 이때는 지금 상태를 그대로 둡니다."""
    try:
        body = call('validate', {'key': key.strip(), 'instance': instance, 'product': PRODUCT})
    except LicenseError:
        return None
    if body.get('valid') is True:
        return True
    if body.get('valid') is False:
        return False
    return None


def release(key, instance, code=''):
    """자리가 다 찼을 때, 이 PC에서 다른 PC의 등록을 풉니다. 번호 없이 부르면 서버가 구매 메일로 6자리 확인
    번호를 보내고({'code_sent', 'email'}), 그 번호와 함께 부르면 풉니다({'released'}). 30일에 2번까지."""
    payload = {'key': key.strip(), 'instance': instance, 'product': PRODUCT}
    if code:
        payload['code'] = code.strip()
    body = call('release', payload)
    if not body.get('released') and not body.get('code_sent'):
        raise LicenseError(body.get('detail') or '등록을 풀지 못했습니다.')
    return body


def resend(email):
    """키 찾기: 산 메일 주소로 키를 다시 보냅니다. 산 메일이 아니어도 같은 답(남의 키가 드러나지 않게)."""
    body = call('resend', {'email': email.strip(), 'product': PRODUCT})
    return body.get('detail') or '구매하신 메일 주소라면 키를 다시 보냈습니다.'
