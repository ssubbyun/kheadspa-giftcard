# K-HeadSpa Mobile POS (Capacitor 8 + Stripe Terminal Tap to Pay)

iPhone(`iOS 16+`) 및 NFC 탑재 Android 기기를 **카드 단말기 없는 Tap to Pay POS 단말기**로 전환하는 Capacitor 8 네이티브 래퍼 프로젝트입니다.
웹 `/admin` 콘솔(`https://kheadspa-giftcard-staging.web.app/admin` 또는 `https://gift.kheadspawellness.com/admin`)을 보안 HTTPS WebView로 띄우고, 결제 순간에만 기기 내장 NFC 리더(`@capacitor-community/stripe-terminal`)를 호출합니다.

---

## 1. 사전 요구사항

### 공통 & Stripe 대시보드 설정
1. 지점별 Stripe Terminal Location(`tml_...`) 생성 후 서버 환경변수 등록:
   - `STRIPE_TERMINAL_LOCATION_MANHATTAN=tml_...`
   - `STRIPE_TERMINAL_LOCATION_FORT_LEE=tml_...`
   - `STRIPE_TERMINAL_LOCATION_NORWOOD=tml_...`
2. 의존성 설치 (`PITFALL-013` 워크스페이스 격리):
   ```bash
   pnpm --dir mobile-pos install --ignore-workspace --allow-build=esbuild
   ```

### iOS (macOS + Xcode 필요)
- iPhone XS 이상 (`iOS 16.4+`), 유효 Apple Developer Program 유료 계정
- Apple Developer 포털에서 **Tap to Pay on iPhone Entitlement** 신청·승인:
  - Entitlement Key: `com.apple.developer.proximity-reader.payment.acceptance` (`true`)
- *참고: Windows PC에서는 Xcode를 실행할 수 없으므로, iOS 네이티브 빌드(`cap:add:ios`)는 macOS 또는 CI(Codemagic / GitHub Actions macos-runner)에서 수행하세요.*

### Android (Windows/macOS Android Studio + JDK 17+ 필요)
- Android `minSdkVersion 26+`, NFC 탑재 실기기, 최신 Google Play Services & 보안 패치(Stripe Attestation 통과 기기)

---

## 2. 네이티브 프로젝트 생성 및 동기화 명령어

```bash
# 1) TypeScript 검증 및 브릿지 번들 생성 + 자동화 테스트
pnpm build:mobile
pnpm test:mobile

# 2) 네이티브 플랫폼 추가 (최초 1회 — 권한/Entitlement 자동 패치 포함)
pnpm --dir mobile-pos run cap:add:ios      # macOS 전용
pnpm --dir mobile-pos run cap:add:android  # Android Studio + JDK 환경

# 3) 스테이징 또는 운영 URL로 Capacitor 동기화
pnpm --dir mobile-pos run cap:sync:staging
pnpm --dir mobile-pos run cap:sync:prod
```

---

## 3. 4단계 테스트 & 검증 가이드

1. **Level 1 — 자동화 단위·통합 검증 (즉시 실행 가능)**
   - `pnpm test:mobile` 및 루트 `pnpm qa` (`QA-77`, `QA-78`) 실행
   - 검증 내용: Stripe Terminal SDK 라이프사이클(`initialize` → `RequestedConnectionToken` → `discoverReaders(TapToPay)` → `connectReader` → `collectPaymentMethod` → `confirmPaymentIntent`), 리더 재사용, 운영(`production`) 시뮬레이터 차단, iOS `App.entitlements` & Android `AndroidManifest.xml` 멱등 패치
2. **Level 2 — 브라우저 Mock Bridge E2E 검증 (Windows/macOS 가능)**
   - Playwright 또는 브라우저 DevTools 콘솔에서 `window.KHeadSpaNativeTerminal` 객체를 주입하고 스테이징 `/admin` POS 화면에서 `[data-testid="pos-native-bridge-badge"]` 전환 및 Tap to Pay 청구·취소 버튼 흐름 검증
3. **Level 3 — 실기기 + Stripe Test Mode 시뮬레이터 검증 (iPhone / Android 실기기 USB 연결)**
   - **주의**: Stripe Terminal Tap to Pay는 Android 에뮬레이터/iOS 시뮬레이터에서 동작하지 않습니다(실기기 NFC 하드웨어 필수).
   - `sk_test_...` + 스테이징 `tml_...` 연결 후 실기기 앱에서 POS 금액 청구 시 iOS/Android 네이티브 Tap to Pay 시트 표시 및 테스트 카드 승인 검증
4. **Level 4 — 실결제 운영 오픈 전 검증 (`sk_live_`)**
   - Apple `com.apple.developer.proximity-reader.payment.acceptance` Publishing Entitlement 승인, 지점별 실운영 `tml_...` Location ID 적용, 실제 비접촉 카드/Apple Pay `$1.00` 소액 결제 및 기프트카드 분할결제 1건 최종 확인
