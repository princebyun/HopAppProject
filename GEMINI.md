# HOP Workspace Local Build Rules (Memory)

## Android APK 로컬 빌드 기본 정책 (리눅스 터미널 / ARM64 VM)

사용자가 로컬 Android APK 빌드를 요청하면, 별도 지시가 없는 한 항상 아래 절차(**Debug 생략 + 빌드 후 캐시 정리**)를 기본으로 따른다:

1. **Release APK만 빌드 (Debug 생략)**
   - 사용자가 명시적으로 Debug APK를 요청하지 않는 한 `pnpm run build:android:release`만 실행하고 Debug 빌드는 생략한다.
2. **네이티브 ext4 경로에서 초경량 sparse 구조로 빌드**
   - `/mnt/shared/projects/HopAppProject`는 Android 공유 스토리지(`virtiofs`) 제약(`Too many open files` 등)이 있으므로, 네이티브 ext4 경로(`/home/droid/hop-build`)에서 빌드한다.
   - `/home/droid/hop-build`가 없으면 `--depth 1`로 클론하되, `third_party/rhwp`는 전체 서브모듈(약 18GB) 대신 **partial clone + sparse-checkout**(`--depth 1 --filter=blob:none --no-checkout`)으로 현재 고정 태그/커밋의 빌드 필수 경로만 받는다(`mydocs`, `pdf`, `samples`, `tools/llm_verifier` 대용량 데이터 제외):
     - 필수 경로: `src assets vendor rhwp-studio rhwp-shared data saved crates packaging bindings ttfs/opensource tests/generated tools/diagnostics tools/fixture_generators tools/rhwp-subsecond tools/batch-convert tools/llm_verifier/verdict_protocol tools/llm_verifier/claim_bind tools/llm_verifier/criteria_decomp`
   - 이미 `/home/droid/hop-build`가 있으면 최신 변경 사항을 반영해 빌드한다.
   - Release 서명 키는 `/home/droid/.hop-signing/`의 `hop-release.keystore` 및 `keystore.properties`를 빌드 경로의 `apps/desktop/src-tauri/gen/android/`에 복사해 사용한다. (키스토어/비밀번호 내용은 절대 출력하거나 Git에 커밋하지 않는다.)
3. **검증 및 산출물 복사**
   - 빌드 완료 후 `apksigner verify`로 v2 서명을 검증하고, 최종 Release APK를 `/mnt/shared/projects/HopAppProject/dist-apk/`로 복사한다.
4. **빌드 완료 후 빌드 산출물·캐시·Gradle 데몬 즉시 정리**
   - APK 복사 및 서명 검증이 끝나면 디스크·메모리 절약을 위해 아래 정리를 즉시 수행한다:
     - `/home/droid/hop-build/apps/desktop/src-tauri/gen/android/gradlew --stop`으로 상주 중인 Gradle 데몬 종료 (RAM 약 `1.5~2 GB` 즉시 반환)
     - `/home/droid/hop-build` 내부의 아래 빌드 산출물 삭제:
       - `apps/desktop/src-tauri/target/`
       - `apps/desktop/src-tauri/gen/android/app/build/`
       - `apps/desktop/src-tauri/gen/android/app/src/main/jniLibs/`
       - `apps/studio-host/dist/`
       - `dist-apk/`
   - 초경량 `third_party/rhwp`와 `node_modules`는 유지(약 `570MB` 수준)해 다음 로컬 빌드 시 재다운로드·재설치를 줄인다.
   - 정리 후 확보된 용량, `/home/droid/hop-build` 최종 크기, 남은 디스크 용량(`df -h /home/droid`)을 함께 보고한다.
