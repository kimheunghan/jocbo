# 배포 체크리스트

새 버전을 내보낼 때마다 이 순서를 그대로 따릅니다. 하나라도 빠뜨리면 고객이 구 버전을 받거나, 받은 파일에서 버전을 알 수 없게 됩니다.

## 1. 버전 번호 정하기

- 형식은 `2026.10.16`처럼 `연.월.차례`입니다. 직전 버전보다 큰 번호를 씁니다.
- 같은 번호로 Store 판과 MSIX 판을 함께 만듭니다.
  - `store-v<버전>`: 홈페이지에서 내려받는 설치 파일(exe)
  - `msix-v<버전>`: Microsoft Store 제출용 패키지(`jocbo.msix`)
- `v<버전>` 태그(운영자 계정과 실제 족보가 들어 있는 판)는 고객에게 내보내지 않습니다.

## 1-1. 족보책 자리 검사 (꼭)

```
node tests/check-book-align.mjs
```

- 아버지와 첫 자녀가 나란한지, 자녀가 제 부모 아래에 있는지 셉니다. `어긋난 곳이 없습니다.`가 나올 때만 내보냅니다. 12.7·12.8은 이 검사가 없어 어긋난 채 나갔습니다(2026-12-19 손님 메일).

## 2. 태그 올리기

```
git tag store-v2026.10.16
git tag msix-v2026.10.16
git push origin store-v2026.10.16 msix-v2026.10.16
```

GitHub Actions가 설치 파일을 만들어 Releases에 올립니다(10분 남짓).

## 3. exe 파일 이름에 버전이 붙는지 확인 (꼭)

- 설치 프로그램의 버전(`AppVersion`)은 태그에서 자동으로 들어갑니다(`desktop/jocbo.iss`의 `JOCBO_VERSION`).
- 고객이 받는 파일 이름은 내려받기 주소(`share/functions/download/[tag]/[file].js`)가 태그를 읽어 `jocbo-setup_v26.10.16.exe`처럼 붙입니다.
- 배포 뒤 아래 명령으로 파일 이름을 확인합니다. `filename=`에 새 버전이 나와야 합니다.

```
curl -sI https://jocbo.pages.dev/download/store-v<버전>/jocbo-setup.exe | findstr /i disposition
```

## 4. 홈페이지 내려받기 주소 바꾸기 (꼭)

- `share/web/landing.html`의 `EXE_URL`을 새 Store 판 주소로 바꿉니다.
  ```
  const EXE_URL = 'https://jocbo.pages.dev/download/store-v<버전>/jocbo-setup.exe';
  ```
- `share/web/latest.json`(설치 파일판 자동 업데이트 정보, 2026.11.11부터)을 새 판으로 바꿉니다. 확인값은 홈페이지 주소로 받은 설치 파일에서 구합니다. 설치 파일이 Releases에 올라간 **뒤에** 바꿉니다. 먼저 바꾸면 손님 프로그램이 아직 없는 파일을 받으러 갑니다.
  ```
  curl -sSL -o jocbo-setup.exe https://jocbo.pages.dev/download/store-v<버전>/jocbo-setup.exe
  certutil -hashfile jocbo-setup.exe SHA256
  ```
  ```json
  {"version": "<버전>", "url": "https://jocbo.pages.dev/download/store-v<버전>/jocbo-setup.exe", "sha256": "<확인값 소문자>", "notes": "바뀐 점 한 줄"}
  ```
- 실제 사이트는 `main`이 아니라 마지막 `site-*` 갈래에서 빌드합니다(`site-2026.11.27` 등). 빌드한 dist를 실제 사이트와 비교해 바뀐 파일이 의도한 것뿐인지 확인합니다.
- `share/`에서 빌드하고 배포합니다.
  ```
  node build.mjs
  npx wrangler pages deploy dist --project-name jocbo --branch main
  ```
- 사이트맵(`share/web/sitemap.xml`)을 고쳤다면 Netlify 사이트맵 사본도 올립니다(구글은 이쪽에서 사이트맵을 가져갑니다).
  ```
  npx netlify-cli deploy --prod --no-build --dir sitemap-mirror --site jocbo
  ```
- 첫 화면(`share/web/landing.html`)의 기능 소개 글과 그림에 이번 판에서 새로 생기거나 바뀐 기능을 더하고 고칩니다. 자주 묻는 질문과 안내 페이지에만 적고 끝내지 않습니다. 화면 모양이 바뀌었으면 `share/web/img/`의 그림도 새로 찍습니다(2026-12-20 사장님).
- 홈페이지의 "설치 파일 내려받기" 버튼을 직접 눌러, 받은 파일 이름이 `jocbo-setup_v<새 버전>.exe`인지 확인합니다.

## 5. Microsoft Store 제출

- Partner Center에 `msix-v<버전>` Releases의 `jocbo.msix`를 올립니다. 자세한 칸 값은 `store/README.md`를 따릅니다.
- 제출 전에 `store/README.md`의 "인증 기록"을 읽고 같은 사유로 떨어지지 않는지 확인합니다.
- 심사 결과(통과·불합격·사유)는 그 표에 적습니다.
- 심사를 통과하면 `latest.json`에 `"store_version": "<버전>"`을 넣거나 바꿔 홈페이지를 다시 배포합니다(사장님 승인 뒤). Store판 앱은 켤 때 이 번호를 먼저 보고 업데이트 창을 바로 띄웁니다. 번호가 없거나 같으면 전처럼 Store에 묻습니다(26초~10분). 통과 **전에** 올리면 창이 떠도 Store가 아직 새 판을 주지 않아 "새 버전이 아직 Microsoft Store에 올라오지 않았습니다"로 끝납니다. 선택으로 `"store_notes": "바뀐 점 한 줄"`(창의 "변경 사항").

## 6. 변경 기록 남기기 (꼭)

- `CHANGELOG.md` 맨 위에 새 버전, 날짜, 바뀐 점을 적고 커밋해 푸시합니다.
- Store의 "새로운 기능"에 넣은 문구도 같은 곳에 남깁니다.

## 7. 판매 페이지 문구 확인

- 라이선스 키 인식처럼 고객이 반드시 새 버전을 받아야 하는 수정이 들어가면, Lemon Squeezy 상품 설명과 이미지 띠의 버전 번호와 날짜를 함께 바꿉니다.
  - 설치 파일(exe): `v<버전> 이상`
  - MS Store: Store 화면의 `업데이트 날짜 <날짜> 또는 그 이후 판`(Store 화면에는 버전 번호가 나오지 않습니다)
