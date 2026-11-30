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
| | `.../HopAndroidPlugin.kt` | Tauri 2 Android 플러그인 커맨드(SAF 열기/저장, URI 쓰기/읽기, 외부 뷰어 열기, WebView 인쇄, PDF 글꼴 추출, 앱 종료 `exitApp`) |
| | `.../AndroidDocumentSupport.kt` | SAF 읽기 전용 URI 판별(`FLAG_SUPPORTS_WRITE`), 파일 복사/캐시 정리(문서 12시간·스테이징 15분), PDF 폰트 O(1) 직결 추출 |
| | `.../app/build.gradle.kts`, `proguard-rules.pro`, `AndroidManifest.xml` | Android 빌드·서명·R8 Keep 규칙(`com.planbyun.hop.**`, `app.tauri.**`), `.hwp`/`.hwpx` 파일 인텐트 필터 |
| **Rust 백엔드** | `apps/desktop/src-tauri/src/android_bridge.rs`, `android_commands.rs` | Android 플러그인 JNI/IPC 브리지, 비동기 최근 문서 미리보기 생성, 스테이징 저장 및 PDF 내보내기 |
| | `apps/desktop/src-tauri/src/pdf_image_orientation.rs`, `pdf_export.rs` | PDF 내보내기 시 SVG 내 JPEG EXIF 방향(Orientation 2~8) 정방향 픽셀 정규화 |
| | `apps/desktop/src-tauri/src/recent_documents.rs`, `commands.rs` | 최근 문서 목록 관리, 고아 `.svg` 썸네일 자동 정리, `destroy_current_window` 종료 처리 |
| **Studio 프론트엔드 (TS/CSS)** | `apps/studio-host/src/core/mobile-touch-adapter.ts` | 1손가락 스크롤 / `220ms` 길게 누르기 다중 글자 연속 선택 / 가로 스와이프 선택 / 더블탭 편집 진입 / 120Hz RAF 병합 |
| | `apps/studio-host/src/core/mobile-touch-hit.ts` | 개체 크기·회전 핸들 터치 판정(`±24px`) 및 표 셀 경계선 판정(`±10px`) 확장 |
| | `apps/studio-host/src/core/mobile-selection-handles.ts` | 시작·끝 물방울 모양 터치 선택 핸들(`.hop-sel-handle`), 무할당 DOM 동기화 및 120Hz RAF 병합 |
| | `apps/studio-host/src/core/mobile-ui-touch.ts` | 공용 120Hz 프레임 병합기(`createFrameCoalescer`), `TableCreateDialog` `10×8` 그리드 터치, 팝업 뷰포트 클램핑 |
| | `apps/studio-host/src/core/mobile-viewport.ts` | 2손가락 핀치 줌(120Hz RAF 병합), `ResizeObserver` 분할 화면 폭 자동 맞춤, IME 열림 시 활성 커서 자동 스크롤 |
| | `apps/studio-host/src/ui/mobile-touch-toolbar.ts` | 우측 하단 플로팅 터치 퀵바(`드래그 선택` 토글, `복사`, `오려두기`, `붙이기`, `메뉴 ⋯`) |
| | `apps/studio-host/src/core/image-orientation.ts`, `src/command/commands/insert.ts` | 이미지 삽입 시 JPEG EXIF 정방향 보정 및 `<canvas>`(`0×0`)·`img.src` 메모리 즉시 해제 |
| | `apps/studio-host/src/core/desktop-events.ts`, `src/command/commands/file.ts` | Android 뒤로가기 팝업 우선 닫기·미저장 종료 보호, `file:quit` 종료 커맨드 |
| | `apps/studio-host/src/styles/android.css`, `src/styles/mobile-touch.css` | 스마트폰·태블릿 반응형 레이아웃, IME 열림 시 `#status-bar` 숨김, 퀵바 및 물방울 핸들 스타일 |
| **APK 빌드 자동화** | `scripts/build-android-apk.mjs`, `package.json` | Studio 빌드 → Rust `aarch64-linux-android` 컴파일 → `jniLibs`/PDF 폰트 배치 → Gradle APK 패키징 → `dist-apk/` 복사 |

---

## 3. APK 빌드 및 검증 가이드 (다른 PC 재현 절차)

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
pnpm run test:studio      # Vitest (최근 기준: 26개 파일, 190개 테스트 통과)
pnpm run build:studio     # TypeScript 타입 체크(tsc) + Vite 프로덕션 번들
pnpm run test:desktop     # Rust 단위 테스트 68개 + 통합 테스트 24개 통과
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
| **Signed Release APK** | `dist-apk/HOP-0.5.4-android-arm64-release.apk` | 약 `52.27 MB` | **실기기 설치용**, Rust `--release` + R8 난독화/최적화 + v2 서명 |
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
- Android 공유 스토리지(`/mnt/shared`) 마운트 환경에서 `third_party/rhwp`(약 81,700개 파일)를 직접 체크아웃하면 호스트 파일시스템 열기 제한(`Too many open files`)에 걸릴 수 있습니다. ARM64 Linux VM에서 로컬 빌드할 때는 네이티브 ext4 경로(예: `/home/droid/hop-build`)에서 빌드한 뒤 최종 APK만 `dist-apk/`로 복사하세요.
- `apps/studio-host/src/command/commands/file.ts`의 `hopOnlyCommands`에서 `file:export-pdf` 항목은 `tests/rhwp-baseline.test.mjs` 정규식 검사를 위해 배열의 마지막 위치에 유지해야 합니다.
- Windows 환경(`core.autocrlf=true`, 경로 구분자 `\`)에서는 `node --test tests/rhwp-baseline.test.mjs`와 `tests/rhwp-boundary.test.mjs` 일부가 CRLF/백슬래시 차이로 실패할 수 있습니다. `tests/hop-version.test.mjs`, `test:studio`, `test:desktop`, `clippy:desktop` 결과와 분리해 판단하세요.
- `pnpm run build:studio`의 `apps/studio-host/src/core/mobile-touch-adapter.test.ts`·`mobile-viewport.test.ts` 등에서는 `requestAnimationFrame` 목 콜백을 배열 큐(`rafQueue`)로 관리해 TypeScript `never` 좁히기 오류를 방지했습니다.

### 3.6 GitHub Actions 클라우드 APK 빌드 (ARM64 Linux 등 로컬 SDK 미설치 환경 권장)
로컬에 Android SDK/NDK(x86_64)가 없거나 ARM64 Linux 환경인 경우, `.github/workflows/android-apk.yml` (**HOP Android APK**) 워크플로를 GitHub Actions `ubuntu-24.04`에서 수동 실행(`workflow_dispatch`)해 APK를 빌드하고 Artifacts에서 내려받을 수 있습니다.

1. **Release 서명용 GitHub Secrets (선택 — 실기기 정식 서명 유지 시 권장)**
   저장소 `Settings → Secrets and variables → Actions`에 아래 4개 Secret을 등록합니다.
   - `ANDROID_KEYSTORE_BASE64`: 기존 `hop-release.keystore`의 base64 인코딩 문자열 (예: `base64 -w 0 hop-release.keystore` 또는 PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes("hop-release.keystore"))`)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
2. **워크플로 실행 방법**
   - GitHub 저장소 `Actions → HOP Android APK → Run workflow` 선택
   - `build_mode`: `both` / `release` / `debug` 선택
   - `run_checks`: `true` 권장 (`test:studio`, `build:studio`, `test:desktop`, `clippy:desktop` 선행 검증)
   - `sign_release_with_temp_key`: 위 Secrets가 아직 없을 때 임시 서명 키로 설치 가능한 Release APK를 만들고 싶을 때만 `true` (기존 실기기 설치본 삭제 후 설치 필요)
   - `create_release` + `release_tag`: 체크 시 GitHub Draft Release에 APK 및 `SHA256SUMS.txt` 자동 첨부
3. **산출물 확인**: 실행 완료 후 Job Summary에서 서명 검증(`apksigner verify`) 결과를 확인하고 `hop-android-apk-<build_mode>` Artifact를 다운로드합니다.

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

### [2026-11-30] GitHub Actions Android APK 워크플로 추가, 빌드 스크립트 보강 및 ARM64 Linux 로컬 Release APK 빌드 완료
- **기준 커밋**: `2220a90` 이후 (이번 커밋으로 `main` 반영)
- **버전 현황**: `v0.5.4` 유지 (버전 변경 없음 — Android `versionName=0.5.4`, `versionCode=5004`, `third_party/rhwp` `v0.9.0` `c9095c5f`)
- **작업 환경**: Debian 13 (trixie) `aarch64` Linux (Android 16 AVF VM, 8코어, RAM 5.6 GB) / Antigravity
  - 네이티브 ARM64: Node `v24.22.3`, `pnpm@10.33.0`, Rust `1.93.1` (`aarch64-linux-android` + `clippy`), Temurin JDK `17.0.21.1`
  - `qemu-user-static` + Debian `amd64` 런타임(`libc6:amd64`, `libstdc++6:amd64`, `zlib1g:amd64`, `libtinfo6:amd64`)으로 Google 공식 Android SDK 36 · Build-Tools `36.0.0` · NDK `27.2.12479018` 실행
- **완료된 작업**:
  1. `.github/workflows/android-apk.yml` (**HOP Android APK**) 신규 추가: `ubuntu-24.04`에서 `workflow_dispatch`로 Release/Debug APK 빌드, 선행 테스트(`run_checks`), GitHub Secrets 서명 또는 임시 키 서명(`sign_release_with_temp_key`), `apksigner verify` 검증, `SHA256SUMS.txt` 생성, Artifact 업로드 및 선택적 Draft Release 첨부 지원
  2. `scripts/build-android-apk.mjs` 새 클론·Linux CI 호환 보강:
     - `cargo build` 전 `WRY_ANDROID_KOTLIN_FILES_OUT_DIR`(`generated/`) 자동 생성(새 클론에서 `tauri` `build.rs`의 `canonicalize` 패닉 수정)
     - 비-Windows 환경에서 `gradlew` 실행 권한(`0755`) 자동 부여
     - `app/tauri.properties` 미존재 시에만 `package.json` 버전 기준 자동 생성(기존 작업 PC 파일 무변경)
     - 키스토어 미배치 시 미서명 Release APK(`app-arm64-release-unsigned.apk`) 안전 수집
  3. ARM64 Linux 로컬 빌드 환경 구축 및 네이티브 ext4(`/home/droid/hop-build`)에서 서명된 Release APK 생성 후 `dist-apk/HOP-0.5.4-android-arm64-release.apk` 복사 완료(로컬 서명 키는 `/home/droid/.hop-signing/`에 `chmod 600` 보관, Git 미추적)
  4. `docs/HANDOFF.md` 3.5·3.6장 및 6장 인수인계 기록 최신화
- **검증 및 APK 상태**:
  - `test:studio`: 26개 파일, 190개 테스트 통과 / `build:studio`: 통과 (`2.00s`)
  - `.github/workflows/android-apk.yml`: YAML 파싱 검증 통과 / `third_party/rhwp`: 무변경 확인
  - `dist-apk/HOP-0.5.4-android-arm64-release.apk` (`52.26 MB`, SHA-256 `e8fc6a9ec456463c7f77b3d40fd04e5d9ed6df7e6e45b7a90bf6998a2982cb1d`, `apksigner verify` v2 서명 검증 통과)
  - `test:desktop` / `clippy:desktop`: 이 ARM64 VM에 데스크톱 GTK/WebKitGTK 개발 라이브러리가 없어 미실행 (작업 PC 또는 GitHub Actions `run_checks: true`에서 검증)
- **남은 이슈**:
  - 이번 로컬 Release APK는 이 기기에서 새로 생성한 로컬 키로 서명되었으므로, 이전 Windows PC 키스토어로 설치된 HOP 앱이 있다면 기기에서 기존 앱 삭제 후 설치 필요(서명 통일을 원하면 기존 Windows `hop-release.keystore`를 이 기기 또는 GitHub Secrets `ANDROID_KEYSTORE_*`로 전달 필요)
  - 이 ARM64 Linux 기기에는 GitHub Push 인증(PAT 또는 SSH 키)이 미설정 상태여서, 인증 설정 전에는 원격 `origin/main` Push가 차단됨
- **다음 할 일**:
  1. `origin/main`에 누적 커밋 Push 후 GitHub Actions **HOP Android APK** 워크플로(`run_checks: true`) 동작 검증
  2. 생성된 `HOP-0.5.4-android-arm64-release.apk`를 갤럭시 S25/S26 울트라 및 갤럭시 탭 S11 실기기에 설치해 IME 커서 가시성, 120Hz 드래그 선택, 분할 화면 전환 실사용 점검
  3. (선택) 기존 Windows PC의 `hop-release.keystore`를 GitHub Secrets(`ANDROID_KEYSTORE_*`)에 등록해 PC·CI 빌드 간 서명 키 통일 및 GitHub Releases 배포 자동화 검토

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
  - 필요 시 GitHub Releases에 서명된 Release APK 업로드 또는 CI 자동 빌드 워크플로 연동 검토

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
