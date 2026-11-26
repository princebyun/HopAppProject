# HOP (HopAppProject — 모바일·태블릿 & 데스크톱 오픈소스 HWP/HWPX 편집기)

**HOP is Open HWP**

본 프로젝트(**HopAppProject**)는 오픈소스 데스크톱 HWP/HWPX 문서 편집기인 **[HOP](https://github.com/golbin/hop)**와 코어 문서 엔진 **[rhwp](https://github.com/edwardkim/rhwp)**를 레퍼런스로 하여, 기존 **macOS · Windows · Linux 데스크톱 환경**에 더해 **Android 스마트폰·태블릿 모바일 환경**에서도 네이티브 앱으로 문서를 열고·편집하고·저장하고·PDF로 내보낼 수 있도록 확장·최적화한 프로젝트입니다.

![HOP editor](assets/screenshots/hop-editor.webp)

---

## 1. 앱 소개 및 주요 기능

HOP는 별도의 상용 오피스 프로그램 없이 `.hwp` 및 `.hwpx` 문서를 열람·편집할 수 있는 크로스플랫폼 애플리케이션입니다.

### 문서 열람·편집·출력 기능
* **문서 열기 및 생성**: `.hwp`, `.hwpx` 문서 열기(암호 설정 문서 지원), 새 문서 작성, 최근 문서 목록 및 첫 쪽 미리보기 제공
* **문서 저장**: HWP 형식 저장 및 다른 이름으로 저장 (읽기 전용 클라우드/메신저 공유 문서는 자동으로 `다른 이름으로 저장`으로 연결)
* **검색 가능한(Searchable) PDF 내보내기**: 텍스트 검색·복사가 가능한 벡터/유니코드 기반 PDF 추출 및 스마트폰 카메라 사진(JPEG EXIF 방향 정보) 정방향 자동 보정
* **인쇄 지원**: 운영체제 기본 인쇄 대화상자(데스크톱 프린터 및 Android Print Framework) 연동
* **풍부한 서식 및 개체 편집**:
  * 글꼴, 글자 크기, 굵게/기울임/밑줄/취소선, 글자색·형광펜 팔레트, 글자 모양·문단 모양·스타일 설정
  * 표 만들기(`10 × 8` 그리드 피커 및 상세 대화상자), 셀 선택·병합·분할, 행/열 추가·삭제, 셀 테두리·배경 편집
  * 그림, 글상자, 도형, 직선, 수식, 머리말/꼬리말, 각주/미주, 하이퍼링크, 쪽 번호 삽입 및 찾기/바꾸기

### 모바일·태블릿(Android) 전용 최적화 기능
* **반응형 화면 설계**: 스마트폰(아이폰급 뷰포트, 갤럭시 S25 울트라 · S26 울트라 세로/가로)부터 대화면 태블릿(갤럭시 탭 S11 시리즈 및 분할 화면/멀티윈도우)까지 메뉴바·서식바·모달 대화상자·눈금자 레이아웃 자동 최적화
* **손가락·S펜 터치 & 드래그 조작 지원**:
  * **길게 눌러 여러 글자 선택**: 본문을 약 `0.22초` 누른 채 끌면 네이티브 팝업 간섭 없이 여러 글자·여러 줄을 연속 선택하며, 선택 영역 양 끝에 **물방울 모양 시작/끝 선택 핸들**이 표시되어 미세 조절 가능
  * **플로팅 터치 빠른 실행 바**: 화면 우측 하단에서 **`드래그 선택` 모드 토글**, **`복사`**, **`오려두기`**, **`붙이기`**, **`메뉴 ⋯`(컨텍스트 메뉴)** 원탭 실행
  * **개체 및 표 터치 보정**: 이미지·도형·글상자 8방향 크기 조절 및 회전 핸들(`±24px`), 표 셀 경계선(`±10px`) 터치 판정 영역 확대
  * **120Hz 고주사율 최적화**: 드래그 선택·핸들 이동·2손가락 핀치 줌 연산을 프레임 단위(`requestAnimationFrame`)로 병합하여 부드러운 반응성 확보
* **가상 키보드(IME) 대응**: 키보드가 올라올 때 Edge-to-Edge 하단 인셋 자동 반영 및 현재 입력 커서 위치로 자동 스크롤
* **Android 시스템 통합 및 안전한 앱 종료**: Android SAF 문서 선택기 연동, 외부 파일 관리자·메신저에서 `.hwp`/`.hwpx` 바로 열기, `파일 → 끝내기` · 홈 화면 `앱 종료` 버튼 · 뒤로가기 시 미저장 변경사항 보호

---

## 2. 구동 환경 및 시스템 요구사항

### 사용자 실행 환경
| 플랫폼 | 최소 / 권장 사양 |
| --- | --- |
| **Android (모바일·태블릿)** | Android 8.0 (API 26) 이상, `arm64-v8a` 64비트 기기 (Android 15/16 `targetSdk 36` 대응, 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 등 스마트폰·태블릿 지원) |
| **Windows** | Windows 10 / 11 (x64, Microsoft Edge WebView2 런타임 포함) |
| **macOS** | macOS 11 Big Sur 이상 (Apple Silicon `arm64` / Intel `x64`) |
| **Linux** | Ubuntu/Debian(`.deb`), Fedora/openSUSE(`.rpm`), Arch(`AUR`), AppImage (`WebKitGTK 4.1` 권장) |

### 개발 및 빌드 환경
* **패키지 매니저**: Node.js `24` 이상 + Corepack 활성화 + `pnpm` (`pnpm@10.33.0`, `npm`/`yarn` 미사용)
* **Rust**: `1.93.1` (`rustup` 권장, Android 빌드 시 `rustup target add aarch64-linux-android`)
* **Android 빌드 도구** (APK 직접 빌드 시):
  * JDK `17` (`JAVA_HOME`)
  * Android SDK (`ANDROID_HOME`, Platform API 36 & Build-Tools)
  * Android NDK (`NDK_HOME` 또는 `$ANDROID_HOME/ndk/<version>`)

---

## 3. 사용법 안내

### 3.1 Android 앱(스마트폰·태블릿) 사용법
1. **설치 주의사항**:
   * 실기기 사용 시 서명된 **`HOP-<버전>-android-arm64-release.apk`** 설치를 권장합니다.
   * Release APK와 Debug APK는 서명 키가 다르므로, 다른 빌드 유형으로 교체 설치할 때는 **기존에 설치된 HOP 앱을 먼저 삭제한 뒤 설치**해야 패키지 서명 충돌이 발생하지 않습니다.
2. **문서 열기 / 저장 / 내보내기 / 종료**:
   * **열기**: 홈 화면의 `파일 열기` 카드 또는 상단 `파일 → 열기`에서 기기 저장소·클라우드의 `.hwp`, `.hwpx` 파일을 선택합니다. 카카오톡·파일 앱 등에서 HWP 파일을 선택해 HOP로 바로 열 수도 있습니다.
   * **저장**: `파일 → 저장`(또는 상단 저장 아이콘)으로 원본 파일에 덮어쓰거나, `파일 → 다른 이름으로 저장`으로 새 위치에 `.hwp` 파일을 저장합니다.
   * **PDF 내보내기 및 인쇄**: `파일 → PDF로 내보내기`로 원하는 폴더에 PDF를 생성하고 외부 PDF 뷰어로 즉시 확인할 수 있으며, `파일 → 인쇄`로 시스템 인쇄/PDF 저장 기능을 호출할 수 있습니다.
   * **앱 종료**: 상단 메뉴 `파일 → 끝내기`, 홈 화면의 `앱 종료` 카드, 또는 기기 뒤로가기 제스처를 사용합니다. 저장하지 않은 편집 내용이 있으면 종료 전 저장 여부를 묻습니다.
3. **모바일 터치 & 제스처 요약**:
   * **한 손가락 상하 스와이프**: 문서 페이지 스크롤
   * **두 손가락 오므리기/벌리기 (Pinch)**: 문서 확대 / 축소 (`25% ~ 400%`)
   * **한 번 탭 / 연속 두 번 탭 (Double-Tap)**: 커서 이동 / 글상자·머리말·꼬리말·수식 편집 진입
   * **길게 누른 뒤 끌기 (`0.22초` 홀드) 또는 가로 스와이프**: 여러 글자·여러 줄 블록 선택 후 양끝 **물방울 핸들**을 끌어 선택 범위 조정
   * **우측 하단 플로팅 바 (`드래그 선택` / `복사` / `오려두기` / `붙이기` / `메뉴 ⋯`)**: `드래그 선택 ON` 상태에서는 홀드 대기 없이 손가락을 긋는 즉시 텍스트·표 셀을 드래그 선택하며, `메뉴 ⋯`로 글자/문단/표/개체 컨텍스트 메뉴를 호출
   * **표·그림·도형 편집**: `입력 → 그림` 또는 `표 → 표 만들기` 실행 후 화면을 탭하거나 드래그해 배치하고, 선택된 개체의 모서리 핸들·상단 회전 핸들을 끌어 크기·회전·위치를 조정

### 3.2 소스 코드 클론, 테스트 및 빌드 방법

```bash
# 1. 서브모듈(third_party/rhwp)을 포함해 저장소 클론
git clone --recurse-submodules https://github.com/princebyun/HopAppProject.git
cd HopAppProject

# 이미 클론한 경우 서브모듈 초기화
git submodule update --init --recursive

# 2. 의존성 설치 (pnpm 전용)
pnpm install --frozen-lockfile

# 3. 프론트엔드(스튜디오) 및 데스크톱 Rust 테스트·빌드 검증
pnpm run test:studio
pnpm run build:studio
pnpm run test:desktop
pnpm run clippy:desktop

# 4. 데스크톱 개발 모드 실행 (Windows / macOS / Linux)
pnpm --filter hop-desktop tauri dev

# 5. Android APK 빌드 (dist-apk/ 폴더에 생성)
pnpm run build:android:release   # Release APK 빌드
pnpm run build:android:debug     # Debug APK 빌드
```

> **Release 서명 안내**: Android Release APK에 자체 서명을 적용하려면 `apps/desktop/src-tauri/gen/android/keystore.properties` 파일(Git 추적 제외)에 `storeFile`, `storePassword`, `keyAlias`, `keyPassword`를 설정한 뒤 `pnpm run build:android:release`를 실행합니다.

### 3.3 원본 HOP 데스크톱 공식 릴리즈 다운로드
데스크톱용 원본 공식 배포판은 원본 프로젝트의 릴리즈 페이지에서도 내려받을 수 있습니다.
* [macOS Apple Silicon (.dmg)](https://github.com/golbin/hop/releases/latest/download/HOP-macos-arm64.dmg)
* [macOS Intel (.dmg)](https://github.com/golbin/hop/releases/latest/download/HOP-macos-x64.dmg)
* [Windows x64 (.msi)](https://github.com/golbin/hop/releases/latest/download/HOP-windows-x64.msi)
* [Linux x64 (.deb, Ubuntu/Debian 계열 권장)](https://github.com/golbin/hop/releases/latest/download/HOP-linux-x64.deb)
* [Linux x64 (.rpm, Fedora/openSUSE 계열)](https://github.com/golbin/hop/releases/latest/download/HOP-linux-x64.rpm)
* [Linux x64 (AppImage, portable)](https://github.com/golbin/hop/releases/latest/download/HOP-linux-x64.AppImage)
* [Linux arm64 (.deb, Ubuntu/Debian 계열)](https://github.com/golbin/hop/releases/latest/download/HOP-linux-arm64.deb)
* [Arch Linux AUR (`hop-openhwp-bin`)](https://aur.archlinux.org/packages/hop-openhwp-bin)
* 전체 원본 릴리즈 목록: [https://github.com/golbin/hop/releases](https://github.com/golbin/hop/releases)

---

## 4. 레퍼런스 및 출처 (References & Credits)

본 프로젝트는 아래의 훌륭한 오픈소스 프로젝트를 기반으로 제작되었습니다. 귀중한 HWP/HWPX 엔진과 데스크톱 앱을 오픈소스로 공개해 주신 원작자께 깊이 감사드립니다.

1. **원본 데스크톱 애플리케이션 — HOP (`HOP is Open HWP`)**
   * **원작자**: Edward Kim (`@golbin`)
   * **출처 바로가기**: [https://github.com/golbin/hop](https://github.com/golbin/hop)
   * **역할**: Tauri 2 기반 데스크톱 셸, 문서 세션/파일/인쇄/PDF 내보내기 아키텍처 및 스튜디오 호스트 구조
2. **문서 파싱·렌더링·편집 코어 엔진 — `rhwp`**
   * **원작자**: Edward Kim (`@edwardkim`)
   * **출처 바로가기**: [https://github.com/edwardkim/rhwp](https://github.com/edwardkim/rhwp)
   * **역할**: Rust & WebAssembly 기반 HWP/HWPX 파서, 레이아웃·렌더링 엔진, 검색 가능 PDF 인코더 및 `rhwp-studio` 편집기 UI (`third_party/rhwp` 서브모듈로 포함)
3. **주요 오픈소스 구성 요소**
   * **Tauri 2**: [https://github.com/tauri-apps/tauri](https://github.com/tauri-apps/tauri) (Apache-2.0 / MIT)
   * **Noto Sans KR 글꼴**: Google / Adobe 오픈소스 한글 글꼴 (SIL Open Font License 1.1)

---

## 5. 저작권 및 라이선스 고지 (Copyright & License)

* **소스 코드 라이선스**: 본 저장소의 소스 코드는 원본 프로젝트와 동일하게 **MIT License**를 따릅니다. 상세 전문은 저장소 루트의 [LICENSE](LICENSE) 파일에서 확인할 수 있습니다.
* **저작권 표기**:
  * Original HOP & `rhwp` Engine: `Copyright (c) 2025-2026 Edward Kim` (MIT License)
  * Mobile/Android Port & Touch UX Extensions (`HopAppProject`): MIT License 하에 수정·확장되어 배포되며, 재배포 및 2차 저작물 작성 시 원본 저작권 고지(`Copyright (c) 2025-2026 Edward Kim`)와 MIT 라이선스 허가 문구를 함께 포함해야 합니다.
* **오픈소스 글꼴 저작권**: PDF 내보내기 및 문서 렌더링 호환을 위해 포함된 `NotoSansKR-Regular.ttf` 등 오픈소스 글꼴은 **SIL Open Font License 1.1 (OFL-1.1)** 등 각 글꼴의 고유 라이선스를 따릅니다.
* **상표권 및 면책 고지**:
  * '한글(Hangul)', 'HWP', 'HWPX'는 (주)한글과컴퓨터(Hancom Inc.)의 상표 또는 등록상표입니다. 본 프로젝트는 문서 호환성을 위해 개발된 독립 오픈소스 프로젝트이며, (주)한글과컴퓨터와 제휴·보증·후원 관계가 없습니다.
  * 본 소프트웨어는 MIT 라이선스 조건에 따라 어떠한 명시적·묵시적 보증 없이 **"있는 그대로(AS IS)"** 제공됩니다.
