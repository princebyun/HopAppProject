# HOP (`HopAppProject`) 작업 공유 및 인수인계 문서

이 문서는 **다른 작업 PC로 이동하거나 다른 AI 코딩 도구/세션으로 전환할 때** 프로젝트 맥락, Android APK 빌드 절차, 코드 경계 규칙, 작업 시작·종료 체크리스트를 빠짐없이 인수인계하기 위한 기준 문서입니다.

> **절대 원칙**: 이 문서와 Git 저장소에는 키스토어 파일(`.keystore`, `.jks`), 비밀번호(`keystore.properties`), API 토큰, 비공개 HWP 문서를 절대 기록하거나 커밋하지 않습니다.

---

## 1. 프로젝트 기본 현황

| 항목 | 내용 |
| --- | --- |
| **프로젝트 / 앱** | HOP (`HopAppProject`) — 오픈소스 HWP/HWPX 문서 편집기 (Desktop + Android 확장판) |
| **Android 패키지 ID / 버전** | `com.planbyun.hop` / `v0.5.4` (`minSdk 26`, `compileSdk 36`, `targetSdk 36`, `arm64-v8a`) |
| **작업 저장소 (`origin`)** | `https://github.com/princebyun/HopAppProject.git` (기본 브랜치: `main`) |
| **원본 저장소 (`upstream`)** | `https://github.com/golbin/hop.git` |
| **코어 서브모듈 (읽기 전용)** | `third_party/rhwp` → `https://github.com/edwardkim/rhwp.git` (`v0.9.0`, `c9095c5f`) |
| **패키지 매니저** | **`pnpm` 전용** (`pnpm@10.33.0`, `npm`/`yarn` lockfile·명령 사용 금지) |
| **타깃 검증 기기 기준** | 스마트폰(iPhone급 뷰포트, 갤럭시 S25 울트라 · S26 울트라), 태블릿(갤럭시 탭 S11 시리즈 · 분할 화면), 데스크톱(Windows / macOS / Linux) |

---

## 2. 핵심 코드 경계 및 파일 맵

**필수 규칙 (`AGENTS.md` 준수)**
- `third_party/rhwp`는 **읽기 전용(Read-Only)**입니다. 모든 HOP·모바일 커스텀 로직은 `apps/desktop` 또는 `apps/studio-host`에만 구현합니다.
- 신규/수정 파일은 `300 LOC` 이하, 함수 `50 LOC` 이하, CSS는 하드코딩 hex 색상 대신 테마 토큰(`var(--...)`) 사용을 유지합니다.

| 영역 | 주요 파일 | 담당 역할 |
| --- | --- | --- |
| **Android 네이티브 (Kotlin)** | `apps/desktop/src-tauri/gen/android/app/src/main/java/com/planbyun/hop/MainActivity.kt` | Edge-to-Edge 시스템 바 + 가상 키보드(IME) 인셋 CSS 반영(`--android-inset-*`, `data-ime-open`, `hop-ime-visibility`), 뒤로가기 브리지, 인텐트 수신 |
| | `.../HopAndroidPlugin.kt`, `.../AndroidPluginSupport.kt` | Tauri 2 Android 플러그인 커맨드(SAF 열기/저장, URI 쓰기/읽기, 외부 뷰어 열기, WebView 인쇄, PDF 글꼴 추출, 앱 종료 `exitApp`), `@InvokeArg`·`PendingIntentStore` |
| | `.../AndroidDocumentSupport.kt`, `.../AndroidSafTransfer.kt` | SAF 읽기 전용 URI 판별(`FLAG_SUPPORTS_WRITE`), 백업·비절단 `"rw"`·실패 롤백 안전 SAF 쓰기, 파일 복사/캐시 정리(문서 12시간·스테이징 15분), PDF 폰트 O(1) 직결 추출 |
| | `.../app/build.gradle.kts`, `proguard-rules.pro`, `AndroidManifest.xml` | Android 빌드·서명·R8 Keep 규칙(`com.planbyun.hop.**`, `app.tauri.**`), `.hwp`/`.hwpx` 파일 인텐트 필터 |
| **Rust 백엔드** | `apps/desktop/src-tauri/src/android_bridge.rs`, `android_commands.rs` | Android 플러그인 JNI/IPC 브리지, 비동기 최근 문서 미리보기 생성, 스테이징 저장 및 PDF 내보내기 |
| | `apps/desktop/src-tauri/src/state.rs`, `state_ops.rs`, `state_fingerprint.rs` | 문서 세션 수명주기·원자적 저장(`atomic_write`)·저장 중 편집 시퀀스 추적·파일 지문 검증 |
| | `apps/desktop/src-tauri/src/pdf_image_orientation.rs`, `pdf_export.rs` | PDF 내보내기 시 SVG 내 JPEG EXIF 방향(Orientation 2~8) 정방향 픽셀 정규화 |
| | `apps/desktop/src-tauri/src/recent_documents.rs`, `commands.rs` | 최근 문서 목록 관리, 고아 `.svg` 썸네일 자동 정리, `destroy_current_window` 종료 처리 |
| **Studio 프론트엔드 (TS/CSS)** | `apps/studio-host/src/core/mobile-touch-adapter.ts`, `mobile-touch-state.ts` | 터치 제스처 상태 기계, 1손가락 스크롤 / `220ms` 길게 누르기 다중 글자 연속 선택 / 가로 스와이프 선택 / 더블탭 편집 진입 / 120Hz RAF 병합 |
| | `apps/studio-host/src/core/mobile-touch-hit.ts` | 개체 크기·회전 핸들 터치 판정(`±24px`) 및 표 셀 경계선 판정(`±10px`) 확장 |
| | `apps/studio-host/src/core/mobile-selection-handles.ts` | 시작·끝 물방울 모양 터치 선택 핸들(`.hop-sel-handle`), 무할당 DOM 동기화 및 120Hz RAF 병합 |
| | `apps/studio-host/src/core/mobile-ui-touch.ts` | 공용 120Hz 프레임 병합기(`createFrameCoalescer`), `TableCreateDialog` `10×8` 그리드 터치, 팝업 뷰포트 클램핑 |
| | `apps/studio-host/src/core/mobile-viewport.ts` | 2손가락 핀치 줌(120Hz RAF 병합), `ResizeObserver` 분할 화면 폭 자동 맞춤, IME 열림 시 활성 커서 자동 스크롤 |
| | `apps/studio-host/src/ui/mobile-touch-toolbar.ts` | 우측 하단 플로팅 터치 퀵바(`드래그 선택` 토글, `복사`, `오려두기`, `붙이기`, `메뉴 ⋯`) |
| | `apps/studio-host/src/core/image-orientation.ts`, `src/command/commands/insert.ts` | 이미지 삽입 시 JPEG EXIF 정방향 보정 및 `<canvas>`(`0×0`)·`img.src` 메모리 즉시 해제 |
| | `apps/studio-host/src/host/editor-focus-guard.ts`, `src/ui/custom-select.ts` | IME 조합 확정(capture `pointerdown`/`mousedown`), 비편집 크롬·컨텍스트 메뉴 포커스 보호, 서식바 선택 상자 에디터 포커스 복원 |
| | `apps/studio-host/src/core/desktop-events.ts`, `src/command/commands/file.ts` | Android 뒤로가기 팝업 우선 닫기·미저장 종료 보호, `file:quit` 종료 커맨드 |
| | `apps/studio-host/src/styles/android.css`, `src/styles/mobile-touch.css` | 스마트폰·태블릿 반응형 레이아웃, IME 열림 시 `#status-bar` 숨김, 퀵바 및 물방울 핸들 스타일 |
| **APK 빌드 자동화** | `scripts/build-android-apk.mjs`, `package.json` | Studio 빌드 → Rust `aarch64-linux-android` 컴파일 → `jniLibs`/PDF 폰트 배치 → Gradle APK 패키징 → `dist-apk/` 복사 |

---

## 3. APK 빌드 및 검증 가이드 (다른 PC 재현 절차)

> APK는 **Windows 작업 PC 또는 Linux에서 `scripts/build-android-apk.mjs`로 직접 빌드**합니다. GitHub Actions 클라우드 빌드는 사용하지 않습니다. Linux(ARM64) 빌드 환경은 3.5장 메모와 6장 `(ARM64 Linux)` 기록을 참고하세요.

### 3.1 필수 개발·빌드 도구
1. **Node.js `24+`** + Corepack 활성화 (`corepack enable`, `pnpm@10.33.0`)
2. **Rust `1.93.1`** (`config/rhwp-upstream.json`의 `rustToolchain` 기준) + Android 타깃:
   ```bash
   rustup target add aarch64-linux-android
   ```
3. **JDK 17** (`JAVA_HOME` 환경 변수 설정 — Windows 기본 경로 `C:\Program Files\Java\jdk-17` 자동 탐색 지원)
4. **Android SDK** (`ANDROID_HOME` 또는 `ANDROID_SDK_ROOT`, Platform API `36`, Build-Tools 설치)
5. **Android NDK** (`NDK_HOME` 또는 `$ANDROID_HOME/ndk/<버전>` 자동 탐색 지원)

### 3.2 새 PC 최초 환경 구성
```bash
git clone --recurse-submodules https://github.com/princebyun/HopAppProject.git
cd HopAppProject
# 이미 클론된 상태라면: git submodule update --init --recursive
pnpm install --frozen-lockfile
```

### 3.3 Release APK 서명 키 준비 (Git 미포함 — 별도 보안 전달 필요)
Release APK에 실기기 설치용 서명을 적용하려면, 기존 PC에서 보관 중인 키스토어를 **안전한 비공개 경로**로 옮겨 아래 두 파일을 `apps/desktop/src-tauri/gen/android/` 디렉터리에 배치합니다.
1. `apps/desktop/src-tauri/gen/android/hop-release.keystore`
2. `apps/desktop/src-tauri/gen/android/keystore.properties` (예시 형식, 실제 값은 비공개 보관):
   ```properties
   storeFile=../hop-release.keystore
   storePassword=<KEYSTORE_PASSWORD>
   keyAlias=<KEY_ALIAS>
   keyPassword=<KEY_PASSWORD>
   ```
> `keystore.properties`가 없으면 Gradle은 서명 없는(unsigned) Release APK를 생성합니다. 새 키를 만들 경우 기존 실기기 설치본을 삭제한 뒤 설치해야 합니다.

### 3.4 테스트 · 린트 · APK 빌드 명령어

**1) 코드 검증 (APK 빌드 전 필수)**
```bash
pnpm run test:studio      # Vitest (최근 기준: 29개 파일, 216개 테스트 통과)
pnpm run test:e2e         # headless Chrome CDP E2E (IME 조합·포커스·선택 상자 7개 시나리오, 외부 패키지 무의존)
pnpm run build:studio     # TypeScript 타입 체크(tsc) + Vite 프로덕션 번들
pnpm run test:desktop     # Rust 단위 테스트 70개(Unix 71개) + 통합 테스트 24개
pnpm run clippy:desktop   # Rust Clippy 경고 0건 확인
```
*(Windows PowerShell 5.1에서는 `&&` 대신 `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE };`로 체이닝합니다.)*

**2) Android APK 빌드 (`dist-apk/` 출력)**
```bash
# 전체 빌드 (Studio 빌드 포함)
pnpm run build:android:release
pnpm run build:android:debug

# 이미 pnpm run build:studio를 실행한 직후라면 Studio 빌드 생략 가능
node scripts/build-android-apk.mjs --release --skip-studio-build
node scripts/build-android-apk.mjs --debug --skip-studio-build
```

**3) 최신 기준 APK 산출물 명세**
| 구분 | 출력 경로 | 최근 크기 | 용도 및 특징 |
| --- | --- | --- | --- |
| **Signed Release APK** | `dist-apk/HOP-0.5.4-android-arm64-release.apk` | 약 `52.41 MB` | **실기기 설치용**, Rust `--release` + R8 난독화/최적화 + v2 서명 |
| **Debug APK** | `dist-apk/HOP-0.5.4-android-arm64-debug.apk` | 약 `647.33 MB` | 개발·디버깅용, JNI 디버그 심볼 포함, 디버그 키 서명 |

**4) APK 서명 검증 (`apksigner`)**
- Windows (PowerShell):
  ```powershell
  $apksigner = (Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\build-tools\*\apksigner.bat" | Sort-Object FullName -Descending | Select-Object -First 1).FullName
  & $apksigner verify --verbose "dist-apk\HOP-0.5.4-android-arm64-release.apk"
  & $apksigner verify --verbose "dist-apk\HOP-0.5.4-android-arm64-debug.apk"
  ```
- macOS / Linux (bash):
  ```bash
  APKSIGNER="$(ls -1d "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -n 1)"
  "$APKSIGNER" verify --verbose dist-apk/HOP-0.5.4-android-arm64-release.apk
  "$APKSIGNER" verify --verbose dist-apk/HOP-0.5.4-android-arm64-debug.apk
  ```
  `Verified using v2 scheme (APK Signature Scheme v2): true` 및 `Verifies` 출력을 확인합니다.

**5) 실기기 설치 주의사항**
- 실기기에는 **Signed Release APK**를 설치합니다.
- Release APK와 Debug APK는 서명 키가 다르므로, 한쪽에서 다른 쪽으로 교체할 때는 **기기에서 기존 HOP 앱을 삭제한 뒤 설치**해야 합니다.

### 3.5 주의할 기술 메모 (재작업·오류 방지)
- `apps/desktop/src-tauri/gen/android/tauri.settings.gradle`은 `cargo`/Tauri가 로컬 `.cargo/registry` 경로로 자동 생성합니다. `.gitignore`로 제외되어 있으므로 수동 커밋하지 마세요.
- 새 클론 환경에서는 `apps/desktop/src-tauri/gen/android/app/src/main/java/com/planbyun/hop/generated` 디렉터리가 비어 있어 `tauri` `build.rs`의 `canonicalize`가 실패할 수 있으므로, `scripts/build-android-apk.mjs`가 빌드 전 해당 디렉터리를 자동 생성합니다.
- Android 공유 스토리지(`/mnt/shared`) 마운트 환경에서 `third_party/rhwp`(약 81,700개 파일)를 직접 체크아웃하면 호스트 파일시스템 열기 제한(`Too many open files`)에 걸릴 수 있습니다. ARM64 Linux VM에서 로컬 빌드할 때는 네이티브 ext4 경로(`/home/droid/hop-build`)에 `third_party/rhwp`를 **partial clone + sparse-checkout**으로 초경량 배치(약 `570MB` 유지)하고, **Debug 빌드를 생략하고 Release APK만 빌드**한 뒤 최종 APK를 `dist-apk/`로 복사하고 빌드 산출물(`target/`, `app/build/`, `jniLibs/`, `studio-host/dist/`, `dist-apk/`)을 즉시 정리합니다(`GEMINI.md` 기본 정책 참고).
- `apps/studio-host/src/command/commands/file.ts`의 `hopOnlyCommands`에서 `file:export-pdf` 항목은 `tests/rhwp-baseline.test.mjs` 정규식 검사를 위해 배열의 마지막 위치에 유지해야 합니다.
- Windows 환경(`core.autocrlf=true`, 경로 구분자 `\`)에서는 `node --test tests/rhwp-baseline.test.mjs`와 `tests/rhwp-boundary.test.mjs` 일부가 CRLF/백슬래시 차이로 실패할 수 있습니다. `tests/hop-version.test.mjs`, `test:studio`, `test:desktop`, `clippy:desktop` 결과와 분리해 판단하세요.
- `pnpm run build:studio`의 `apps/studio-host/src/core/mobile-touch-adapter.test.ts`·`mobile-viewport.test.ts` 등에서는 `requestAnimationFrame` 목 콜백을 배열 큐(`rafQueue`)로 관리해 TypeScript `never` 좁히기 오류를 방지했습니다.

---

## 4. 작업 시작 시 체크리스트 (다른 PC / 다른 AI 전환 시)

### 4.1 작업 PC 시작 체크리스트
- [ ] 최신 코드 및 서브모듈 동기화:
  ```bash
  git fetch origin
  git pull --ff-only origin main
  git submodule update --init --recursive
  ```
- [ ] 작업 트리 및 서브모듈 청결 확인: `git status --short`, `git -C third_party/rhwp status --short`
- [ ] 의존성 동기화 (패키지 변경 시): `pnpm install --frozen-lockfile`
- [ ] Android Release 빌드 예정 시 `hop-release.keystore` 및 `keystore.properties` 배치 여부 확인
- [ ] 아래 **6장 인수인계 기록**에서 직전 세션의 `완료 작업`, `다음 예정 작업`, `미해결 이슈` 확인

### 4.2 다른 AI 도구/세션 시작용 복사 프롬프트 템플릿
다른 AI(Antigravity, Claude Code, Codex, Cursor, Gemini CLI 등)로 전환할 때 아래 문구를 첫 프롬프트로 전달하면 맥락을 즉시 이어받을 수 있습니다.

```text
이 저장소의 `AGENTS.md`, `README.md`, `docs/HANDOFF.md`를 먼저 읽고 현재 프로젝트 구조, 규칙, 완료된 기능, 최신 인수인계 기록을 파악해줘.
특히 `third_party/rhwp`는 읽기 전용으로 유지하고, `pnpm`만 사용하며, Android(`com.planbyun.hop`) 및 데스크톱 호환성을 깨뜨리지 않는 범위에서 다음 작업을 진행해줘:
[여기에 이번 세션에서 진행할 구체적인 작업 내용 작성]
```

---

## 5. 작업 종료 시 인수인계 체크리스트

작업을 마치고 PC를 이동하거나 AI 세션을 종료하기 전에 아래 항목을 순서대로 점검합니다.

- [ ] **코드·경계 점검**: `git -C third_party/rhwp status --short` 출력이 비어 있음 (서브모듈 무변경)
- [ ] **테스트·린트 통과**:
  - `pnpm run test:studio` 통과
  - `pnpm run build:studio` (`tsc && vite build`) 통과
  - `pnpm run test:desktop` 통과
  - `pnpm run clippy:desktop` 경고 0건
- [ ] **APK 재빌드 및 검증** (Android 관련 변경 시):
  - `node scripts/build-android-apk.mjs --release --skip-studio-build` 성공
  - `node scripts/build-android-apk.mjs --debug --skip-studio-build` 성공
  - `apksigner verify --verbose` 두 APK 모두 `Verifies` 통과
- [ ] **보안·제외 파일 점검**: `git status --short`에 `*.keystore`, `*.jks`, `keystore.properties`, `.env`, `dist-apk/`, `*.so`, `tauri.settings.gradle`이 전혀 포함되지 않음
- [ ] **인수인계 기록 갱신**: 아래 **6장 인수인계 기록**에 이번 세션의 날짜, 작업 내용, 커밋 해시, APK 상태, 다음 작업 예정 항목을 추가
- [ ] **커밋 및 Push** (사용자가 요청한 경우): 한글 커밋 메시지로 `origin main`에 push 후 `git status` 청결 확인

---

## 6. 세션 인수인계 기록 (Handover Log)

새 작업 세션을 마칠 때마다 가장 위쪽에 최신 항목을 추가합니다.

### [2026-12-01] (ARM64 Linux) AVF VM `zRAM 4 GiB` 확장, `GEMINI.md` Gradle 데몬 정리 정책 반영 및 원격 동기화
- **기준 커밋**: `d0c2e74` 동기화 → `3bff158`(`GEMINI.md`) + 이번 `docs/HANDOFF.md` 커밋으로 `origin/main` 반영 (앱 소스 무변경)
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM · 갤럭시 탭 S11 물리 RAM `12 GB`, AVF `6 GB`/`5.6 GiB` + `zRAM 4.0 GiB zstd`) / Antigravity
- **완료된 작업**:
  1. **갤럭시 탭 S11(12 GB) AVF 메모리 상한 확인 및 Linux VM `zRAM` 확장**:
     - AVF `8 GB` 설정 시 Android 호스트 메모리 보호 정책으로 터미널 VM 부팅이 차단됨을 확인하고, 안정 최대치인 **AVF `6 GB` (`5.6 GiB`) + 삼성 RAM Plus `4~6 GB`** 유지로 확정
     - 터미널 디스크 추가 점유(`0 MB`) 없이 APK 빌드 피크 안정성을 높이기 위해 `/etc/systemd/zram-generator.conf`를 `zram-size = ram / 4`(`1.4 GiB`) → **`zram-size = min(ram * 0.75, 4096)` (`4.0 GiB`, `zstd`)**로 변경 및 즉시 적용 확인
  2. **로컬 빌드 메모리 관리 정책 보강 (`GEMINI.md`, 커밋 `3bff158`)**:
     - `GEMINI.md` 4번 정리 절차에 `/home/droid/hop-build/apps/desktop/src-tauri/gen/android/gradlew --stop`을 추가해 빌드 완료 후 상주 중인 Gradle 데몬(RAM 약 `1.5~2 GB`)을 즉시 종료하도록 규칙 반영
  3. **원격 최신화 (`origin/main` 동기화)**:
     - Windows 작업 PC에서 푸시된 3건(`8f38115`, `2a841e8`, `d0c2e74`)을 `git pull --ff-only origin main`으로 충돌 없이 반영 후 `GEMINI.md` 커밋(`3bff158`) 푸시 완료
- **검증 및 APK 상태**:
  - 앱 소스 및 `third_party/rhwp` 무변경 (VM 메모리 최적화 및 `GEMINI.md`·`docs/HANDOFF.md`만 변경; `2a841e8` 기준 전체 테스트/린트 통과 상태 유지)
  - VM 리소스 확인: `free -h` 물리 `5.6 GiB`(가용 `5.0 GiB`) + `zRAM 4.0 GiB`(`zstd`, 사용 `0 B`), `/home/droid/hop-build` `571 MB`, `/dev/root` 남은 용량 `52G` (`18%`)
  - APK 현황: 최신 코드(`2a841e8`) 기준 Release APK는 Windows PC에서 빌드·검증 완료(`52.41 MB`, SHA-256 `e0831438…`, v2 서명 통과). 이 ARM64 Linux 로컬 `dist-apk/`의 기존 파일은 `d5c990f` 기준 빌드본(`cfca2a77…`)이므로 이 기기에서 최신 APK가 필요하면 `/home/droid/hop-build` 동기화 후 재빌드 필요
  - 보안 점검: `git status --short`에 키스토어·비밀번호·APK·`.so`·`tauri.settings.gradle` 미포함 확인
- **남은 이슈**:
  - upstream(`third_party/rhwp`) 자체 제약: 더블클릭/더블탭 단어 선택 미지원, HWPX·암호 문서 원본 덮어쓰기 미지원(`다른 이름으로 저장`으로 `.hwp` 저장)
  - `state.rs` Unix 전용 파일 권한 보존 테스트(`atomic_write_preserves_existing_unix_permissions`)는 Unix 환경에서만 실행됨
  - iOS 네이티브 앱(`.ipa`)은 macOS(Xcode) 환경 부재로 보류 상태(`gen/apple` 미생성, iOS Swift 플러그인·`'ios'` 플랫폼 분기 미구현)
  - ARM64 Linux 로컬 `/home/droid/hop-build`는 `d5c990f` 스냅샷 상태이므로, 이 기기에서 다음 APK 빌드 시 먼저 최신 커밋 반영 필요
- **다음 할 일**:
  1. 최신 Release APK(`2a841e8` 이후 반영본) 실사용 중 발견되는 Android 기기 특유 불편 사항이나 버그가 있으면 우선 보완 *(이 기기에서 재빌드 필요 시 `/home/droid/hop-build` 동기화 후 `GEMINI.md` 정책 적용)*
  2. 필요 시 모바일 터치·물방울 핸들·IME 시나리오 E2E 확장
  3. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml`·`app/tauri.properties` 버전 동기화 및 Release APK 재빌드(ARM64 Linux에서는 `GEMINI.md` 초경량·Gradle 데몬 정리 정책 적용)
  4. 추후 macOS(Xcode) 환경 확보 시 `tauri ios init` + `'ios'` 플랫폼 분기 + Swift 문서/PDF/인쇄 플러그인으로 iOS 포팅 착수

### [2026-12-01] (Windows 작업 PC) 레퍼런스 HOP 대비 Android 기능 최종 점검 및 iOS 포팅 보류 결정 기록
- **기준 커밋**: `2a841e8` 기반 → 이번 문서 갱신(`docs/HANDOFF.md`) 커밋으로 `origin/main` 반영 (앱 소스·APK 무변경)
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Windows 작업 PC (PowerShell 5.1) / Antigravity
- **완료된 작업**:
  1. **레퍼런스 HOP(`golbin/hop`) 대비 Android 기능 구현 최종 점검**:
     - 문서 열기/편집/저장(SAF 비절단 `"rw"`·롤백)/검색 가능 PDF 내보내기/인쇄/편집·서식·표·개체 핵심 기능 전체가 Android에서 동작하도록 구현 완료됨을 확인
     - Android 환경에 맞춰 데스크톱 전용 항목(`file:new-window`, `.home-drop-hint`, 단축키 표기, `UpdateNotice`, 스마트폰 좁은 화면 눈금자, IME 열림 시 스마트폰 상태바)만 선택 숨김 처리하고, 모바일 터치·물방울 핸들·퀵바·핀치 줌·IME 인셋/커서 스크롤·뒤로가기 보호를 최적화 적용 완료
  2. **iOS 앱 빌드 가능성 검토 및 보류 결정**:
     - `Cargo.toml`·`lib.rs`·`updates.rs`·`commands.rs`의 `target_os = "ios"` 기본 가드와 모바일 UI/터치 로직은 재사용 가능하나, Windows 로컬에서는 Xcode/iOS SDK 부재로 `.ipa` 직접 빌드가 불가하고 `gen/apple` 초기화·`'ios'` 플랫폼 분기(`desktop_platform`, `platform.ts`, `android.css`)·Swift 문서/공유/인쇄 플러그인 및 Apple 서명이 추가로 필요함을 확인
     - 이에 따라 **iOS 앱 포팅·빌드는 추후 macOS(Xcode) 환경이 갖춰졌을 때 착수하는 것으로 보류**하고, 당분간 Android 앱에 집중하기로 결정
- **검증 및 APK 상태**:
  - 앱 소스 및 `third_party/rhwp` 무변경 (직전 커밋 `2a841e8` 기준 전체 검증 통과 상태 유지: `test:studio` 29개 파일 216개, `android-safety`+`hop-version` 6/6, `build:studio`, `test:e2e` 7/7, `test:desktop` 단위 70+통합 24, `clippy:desktop` 경고 0건)
  - 최신 Android Release APK: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.41 MB`, `54,960,531` bytes, SHA-256 `e0831438c97048d8e0d2cd8fb7b23c424fb95817c4bc58a2a03be7a14fee07e3`, `apksigner verify` v2 서명 통과)
- **남은 이슈**:
  - upstream(`third_party/rhwp`) 자체 제약: 더블클릭/더블탭 단어 선택 미지원, HWPX·암호 문서 원본 덮어쓰기 미지원(`다른 이름으로 저장`으로 `.hwp` 저장)
  - `state.rs` Unix 전용 파일 권한 보존 테스트(`atomic_write_preserves_existing_unix_permissions`)는 Unix 환경에서만 실행됨
  - iOS 네이티브 앱(`.ipa`)은 macOS(Xcode) 환경 부재로 보류 상태(`gen/apple` 미생성, iOS Swift 플러그인·`'ios'` 플랫폼 분기 미구현)
- **다음 할 일**:
  1. 최신 Release APK(`HOP-0.5.4-android-arm64-release.apk`) 실사용 중 발견되는 Android 기기 특유 불편 사항이나 버그가 있으면 우선 보완
  2. 필요 시 모바일 터치·물방울 핸들·IME 시나리오 E2E 확장
  3. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml`·`app/tauri.properties` 버전 동기화 및 Release APK 재빌드(ARM64 Linux에서는 `GEMINI.md` 초경량 정책 적용)
  4. 추후 macOS(Xcode) 환경 확보 시 `tauri ios init` + `'ios'` 플랫폼 분기 + Swift 문서/PDF/인쇄 플러그인으로 iOS 포팅 착수

### [2026-12-01] (Windows 작업 PC) Android 터치·생명주기·CSS 5건 수정, `toolbar.ts`·`commands.rs`·`android_commands.rs` 리팩토링 및 Release APK 재빌드
- **기준 커밋**: `8f38115` 기반 → 이번 세션 변경 사항 커밋으로 `origin/main` 반영
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Windows 작업 PC (PowerShell 5.1) / Antigravity — Node 24, `pnpm@10.33.0`, Rust `1.93.1`, JDK 17, Android SDK API 36, Chrome headless CDP
- **완료된 작업**:
  1. **Android 버그·안정성 5건 수정**:
     - `mobile-touch-adapter.ts`·`main.ts`: `eventBus`의 `document-swapped`/`document-changed`/`document-mutated` 이벤트에 선택 핸들(`selectionHandles`) `clear()`/`sync()`를 연동해 오려두기·붙이기·삭제·문서 전환 후 물방울 핸들이 화면에 잔존하는 문제 수정
     - `mobile-ui-touch.ts`·`mobile-touch-adapter.ts`·`mobile-selection-handles.ts`: 참조 카운트 기반 공용 `createContainerScrollLock` 도입 및 `dispose()` 시 잠금 해제 보강으로 드래그·핸들 중첩 시 영구 스크롤 잠김 방지
     - `MainActivity.kt`·`HopAndroidPlugin.kt`: `WebView` 참조를 `WeakReference<WebView>`로 전환하고 `MainActivity.onDestroy()`에서 현재 Activity 참조 및 `lastInsetsKey` 초기화
     - `desktop-events.ts`·`editor-focus-guard.ts`·`mobile-touch-toolbar.ts`: 외부 파일 열기 취소 시 `"파일 로딩 중..."` 이전 상태 복원, Android 뒤로가기로 팝업/오버레이 닫은 뒤 및 퀵바 버튼 실행 후 `requestEditorFocusRestore()` 호출, `NON_EDITOR_CHROME_SELECTOR`에 `.hop-touch-quickbar`·`.hop-sel-handle` 추가
     - `styles/android.css`·`main.ts`: `html[data-mobile-touch="true"]`로 Android·coarse-pointer 중복 CSS 규칙 통합(`318 LOC → 238 LOC`)
  2. **잔여 대형 파일 리팩토링**:
     - `ui/toolbar.ts` (`710 LOC → 315 LOC`) → `ui/toolbar-line-spacing.ts`, `ui/toolbar-bullet-popup.ts`, `ui/toolbar-font-options.ts` 분리(불릿 팝업 인라인 하드코딩 hex 폴백도 테마 토큰으로 정리)
     - `commands.rs` (`692 LOC → 554 LOC`) → `commands_paths.rs` 분리(경로 검증·스테이징 경로 + 단위 테스트)
     - `android_commands.rs` (`317 LOC → 274 LOC`) → 비-Android 오류 헬퍼(`android_only_err`)로 정리
  3. **Android Release APK 재빌드 및 서명 검증**:
     - `node scripts/build-android-apk.mjs --release --skip-studio-build` 성공 및 `apksigner verify --verbose` v2 서명 통과
- **검증 및 APK 상태**:
  - `pnpm run test:studio`: **29개 파일, 216개 테스트 통과** (`mobile-touch-adapter.test.ts` +1, `desktop-events.test.ts` +1 추가)
  - `node --test tests/android-safety.test.mjs tests/hop-version.test.mjs`: **6/6 통과**
  - `pnpm run build:studio`: **`tsc && vite build` 통과** (`833ms`)
  - `pnpm run test:e2e`: **headless Chrome CDP E2E 7/7 통과** (`7.88s`)
  - `pnpm run test:desktop`: **단위 70개 + 통합 24개 통과**
  - `pnpm run clippy:desktop`: **경고 0건, 오류 0건 통과**
  - Android Release APK: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.41 MB`, `54,960,531` bytes, SHA-256 `e0831438c97048d8e0d2cd8fb7b23c424fb95817c4bc58a2a03be7a14fee07e3`, `apksigner verify` v2 서명 통과)
  - 보안·경계 점검: `third_party/rhwp` 무변경, `git status --short`에 키스토어·비밀번호·APK·`.so`·`tauri.settings.gradle` 미포함 확인
- **남은 이슈**:
  - upstream(`third_party/rhwp`) 기능 부재 항목: 더블클릭/더블탭 단어 선택 (`third_party/rhwp` 읽기 전용 정책으로 HOP 단 미구현)
  - `state.rs` Unix 전용 파일 권한 보존 테스트(`atomic_write_preserves_existing_unix_permissions`)는 Unix 환경에서만 실행됨
- **다음 할 일**:
  1. 필요 시 모바일 터치·물방울 핸들·IME 시나리오 E2E 확장
  2. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml`·`app/tauri.properties` 버전 동기화 및 Release APK 재빌드
  3. ARM64 Linux 기기에서 작업 재개 시 `git pull --ff-only origin main` 후 초경량 `/home/droid/hop-build`에서 동기화·빌드(`GEMINI.md` 정책 적용)

### [2026-12-01] (Windows 작업 PC) 편집·저장 UX 개선, 터치·Kotlin·TS·Rust 모듈 리팩토링 및 Android Release APK 재빌드
- **기준 커밋**: `0823df2` 기반 → 이번 세션 변경 사항 커밋으로 `origin/main` 반영
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Windows 작업 PC (PowerShell 5.1) / Antigravity — Node 24, `pnpm@10.33.0`, Rust `1.93.1`, JDK 17, Android SDK API 36, Chrome headless CDP
- **완료된 작업**:
  1. **편집·저장 UX 개선 및 E2E 실행기 정비**:
     - `tauri-bridge-types.ts`·`tauri-bridge.ts`·`command/commands/file.ts`: `DocumentOperationBusyError` 도입으로 저장 진행 중 재저장 시 `"저장 실패"` 경고(`alert`) 대신 상태 표시줄 안내만 표시
     - `command/commands/file.ts`·`main.ts`: 저장/다른 이름으로 저장/PDF 내보내기/최근 문서 열기/새 문서 생성 취소 시 `"저장 중..."` 등 진행 메시지가 남지 않고 이전 상태로 복원되도록 수정
     - `ui/recent-documents-dialog.ts`: 취소/닫기/목록 비우기 버튼 포커스 상태에서 `Enter` 입력 시 문서가 열리지 않고 해당 버튼이 동작하도록 수정, 취소 닫기 시 `MODAL_DIALOG_CLOSED_EVENT` 발행으로 에디터 포커스 복원
     - `tests/e2e/cdp-harness.mjs`: `pnpm.cmd` 스폰 대신 `process.execPath`로 Vite를 직접 실행·안전 종료하도록 정비해 Windows/macOS/Linux 전 환경에서 `pnpm run test:e2e` 실행 가능하게 개선
  2. **Android·공통 핵심 모듈 리팩토링**:
     - `core/mobile-touch-state.ts` 신설 및 `core/mobile-touch-adapter.ts` 상태 기계 분리(+ 단위 테스트 4건)
     - Android Kotlin 대형 파일 300 LOC 이하 분리: `AndroidPluginSupport.kt` 신설(`@InvokeArg`, `AndroidUiText`, `PendingIntentStore`), `AndroidDocumentSupport.kt` (`209 LOC`), `HopAndroidPlugin.kt` (`244 LOC`)
     - `core/tauri-bridge.ts` → `tauri-bridge-types.ts` + `tauri-bridge-dialogs.ts` 분리
     - `main.ts` → `host/toolbar-controls.ts` + `host/status-bar-events.ts` + `host/global-shortcuts.ts` 분리
     - Rust `state.rs` → `state_ops.rs` + `state_fingerprint.rs` + `state_tests.rs` 분리(`atomic_write` 유지)
  3. **Android Release APK 재빌드 및 서명 검증**:
     - `node scripts/build-android-apk.mjs --release --skip-studio-build` 성공 및 `apksigner verify --verbose` v2 서명 통과
- **검증 및 APK 상태**:
  - `pnpm run test:studio`: **29개 파일, 214개 테스트 통과** (`recent-documents-dialog.test.ts` 3건, `mobile-touch-state.test.ts` 4건, `file.test.ts` 2건 추가)
  - `node --test tests/android-safety.test.mjs tests/hop-version.test.mjs`: **6/6 통과**
  - `pnpm run build:studio`: **`tsc && vite build` 통과** (`705ms`)
  - `pnpm run test:e2e`: **headless Chrome CDP E2E 7/7 통과** (`7.77s`)
  - `pnpm run test:desktop`: **단위 70개 + 통합 24개 통과** (`state.rs` 신규 저장 중 편집 유지 테스트 포함; Unix 권한 테스트 1건은 `#[cfg(unix)]`)
  - `pnpm run clippy:desktop`: **경고 0건, 오류 0건 통과**
  - Android Release APK: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.45 MB`, `54,992,787` bytes, SHA-256 `2c14854c28cf02cf9221e3073699a7dec84c02656d176b8be6638acb8cd2f81c`, `apksigner verify` v2 서명 통과)
  - 보안·경계 점검: `third_party/rhwp` 무변경, `git status --short`에 키스토어·비밀번호·APK·`.so`·`tauri.settings.gradle` 미포함 확인
- **남은 이슈**:
  - 잔여 대형 파일 리팩토링 후보: `ui/toolbar.ts` (`710 LOC`), `commands.rs` (`692 LOC`), `android_commands.rs` (`317 LOC`), `tauri-bridge.ts` (`420 LOC`), `main.ts` (`380 LOC`)
  - upstream 기능 부재 항목: 더블클릭/더블탭 단어 선택 (`third_party/rhwp` 읽기 전용 정책으로 HOP 단에서는 미구현)
  - `state.rs` Unix 전용 파일 권한 보존 테스트(`atomic_write_preserves_existing_unix_permissions`)는 Unix 환경에서만 실행됨
- **다음 할 일**:
  1. 필요 시 모바일 터치·IME·SAF 시나리오 E2E 확장 및 잔여 대형 파일(`ui/toolbar.ts`, `commands.rs`) 점진적 분리
  2. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml`·`app/tauri.properties` 버전 동기화 및 Release APK 재빌드
  3. ARM64 Linux 기기에서 작업 재개 시 `git pull --ff-only origin main` 후 초경량 `/home/droid/hop-build`에서 동기화·빌드(`GEMINI.md` 정책 적용)

### [2026-12-01] (ARM64 Linux) 초경량 sparse `hop-build` 전환(`18GB → 571MB`), Release APK 재빌드 검증 및 빌드 정책 최신화
- **기준 커밋**: `d5c990f` 기반 → 이번 세션 변경 사항(`GEMINI.md`, `docs/HANDOFF.md`) 커밋으로 `origin/main` 반영
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM) / Antigravity — Node `v24.22.3`, `pnpm@10.33.0`, Rust `1.93.1` (`aarch64-linux-android`), JDK 17, Android SDK API 36
- **완료된 작업**:
  1. `/home/droid/hop-build`(`18GB`) 용량 원인 분석: `third_party/rhwp`의 미사용 대용량 데이터(`mydocs` `6.0G`, `pdf` `1.7G`, `samples`/`tools`/`tests` `1.5G`)와 `.git` 전체 히스토리(`7.9G`)가 약 `17.2GB`를 차지함을 확인하고 기존 `hop-build`와 미사용 `google-chrome-stable_current_arm64.deb`(`136MB`) 삭제
  2. `/home/droid/hop-build`를 `--depth 1` + `third_party/rhwp` **partial clone + sparse-checkout**(`--depth 1 --filter=blob:none --no-checkout`) 구조로 재구성(대용량 문서/테스트 제외, PDF 내장 폰트 `ttfs/opensource` 포함)
  3. 초경량 `hop-build`에서 `pnpm run test:studio` 및 `pnpm run build:android:release` 전체 실행·검증(기존 18GB 전체 클론 빌드와 1바이트 오차 없는 `54,979,011` bytes `52.43 MB`, `apksigner verify` v2 통과, `libhop_desktop.so`·`NotoSansKR-Regular.ttf`·`classes.dex`·`AndroidManifest.xml` 포함 확인) 후 `dist-apk/` 복사·재검증
  4. 빌드 후 산출물(`target/`, `app/build/`, `jniLibs/`, `studio-host/dist/`, `hop-build/dist-apk/`) 즉시 정리 → `/home/droid/hop-build` 최종 **`571 MB`** 유지(`18GB` 대비 약 `17.5GB` 절감), `/home/droid` 남은 용량 `35G` → **`52G`**(`18%`, +17GB 확보)
  5. `GEMINI.md` 및 `docs/HANDOFF.md` 3.5장에 초경량 sparse 구조 유지 및 확장 캐시 정리 정책 반영
- **검증 및 APK 상태**:
  - 앱 소스 코드 및 `third_party/rhwp` 무변경 (로컬 빌드 환경 최적화 및 문서/정책 파일만 변경)
  - `pnpm run test:studio`: **27개 파일, 205개 테스트 통과**
  - Android Release APK: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.43 MB`, `54,979,011` bytes, SHA-256 `cfca2a7787051484962ca9c8274479096b8aff95b7f346a6638afe513311d997`, `apksigner verify` v2 서명 통과)
  - 보안 점검: `git status --short`에 키스토어·비밀번호·APK·`.so`·`tauri.settings.gradle` 미포함 확인
- **남은 이슈**:
  - ARM64 Linux VM에는 데스크톱 GTK/WebKitGTK 개발 라이브러리가 없어 데스크톱 호스트 `pnpm run test:desktop`·`pnpm run clippy:desktop` 교차 확인은 Windows/macOS PC에서 필요(`state.rs` 신규 단위 테스트 3건 포함)
  - 낮음 우선순위 항목(13번): 더블클릭 단어 선택(upstream 기능 부재), Windows Ctrl+휠 고정 단계/`stopPropagation`, 최근 문서 `\\?\` 접두어, 최근 문서 대화상자 Cancel Enter 처리, 저장 중 Ctrl+S 재입력 경고, 진행 상태 메시지 잔존 등
  - 리팩토링 후보: `main.ts`·`tauri-bridge.ts`·`toolbar.ts`·`state.rs`·`commands.rs`·Kotlin 대형 파일 분리, 미사용 네이티브 편집 API 정리, 터치 어댑터 상태 기계화
- **다음 할 일**:
  1. Windows 작업 PC에서 최신 코드 pull 후 `pnpm run test:desktop` 및 `pnpm run clippy:desktop` 교차 확인
  2. 필요 시 낮음 우선순위(13번) UX 개선 및 대형 파일 리팩토링 진행
  3. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml` 버전 동기화 및 초경량 `/home/droid/hop-build`에서 Release APK 재빌드(`GEMINI.md` 정책 적용)

### [2026-12-01] (ARM64 Linux) 높음·중간 버그 12건(묶음 1~3 + 추가 8·12번) 일괄 수정, E2E 편입 및 Release APK 재빌드
- **기준 커밋**: `6eed21d` 기반 → 이번 세션 변경 사항 커밋으로 `origin/main` 반영
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM) / Antigravity — Node `v24.22.3`, `pnpm@10.33.0`, Rust `1.93.1` (`aarch64-linux-android` + `clippy`), JDK 17, Android SDK API 36, Google Chrome `158` (`arm64` headless CDP)
- **완료된 작업**:
  1. **묶음 1 — 입력·포커스·선택 상자 (1~3번)** 및 저장소 E2E 편입:
     - `apps/studio-host/src/host/editor-focus-guard.ts` 신설 및 `main.ts` 연동: 캡처 단계 `pointerdown`/`mousedown`에서 한글 IME 조합 중이면 `blur()`→`focus({ preventScroll: true })`로 조합을 먼저 확정해 원래 위치 입력 및 드래그 시 데이터 손실 차단
     - `#menu-bar`, `#icon-toolbar`, `#style-bar`, `#status-bar`, `#h-ruler`, `#v-ruler`, `#ruler-corner`, `.context-menu`, `.bullet-popup` 비편집 대상 `mousedown` 가드 적용 및 `command/commands/edit.ts`의 `edit:cut`/`edit:copy` 포커스 복원 보강
     - `ui/custom-select.ts`, `ui/toolbar-popup.ts`, `ui/toolbar.ts`: 서식 도구 모음 선택 상자(`sb-combo`, `sb-ls-select`) 확정 시 `trigger.focus()` 제거·에디터 포커스 복원(`hop-editor-focus-restore`), 마우스 오픈 팝업 `Escape` 시 에디터 포커스 유지, 줄 간격 직접 입력 중복 커밋 방지
     - Node 24 내장 `WebSocket` 기반 무의존 headless Chrome CDP E2E 테스트(`tests/e2e/cdp-harness.mjs`, `tests/e2e/input-focus-ime.test.mjs`, `pnpm run test:e2e`) 편입
  2. **묶음 2 — 데이터 손실 방지 (4·5·7번)**:
     - 저장 진행 중 편집 추적(`state.rs`, `commands.rs`, `android_commands.rs`, `tauri-bridge.ts`, `main.ts`, `file.ts`): 단조 증가 `editSequence`/`dirty_sequence` 도입으로 `exportHwp()` 스냅샷 이후 입력된 편집은 저장 완료 후에도 TS·Rust 양쪽에서 `dirty = true` 유지 및 창 닫기 안전 저장 중단
     - `AndroidManifest.xml` `configChanges`에 `fontScale|fontWeightAdjustment|layoutDirection|colorMode|navigation|touchscreen|mcc|mnc` 추가
     - `AndroidSafTransfer.kt` 신설(`AndroidDocumentSupport.kt` 위임): 스테이징 파일 사전 검증 + 기존 URI 임시 백업 + 비절단 `"rw"` `ParcelFileDescriptor`/`FileChannel` 덮어쓰기·`truncate`·`force(true)` 우선 적용(미지원 프로바이더는 `"wt"`/`"w"` 폴백) + 실패 시 원본 자동 복원
  3. **묶음 3 — 비동기화 및 터치·IME·CSS 범위 정리 (6번, 9~11번)**:
     - `commands.rs`의 `commit_staged_hwp_save`, `check_external_modification`, `export_pdf`, `export_pdf_from_hwp_path`, `list_local_fonts`, `read_local_font`를 `pub async fn` + `tauri::async_runtime::spawn_blocking`으로 전환
     - `mobile-touch-hit.ts`·`main.ts`: `computeTouchBorderTolerance`로 짧은 표 행 경계 허용치 클램핑(`min(10, max(4, floor(minH * 0.25)))`), 터치 UI·히트 확장을 `isMobileTouchUi`(Android/coarse)로 한정하고 마우스 포인터 입력 시 확장 비활성화
     - `main.ts`: `onVirtualKeyboardShown`의 `updateCaret(true)` → `updateCaret(false)` 수정으로 IME 열림 시 커서 스크롤 정상화
     - `styles/android.css`·`main.ts`: `.md-sub.open`, `.modal-overlay .dialog-wrap` overflow, 태블릿 `768~1480px` `.menu-dropdown` 규칙 및 `installMobileViewportSupport`를 Android/coarse-pointer 환경으로 한정
  4. **추가 수정 (8번 · 12번)**:
     - `command/commands/edit.ts`: 중첩 표(`cellPath.length > 1`) `copySelectionInCellByPath`/`exportSelectionInCellHtmlByPath` 지원 및 WASM 복사 `ok: false` 시 클립보드 덮어쓰기·잘라내기 삭제 차단
     - `state.rs` `atomic_write`: `#[cfg(unix)]`에서 기존 파일 권한을 임시 파일에 복사한 뒤 `persist`해 `0600` 권한 축소 방지
  5. **로컬 Release APK 재빌드 및 캐시 정리 (`GEMINI.md` 정책)**:
     - `/home/droid/hop-build`에서 Release 전용 빌드(`pnpm run build:android:release`, Debug 생략) → `apksigner verify` v2 통과 → `dist-apk/HOP-0.5.4-android-arm64-release.apk` 복사 → `target/`·`app/build/` 즉시 삭제(**2,553 MB** 확보, `/home/droid` 남은 용량 **35G**)
- **검증 및 APK 상태**:
  - `pnpm run test:studio`: **27개 파일, 205개 테스트 통과**
  - `pnpm run test:upstream`: **39개 테스트 통과**
  - `node --test tests/android-safety.test.mjs`: **5/5 통과**
  - `pnpm run build:studio`: **`tsc && vite build` 통과**
  - `pnpm run test:e2e`: **headless Chrome CDP E2E 7/7 통과**
  - Rust (`cargo clippy --target aarch64-linux-android --lib -- -D warnings`): **경고 0건, 오류 0건 통과**
  - Android Release APK: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.43 MB`, SHA-256 `a533bf63f792c9757beafe3fcca0857e03caeb10ef0c042dc434cabef60fe830`, `apksigner verify` v2 서명 통과)
  - `third_party/rhwp` 무변경, 제외 파일(키스토어/APK/`.so`/`tauri.settings.gradle`) Git 미포함 확인
- **남은 이슈**:
  - 이 ARM64 Linux VM에는 데스크톱 GTK/WebKitGTK 개발 라이브러리가 없어 데스크톱 호스트 `pnpm run test:desktop`·`pnpm run clippy:desktop` 실행은 생략(Android 타깃 `--lib` clippy 및 Release 빌드로 Rust 컴파일 검증 대체; `state.rs` 신규 단위 테스트 3건 포함 실행은 Windows/macOS PC에서 확인 필요)
  - 낮음 우선순위 항목(13번): 더블클릭 단어 선택(upstream 기능 부재), Windows Ctrl+휠 고정 단계/`stopPropagation`, 최근 문서 `\\?\` 접두어, 최근 문서 대화상자 Cancel Enter 처리, 저장 중 Ctrl+S 재입력 경고, 진행 상태 메시지 잔존 등
  - 리팩토링 후보: `main.ts`·`tauri-bridge.ts`·`toolbar.ts`·`state.rs`·`commands.rs` 대형 파일 분리, 미사용 네이티브 편집 API 정리, 터치 어댑터 상태 기계화
- **다음 할 일**:
  1. Windows 작업 PC에서 최신 코드 pull 후 `pnpm run test:desktop` (신규 `state.rs` 단위 테스트 포함) 및 `pnpm run clippy:desktop` 교차 확인
  2. 필요 시 낮음 우선순위(13번) UX 개선 및 대형 파일 리팩토링 진행
  3. 추후 버전 업그레이드/배포 시 `package.json`·`tauri.conf.json`·`Cargo.toml` 버전 동기화 및 Release APK 재빌드

### [2026-12-01] (Windows 작업 PC) 전체 소스 분석 및 브라우저 E2E 자체 테스트 — 입력 불가·데이터 손실 버그 확인 (코드 수정 없음)
- **기준 커밋**: `1189733` 이후 이 기록이 포함된 커밋 (문서만 변경, 앱 코드 무변경)
- **작업 환경**: Windows 11 Pro 작업 PC / Claude Code — headless Chrome + `puppeteer-core@25.16.0`(저장소 밖 임시 폴더 설치)로 `pnpm --filter @golbin/hop-studio-host dev`(127.0.0.1:7700)에 접속해 실제 마우스·키보드·IME(CDP `Input.imeSetComposition`)·터치 입력 재현
- **운영 방침 변경**:
  - 실기기 점검은 진행하지 않음 → 소스 분석 + 자동 테스트(Vitest, cargo test, 브라우저 E2E)로 검증
  - 기기에는 항상 기존 앱 삭제 후 설치하므로 Windows/Linux 빌드 간 서명 키 불일치는 문제 없음 (서명 통일 작업 불필요)
  - 위 두 항목에 따라 아래 2026-11-30 기록들의 "실기기 점검"·"서명 키 통일" 예정 항목은 더 이상 진행하지 않음
  - GitHub Actions는 저장소 설정에서 비활성화 완료(Actions 탭 404 확인), push 시 실행 여부 확인
- **E2E 결과 요약**: 42개 시나리오 중 30개 통과. Enter/Delete/Backspace/Undo/전체 선택/복사·잘라내기·붙여넣기/Shift+클릭은 정상, 아래 문제는 재현 확인
- **확인된 문제 (우선순위순)**:
  1. **[높음·재현] 한글 조합 중 마우스/터치로 선택·클릭하면 입력이 원래 조합 위치로 들어감** — upstream `input-handler-mouse.ts:810`의 `preventDefault()`로 조합이 확정되지 않음. 조합 중 드래그 후 한글을 이어 입력하면 선택 영역부터 원래 조합 위치까지 **삭제(데이터 손실)**. Android 터치 길게 눌러 드래그도 동일. → HOP에서 capture 단계 `pointerdown`/`mousedown` 시 조합 중이면 textarea `blur()`→`focus()`로 확정하는 방식으로 해결 확인(E2E 4종 통과, 저장소 미반영)
  2. **[높음·재현] 클릭 후 키보드 입력이 조용히 사라짐(포커스 유실)** — 상태 표시줄 확대/축소/폭·쪽 맞춤 버튼, 상태 메시지, 가로 눈금자, 서식 도구 모음 빈 영역(upstream `main.ts:895-903`의 #780 mousedown 가드가 HOP `main.ts`에 누락), 우클릭 메뉴 "잘라내기"(HOP `command/commands/edit.ts` 오버라이드가 포커스 복원 누락). 포커스 유실 상태에서는 `main.ts:352` 때문에 Ctrl+Z 등 단축키도 무반응
  3. **[높음·재현] 스타일 사용자 지정 선택 상자** — 선택 후 포커스가 트리거 버튼에 남아 입력 유실, 이후 ↓ 키가 문단 스타일을 변경(`ui/custom-select.ts:74`)
  4. **[높음·코드 확인] 저장 진행 중 입력한 편집이 저장됨으로 처리되어 종료 시 유실** — `tauri-bridge.ts:389`(이미 dirty면 무시), `state.rs:217-221`(revision 미증가), `state.rs:290/677` + `tauri-bridge.ts:727/741`(저장 완료 시 dirty=false 덮어씀)
  5. **[높음·코드 확인] Android 시스템 글꼴 크기 등 변경 시 Activity 재생성 → 앱 재시작으로 편집 내용 유실** — `AndroidManifest.xml:16` `configChanges`에 `fontScale|fontWeightAdjustment|layoutDirection|colorMode|navigation|touchscreen|mcc|mnc` 누락 (기기 미검증)
  6. **[높음·코드 확인] 데스크톱 PDF 내보내기·저장 커밋·외부 변경 검사·글꼴 읽기가 동기 `#[tauri::command] fn`이라 UI 스레드 정지** (`commands.rs`; 35쪽 PDF 약 47초 측정) → `async` + `spawn_blocking` 전환 필요
  7. [중간·코드 확인] Android SAF 저장이 `"wt"`로 원본을 먼저 비움(`AndroidDocumentSupport.kt:187-202`) — 실패 시 원본 손상
  8. [중간·코드 확인] `edit.ts` 잘라내기/복사가 중첩 표(`cellPath`) 미지원, 복사 실패(`ok:false`)를 무시하고 잘라내기 시 삭제 진행
  9. [중간·재현] 터치 지원 기기(`navigator.maxTouchPoints > 0`인 데스크톱 포함)에서 표 경계 판정 허용치 10으로 확대(`mobile-touch-hit.ts:106-114`) → 행 높이 절반 이상 영역 클릭 시 커서가 셀로 들어가지 않고 크기 조절 시작(크기는 변하지 않음)
  10. [중간·코드 확인] 가상 키보드 열림 시 커서 스크롤이 실제로는 동작하지 않음 — `main.ts:283`이 `updateCaret(true)`(skipScroll) 호출
  11. [중간·코드 확인] Android 전용 CSS/뷰포트 코드의 데스크톱 적용 — `android.css:91`(`.md-sub.open` 고정), `android.css:101-115`(대화상자 overflow), `installMobileViewportSupport` 무조건 설치(창 폭 1024px 이하 자동 배율 변경)
  12. [중간·코드 확인] macOS/Linux 저장 시 임시 파일 권한(0600)으로 원본 권한이 바뀜(`state.rs` atomic write)
  13. [낮음] 더블클릭 단어 선택 미지원(upstream 기능 부재), Windows Ctrl+휠 확대 고정 단계·`stopPropagation`(`main.ts:436-453`), 최근 문서 경로에 `\\?\` 접두어, 최근 문서 대화상자 Cancel에서 Enter 시 문서 열림, 저장 중 Ctrl+S 재입력 시 "저장 실패" 경고, 진행 상태 메시지 잔존 등
- **리팩토링 후보**: `main.ts` 710줄(`initialize` 218줄 — 툴바·상태 표시줄·문서 수명주기를 `host/`로 분리), `tauri-bridge.ts` 775줄, `toolbar.ts` 699줄, `state.rs` 1153줄·`commands.rs` 666줄, Kotlin 2개 파일 300줄 초과, 호출되지 않는 네이티브 편집 API(`query_document`/`mutate_document`/`render_page_svg`/`export_pdf`, 약 230줄), 240줄 클로저인 터치 어댑터의 상태 기계화
- **검증 및 APK 상태**: 저장소·`third_party/rhwp` 무변경, APK 재빌드 없음
- **다음 작업 예정**:
  1. 입력 관련 묶음 수정(1~3번: 조합 확정 + 포커스 유실 + 선택 상자) → E2E 시나리오를 저장소 테스트로 편입해 회귀 방지
  2. 데이터 손실 묶음 수정(4·5·7번)
  3. PDF 내보내기 비동기화(6번), 터치·CSS 범위 정리(9~11번), 리팩토링
  - 비자명한 변경이므로 착수 전 `AGENTS.md` 규칙에 따라 Problem 1-Pager 작성

### [2026-11-30] (ARM64 Linux) 로컬 빌드 폴더(`/home/droid/hop-build`) 정리 및 Release 전용·캐시 자동 정리 정책 수립
- **기준 커밋**: `1494b83` 기반 → 이번 세션 변경 사항(`GEMINI.md`, `docs/HANDOFF.md`) 커밋으로 `origin/main` 반영
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM) / Antigravity
- **완료된 작업**:
  1. `/mnt/shared/projects/HopAppProject`(`virtiofs`)와 네이티브 ext4(`/home/droid/hop-build`) 간 로컬 APK 빌드 제약 확인 및 삭제 전 안전 점검 완료(`scripts/build-android-apk.mjs` 원격 동일, Release APK `dist-apk/` 보관, 서명 키 `/home/droid/.hop-signing/` 바이트 일치 확인)
  2. 대용량 로컬 빌드 폴더 `/home/droid/hop-build`(`18,664 MB`, 약 `18.23 GiB`) 안전 삭제 완료 → `/dev/root` 사용량 `27G (44%)` → `8.7G (14%)`로 **`18,564 MB`(약 `18.13 GiB`)** 확보(남은 용량 `36G` → `54G`)
  3. 프로젝트 영구 규칙 파일 `GEMINI.md` 신규 추가: 향후 ARM64 Linux 로컬 APK 빌드 시 **Debug 생략 + Release APK만 빌드 + `apksigner verify` 검증·`dist-apk/` 복사 + `apps/desktop/src-tauri/target/` 및 `apps/desktop/src-tauri/gen/android/app/build/` 즉시 삭제**(`third_party/rhwp`·`node_modules` 유지)를 기본 정책으로 고정
  4. `origin/main`(`1494b83`, GitHub Actions APK 워크플로 제거 및 로컬 빌드 기준 확정) 동기화 후 `docs/HANDOFF.md` 3.5장·6장 최신화
- **검증 및 APK 상태**:
  - 앱 코드·빌드 스크립트·`third_party/rhwp` 무변경 (문서 및 에이전트 규칙 파일만 변경)
  - 보안 점검: `git status --short`에 키스토어·비밀번호·`dist-apk/`·바이너리 미포함 확인
  - 기존 검증 완료 Release APK 유지: `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.26 MB`, v2 서명 검증 통과)
  - 로컬 빌드 도구(`~/Android`, `~/.local`, `~/.cargo`) 및 서명 키(`/home/droid/.hop-signing/`) 정상 유지
- **남은 이슈**:
  - Windows PC 빌드(원래 키 `c37533dc…`)와 ARM64 Linux 빌드(Linux 기기 로컬 키 `/home/droid/.hop-signing/`)의 서명이 다름 → 기기에 서로 바꿔 설치할 때는 기존 앱 삭제 필요(서명 통일 시 Windows `hop-release.keystore`를 Linux 기기로 안전하게 전달 필요, Git·메신저 평문 전달 금지)
  - `/home/droid/hop-build`가 현재 삭제된 상태이므로, 다음 ARM64 Linux 로컬 APK 빌드 시 1회에 한해 `--depth 1` 재클론·서브모듈 초기화 및 초기 컴파일 시간 소요(이후에는 `GEMINI.md` 정책에 따라 `target/`·`app/build/` 캐시만 정리하고 `third_party/rhwp`·`node_modules` 유지)
  - 저장소 `Settings → Actions → General → Disable actions` 적용 후 push 시 HOP CI 미실행 여부 확인
- **다음 할 일**:
  1. 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 실기기에서 `HOP-0.5.4-android-arm64-release.apk` 설치 후 IME 커서 가시성, 120Hz 드래그 선택, 분할 화면 전환 실사용 점검
  2. (선택) Windows PC의 `hop-release.keystore`를 ARM64 Linux 기기(`/home/droid/.hop-signing/`)로 안전하게 옮겨 PC·Linux 로컬 빌드 간 서명 키 통일
  3. 추후 ARM64 Linux에서 로컬 APK 재빌드 시 `GEMINI.md` 정책(Debug 생략 + Release 빌드 + 빌드 후 캐시 즉시 정리) 적용

### [2026-11-30] (Windows 작업 PC) GitHub Actions APK 워크플로 제거, 전체 검증 및 APK 재빌드
- **기준 커밋**: `679a8d7` 이후 이 기록이 포함된 커밋으로 `origin/main`에 반영 (`.github/workflows/android-apk.yml` 삭제, `docs/HANDOFF.md` 갱신)
- **작업 환경**: Windows 11 Pro 작업 PC (PowerShell 5.1) / Claude Code — Node `v24.13.0`, `pnpm@10.33.0`, Rust `1.93.1`, JDK 17, Android SDK API 36, NDK `27.3.13750724`
- **완료된 작업**:
  1. 빌드 방식 확정: APK는 Windows 작업 PC 또는 Linux에서 직접 빌드하고 GitHub Actions는 사용하지 않음 → `.github/workflows/android-apk.yml` 삭제, 3.6장(Actions·Secrets 안내) 및 관련 다음 할 일 삭제
     - 원본 HOP 워크플로(`ci.yml`, `hop-desktop.yml`, `pages.yml`)는 upstream 동기화와 `tests/rhwp-baseline.test.mjs` 검사를 위해 파일로 유지하고, 실행은 저장소 설정에서 Actions를 비활성화해 막기로 결정
  2. ARM64 Linux 세션에서 수정된 `scripts/build-android-apk.mjs`로 Windows에서 Release/Debug APK 재빌드 → 11-27 빌드본과 SHA-256 완전 동일 (스크립트 변경 후에도 Windows 결과물 무변화 확인)
- **검증 및 APK 상태**:
  - `test:studio`: 26개 파일, 190개 테스트 통과 / `build:studio`: 통과 / `test:desktop`: 단위 68개 + 통합 24개 통과 / `clippy:desktop`: 경고 0건
  - `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.27 MB`, SHA-256 `10e5f33ccf952e0452fbe6aea66558784fe215fca2e423c27ac5e3c07004fae1`, 서명 인증서 SHA-256 `c37533dc24dc6d574bed2d5194aeec5b2fc010bd76eb0d7d39df3c208986e054` = Windows 원래 키, `apksigner` v2 검증 통과)
  - `dist-apk/HOP-0.5.4-android-arm64-debug.apk` (`647.33 MB`, SHA-256 `b1bf8fb158552b95403eb4a2e6172f3d8e203cb61682a1e77dc28e31fc5d81db`, 디버그 키, v2 검증 통과)
  - `third_party/rhwp` 무변경, 작업 트리에 키스토어·APK·`.so` 등 제외 파일 없음
- **미해결 이슈 / 다음 작업 예정**:
  - 저장소 `Settings → Actions → General → Disable actions` 적용(웹에서 사용자 진행) 후, push 시 HOP CI가 더 이상 실행되지 않는지 확인
  - 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 실기기에서 IME 커서 가시성, 120Hz 드래그 선택, 분할 화면 전환 실사용 점검
  - Windows PC 빌드(원래 키 `c37533dc…`)와 ARM64 Linux 빌드(Linux 기기 로컬 키)의 서명이 다름 → 기기에 서로 바꿔 설치할 때는 기존 앱 삭제 필요. 통일하려면 Windows `hop-release.keystore`를 Linux 빌드 기기로 안전하게 옮길 것 (Git·메신저 평문 전달 금지)

### [2026-11-30] (ARM64 Linux) Android 빌드 스크립트 보강 및 로컬 Release APK 빌드 완료
- **기준 커밋**: `5bc7713` (`origin/main` 반영 완료)
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM, 8코어, RAM 5.6 GB) / Antigravity
  - 네이티브 ARM64: Node `v24.22.3`, `pnpm@10.33.0`, Rust `1.93.1` (`aarch64-linux-android` + `clippy`), Temurin JDK `17.0.21.1`
  - `qemu-user-static` + Debian `amd64` 런타임(`libc6:amd64`, `libstdc++6:amd64`, `zlib1g:amd64`, `libtinfo6:amd64`)으로 Google 공식 Android SDK 36 · Build-Tools `36.0.0` · NDK `27.2.12479018` 실행
- **완료된 작업**:
  1. `scripts/build-android-apk.mjs` 새 클론·Linux 직접 빌드 호환 보강:
     - `cargo build` 전 `WRY_ANDROID_KOTLIN_FILES_OUT_DIR`(`generated/`) 자동 생성(새 클론에서 `tauri` `build.rs`의 `canonicalize` 패닉 수정)
     - 비-Windows 환경에서 `gradlew` 실행 권한(`0755`) 자동 부여
     - `app/tauri.properties` 미존재 시에만 `package.json` 버전 기준 자동 생성(기존 작업 PC 파일 무변경)
     - 키스토어 미배치 시 미서명 Release APK(`app-arm64-release-unsigned.apk`) 안전 수집
  2. ARM64 Linux 로컬 빌드 환경 구축 및 네이티브 ext4(`/home/droid/hop-build`)에서 서명된 Release APK 생성 후 `dist-apk/HOP-0.5.4-android-arm64-release.apk` 복사 완료(로컬 서명 키는 `/home/droid/.hop-signing/`에 `chmod 600` 보관, Git 미추적)
  3. `docs/HANDOFF.md` 3.5장 및 6장 인수인계 기록 최신화
- **검증 및 APK 상태**:
  - `test:studio`: 26개 파일, 190개 테스트 통과 / `build:studio`: 통과 (`2.00s`)
  - `third_party/rhwp`: 무변경 확인
  - `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.26 MB`, SHA-256 `e8fc6a9ec456463c7f77b3d40fd04e5d9ed6df7e6e45b7a90bf6998a2982cb1d`, `apksigner verify` v2 서명 검증 통과)
  - `test:desktop` / `clippy:desktop`: 이 ARM64 VM에 데스크톱 GTK/WebKitGTK 개발 라이브러리가 없어 미실행 (Windows 작업 PC에서 검증 — 위 `(Windows 작업 PC)` 기록 참고)
- **남은 이슈**:
  - 이번 로컬 Release APK는 이 기기에서 새로 생성한 로컬 키로 서명되었으므로, 이전 Windows PC 키스토어로 설치된 HOP 앱이 있다면 기기에서 기존 앱 삭제 후 설치 필요(서명 통일을 원하면 기존 Windows `hop-release.keystore`를 이 기기로 안전하게 전달 필요)
- **다음 할 일**:
  1. 생성된 `HOP-0.5.4-android-arm64-release.apk`를 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 실기기에 설치해 IME 커서 가시성, 120Hz 드래그 선택, 분할 화면 전환 실사용 점검
### [2026-11-27] Android 모바일·태블릿 포팅, 터치/성능 최적화, APK 검증 및 초기 Push 완료
- **기준 커밋**: `212d0ae` (`origin/main` — `https://github.com/princebyun/HopAppProject.git`)
- **작업 환경**: Windows (PowerShell 5.1), Node 24, pnpm 10.33.0, Rust 1.93.1, JDK 17, Android SDK API 36
- **완료된 작업**:
  1. Android Tauri 2 네이티브 포팅(`MainActivity.kt`, `HopAndroidPlugin.kt`, `AndroidDocumentSupport.kt`, `android_bridge.rs`, `android_commands.rs`) 및 SAF 열기/저장/읽기 전용 URI 감지/외부 인텐트/인쇄/PDF 내보내기/앱 내부 종료(`file:quit`, 홈 `앱 종료`, 뒤로가기 미저장 보호) 구현
  2. JPEG EXIF 회전 정방향 정규화(삽입 시 `<canvas>` 보정 + 메모리 즉시 해제, PDF 내보내기 시 Rust SVG 이미지 픽셀 보정) 구현
  3. 모바일·태블릿(갤럭시 S25/S26 울트라, 갤럭시 탭 S11) 반응형 UI 및 터치·드래그 최적화 완료:
     - `220ms` 길게 누르기 다중 글자 연속 선택, 시작/끝 물방울 선택 핸들, 우측 하단 플로팅 퀵바, 개체(`±24px`)/표 경계선(`±10px`) 터치 확장, `10×8` 표 그리드 터치
     - 120Hz `requestAnimationFrame` 프레임 병합(드래그 선택·핸들·핀치 줌), 무할당 핸들 동기화, `ResizeObserver` 분할 화면 폭 맞춤
     - Edge-to-Edge 가상 키보드(`WindowInsetsCompat.Type.ime()`) 하단 인셋 반영 및 활성 커서 자동 스크롤
     - 캐시 보존 주기 분리(문서 12h / 스테이징 15m), PDF 글꼴 O(1) 직결 추출, 비동기 최근 문서 미리보기 및 고아 `.svg` 정리, 300 LOC 모듈 분리
  4. 한글 `README.md` 작성(앱 설명, 구동 환경, 사용법, 원본 HOP·`rhwp` 출처 링크, MIT 저작권/상표권 고지) 및 `origin/main` Push 완료
- **검증 및 APK 상태**:
  - `test:studio`: 26개 파일, 190개 테스트 통과 / `build:studio`: 통과
  - `test:desktop`: 단위 68개 + 통합 24개 통과 / `clippy:desktop`: 경고 0건
  - `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.27 MB`, v2 서명 검증 통과)
  - `dist-apk/HOP-0.5.4-android-arm64-debug.apk` (`647.33 MB`, v2 서명 검증 통과)
- **다음 작업 시 참고 / 후보 항목**:
  - 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 실기기에서 가상 키보드(IME) 열림 시 커서 가시성, 120Hz 드래그 선택, 분할 화면 전환 실사용 최종 점검
  - 필요 시 GitHub Releases에 서명된 Release APK 업로드 검토

---

### [템플릿 — 다음 세션 종료 시 복사해 위에 추가]
```markdown
### [YYYY-MM-DD] 작업 제목 요약
- **기준 커밋**: `<commit-hash>` (`origin/main`)
- **작업 환경**: `<OS / 작업 PC 구분 / 사용 AI>`
- **완료된 작업**:
  1. ...
- **검증 및 APK 상태**:
  - `test:studio`: ... / `build:studio`: ... / `test:desktop`: ... / `clippy:desktop`: ...
  - APK 재빌드 여부 및 `apksigner` 검증 결과: ...
- **미해결 이슈 / 다음 작업 예정**:
  - ...
```
