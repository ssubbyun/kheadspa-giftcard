# K-HeadSpa Known Pitfalls & Anti-Repeat Ledger

이 문서는 본 프로젝트(`kheadspa-giftcard`)에서 과거에 실제로 발생했거나 검증 과정에서 발견된 기술적 함정과 해결 패턴을 영구 기록합니다.
**모든 디버깅 및 코드 수정 작업 전 반드시 이 문서를 먼저 확인하세요.**

---

## PITFALL-001: Next.js 16 `cacheComponents: true` 환경에서 클라이언트 컴포넌트 프리렌더 `new Date()` / `window` 오류
- **증상**: `next build` 중 `/` 정적 프리렌더링 단계에서 `Error: Route "/": Next.js encountered the unstable value new Date() in a Client Component.` 에러로 빌드 중단.
- **근본 원인**: `next.config.mjs`에 `cacheComponents: true`가 활성화되어 있어, `'use client'` 컴포넌트라도 렌더링 본문(또는 `useMemo` 초기 실행)에서 `new Date()`나 `window`를 동기적으로 읽으면 프리렌더가 실패함.
- **절대 금지**: 클라이언트 컴포넌트 렌더 본문 또는 `useMemo` 내부에서 `new Date()`, `Date.now()`, `window.*` 직접 호출 금지.
- **올바른 패턴**: 초기 상태를 빈 문자열/고정값으로 두고 `useEffect(() => { ... }, [])` 또는 이벤트 핸들러 내부에서만 날짜/브라우저 API 읽기 (`GiftCardHero.tsx`, `GiftCardForm.tsx`, `PromotionBanner.tsx`, `page.tsx` 참조).
- **회귀 테스트 ID**: `QA-18`

---

## PITFALL-002: 이중 백엔드 불일치 (`src/app/api/**` ↔ `functions/src/index.ts`)
- **증상**: 로컬 `pnpm dev`에서는 정상 동작하지만 Firebase 배포 서버(`kheadspa-giftcard.web.app/api/*`)에서는 구버전 로직이나 404/오류가 발생.
- **근본 원인**: Firebase Hosting은 `.firebase-public`의 정적 파일과 `functions/src/index.ts` Cloud Functions v2(`api`)로 `/api/**` 요청을 처리하는 반면, 로컬 `pnpm dev`는 `src/app/api/**/route.ts`를 사용함.
- **절대 금지**: `src/app/api/**`만 수정하고 `functions/src/index.ts`를 업데이트하지 않는 편측 수정 금지 (또는 그 반대).
- **올바른 패턴**: API 엔드포인트 추가/수정 시 반드시 `src/app/api/**`와 `functions/src/index.ts` 양쪽의 요청 파싱, 검증, 마스킹, 응답 스펙, `Cache-Control` 헤더를 100% 동일하게 동기화.
- **회귀 테스트 ID**: `QA-17`, `verify-fix-safety.mjs`

---

## PITFALL-003: 이중 스토리지 격리 원칙 위반 및 Firestore 복합 인덱스 의존
- **증상**: Firestore 장애 시 로컬 JSON으로 조용히 넘어가 데이터 정합성이 깨지거나, Cloud Functions 런타임에서 `FAILED_PRECONDITION: The query requires an index` 에러 발생.
- **근본 원인**: `storage.ts`의 로컬 파일 저장소와 `firebase.ts`의 Firestore 저장소가 혼용되거나, `.where().orderBy()` 조합 쿼리에 복합 인덱스가 누락됨.
- **절대 금지**:
  - Firebase 설정 환경에서 로컬 JSON 파일(`data/gift_cards_store.json`)로 하이브리드 Fallback 금지.
  - 사전 배포되지 않은 Firestore 복합 인덱스(`.where(...) + .orderBy(...)` 또는 다중 `.where(...)`) 추가 금지.
- **올바른 패턴**: `isFirebaseConfigured()`가 `true`이면 오직 Firestore만 사용하고 실패 시 즉시 예외 반환. 조회 시 단일 필드 `.where()` 쿼리 후 메모리 정렬(`src/lib/firebase.ts`의 `getTransactionsFromFirebase`, `getPendingScheduledCardsFromFirebase` 참조).
- **회귀 테스트 ID**: `QA-06` ~ `QA-12`, `QA-15`

---

## PITFALL-004: Google Frontend CDN에 의한 동적 API 응답 캐싱
- **증상**: 기프트 카드 잔액을 차감하거나 발급한 직후 조회 API(`/api/gift-cards/check`)를 호출해도 CDN이 이전 응답을 최대 600초간 캐싱하여 옛 잔액이 반환됨.
- **근본 원인**: Firebase Hosting 뒤의 Google Frontend가 `Cache-Control` 헤더가 없거나 허용된 응답을 캐싱할 수 있음.
- **절대 금지**: 동적 API 응답을 기본 헤더 상태로 반환 금지.
- **올바른 패턴**: Next.js Route Handlers와 `functions/src/index.ts` 모든 API 응답에 `Cache-Control: no-store, no-cache, must-revalidate` 헤더 명시.
- **회귀 테스트 ID**: `QA-17`

---

## PITFALL-005: `functions/.env` 내 예약 접두어 포함으로 인한 Firebase Functions 배포 거부
- **증상**: `firebase deploy --only functions` 실행 시 환경 변수 접두어 검증 오류로 업로드/배포 실패.
- **근본 원인**: Firebase Cloud Functions 런타임은 `FIREBASE_`, `GCLOUD_`, `K_`, `PORT` 등 예약 접두어가 `.env`에 들어가는 것을 금지함.
- **절대 금지**: `functions/.env` 또는 `scripts/prepare-firebase-deploy.mjs`의 동기화 목록에 `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` 등 `FIREBASE_*` 키 추가 금지.
- **올바른 패턴**: Cloud Functions 런타임에서는 `src/lib/firebase.ts`가 `FUNCTION_TARGET || K_SERVICE || FIREBASE_CONFIG`를 감지해 Application Default Credentials(`initializeApp()`)로 자동 초기화.
- **회귀 테스트 ID**: `verify-fix-safety.mjs`

---

## PITFALL-006: `firebase-admin` v14의 `initializeFirestore` 타입 충돌 (`TS2353`)
- **증상**: `initializeFirestore(app, { ignoreUndefinedProperties: true })` 작성 시 TypeScript 컴파일 에러 `Object literal may only specify known properties, and 'ignoreUndefinedProperties' does not exist in type 'FirestoreSettings'`.
- **근본 원인**: `firebase-admin/firestore` v14의 `FirestoreSettings`는 `preferRest`만 선언하고 있으며, `ignoreUndefinedProperties`는 `Firestore` 인스턴스의 `.settings()` 메서드에 존재함.
- **절대 금지**: `initializeFirestore` 두 번째 인자에 `ignoreUndefinedProperties` 전달 금지.
- **올바른 패턴**: 앱 최초 초기화 시 `const firestore = getFirestore(app); firestore.settings({ ignoreUndefinedProperties: true });` 호출 (`src/lib/firebase.ts` 참조).

---

## PITFALL-007: Stripe 공개키(`pk_live_`) 차단 및 클라이언트 결제 금액 신뢰 위험
- **증상**: 실운영 Stripe 키(`pk_live_...`) 입력 시 결제창이 열리지 않거나, 클라이언트 변조로 $1 결제 후 $500 카드 발급 시도 가능성.
- **근본 원인**: 과거 `pk_test_` 접두어만 허용하던 하드코딩 및 서버 측 금액 재계산/중복 검증 누락 시 보안 취약.
- **절대 금지**: `pk_live_` 차단, 클라이언트 `paidAmount` 그대로 신뢰, `verifySucceededPaymentIntent` 또는 `processedPaymentIntents` 중복 락 우회 금지.
- **올바른 패턴**: `GiftCardForm.tsx`는 `pk_test_`와 `pk_live_` 모두 허용(`sample`/`placeholder`만 차단). 서버는 `calculatePromotionDiscount` 재계산 + Stripe API 직접 조회 + `processedPaymentIntents` 트랜잭션 락 강제.
- **회귀 테스트 ID**: `QA-01`, `QA-07`, `QA-18`, `verify-fix-safety.mjs`

---

## PITFALL-008: 공개 조회 API에서 개인정보(PII) 노출
- **증상**: `/api/gift-cards/check?code=...` 응답에 구매자/수신자 이메일, 전화번호, 실명 전체, 메시지, Stripe PaymentIntent ID가 그대로 포함됨.
- **근본 원인**: DB에서 읽은 `GiftCard` 객체를 필터링 없이 그대로 `JSON` 반환함.
- **절대 금지**: 공개 조회 엔드포인트에서 `buyerEmail`, `recipientEmail`, `buyerPhone`, `recipientPhone`, `stripePaymentIntentId`, `message`, `buyerName`, `recipientName` 반환 금지.
- **올바른 패턴**: `maskName()`을 적용한 `recipientMaskedName`, `senderMaskedName` 및 바우처 렌더링에 필요한 비민감 필드(`code`, `currentBalance`, `barcodeDataUrl`, `qrCodeDataUrl` 등)만 화이트리스트 매핑하여 반환.
- **회귀 테스트 ID**: `QA-16`

---

## PITFALL-009: 센트 미만 소수점(`0.004`) 차감 및 비유한수 입력 방어 누락
- **증상**: POS 차감 API 또는 `redeemGiftCardAsync`에 `0.004`를 전달하면 `amount > 0` 조건만 통과한 뒤 센트 반올림(`Math.round((200 - 0.004) * 100) / 100`)으로 잔액이 변하지 않으면서 `$0.00` 유령 차감 성공 트랜잭션이 기록됨.
- **근본 원인**: `amount > 0`만 검사하고 `Number.isFinite` 및 센트 정밀도(소수점 둘째 자리, 최소 `$0.01`) 검증을 하지 않음.
- **절대 금지**: 금액 검증에 `amount > 0` 단순 부등호만 사용 금지.
- **올바른 패턴**: `src/lib/barcode.ts`의 `isValidDollarCents(amount, min, max)`를 사용하여 `redeemGiftCardAsync`, `redeemInFirebase`, `/api/create-payment-intent`, `/api/gift-cards/issue`, `/api/gift-cards/redeem` 및 `functions/src/index.ts` 양쪽 모두 동일 검증 적용.
- **회귀 테스트 ID**: `QA-19`, `QA-22`

---

## PITFALL-010: 프로모션 종료 시 프론트엔드 할인율 하드코딩으로 인한 결제 금액 불일치
- **증상**: `src/app/page.tsx`에 `const discountRate = 20`이 하드코딩되어 있어 11월 30일 프로모션 만료 후에도 화면에는 `$160` 할인가가 표시되지만 서버는 정가 `$200`으로 PaymentIntent를 생성함.
- **근본 원인**: UI가 서버의 `/api/promotions` 활성 여부를 조회하지 않고 정적 상수로 할인 UI와 예상 결제액을 계산함.
- **절대 금지**: 프론트엔드에서 프로모션 할인율을 고정 상수로만 유지하거나 `intentData.chargeAmount`를 무시 금지.
- **올바른 패턴**: `page.tsx`가 마운트 시 `/api/promotions`를 조회해 `isPromoActive`와 `discountRate`를 동기화하고, `GiftCardHero.tsx`/`GiftCardForm.tsx`는 `discountRate > 0`일 때만 할인 배지/행을 표시하며 Stripe 확인 버튼은 `intentData.chargeAmount`를 사용.
- **회귀 테스트 ID**: `QA-20`

---

## PITFALL-011: React 19 `react-hooks/set-state-in-effect`와 Next.js 16 프리렌더 동시 충족 패턴
- **증상**: Next.js 16 프리렌더 오류(`PITFALL-001`)를 피하기 위해 `useEffect(() => { setState(...) }, [])`를 사용하면 React 19 ESLint 규칙 `react-hooks/set-state-in-effect` 에러가 발생함.
- **근본 원인**: `useEffect` 본문 안에서 동기적으로 `setState`를 호출하면 불필요한 연쇄 렌더링이 유발됨.
- **절대 금지**: `useEffect` 본문에서 동기 `setState(...)` 직접 호출 금지.
- **올바른 패턴**: 브라우저 전용 값(`new Date()`, `window.location.search`)은 `useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot)`로 파생하고, 네트워크 요청(`fetch`) 결과는 비동기 `.then()` 콜백 안에서만 상태 반영 (`page.tsx`, `GiftCardHero.tsx`, `GiftCardForm.tsx` 참조).
- **회귀 테스트 ID**: `QA-18`, `QA-23`

---

## PITFALL-012: 무제한 유효기간(`expiresAt: null`) 카드에 `new Date(card.expiresAt)` 호출 금지
- **증상**: 기프트 카드 유효기간이 무제한(`expiresAt: null`)인 상태에서 이메일/UI 포맷터가 `new Date(card.expiresAt)`를 호출하면 `1970년 1월 1일`로 표시되거나, 백엔드 만료 체크(`now > new Date(null)`)가 모든 카드를 즉시 만료(`EXPIRED`) 상태로 오판함.
- **근본 원인**: JavaScript에서 `new Date(null)`은 `1970-01-01T00:00:00.000Z`로 평가되며, 현재 시각은 항상 1970년보다 이후이므로 비교식이 `true`가 됨.
- **절대 금지**: `storage.ts`, `firebase.ts`, `notifications.ts`, API 라우트 및 UI 컴포넌트에서 `new Date(card.expiresAt)` 호출이나 `2년` 만료 계산 로직 추가 금지.
- **올바른 패턴**: 발급·조회·차감·이메일·UI 전 계층에서 `expiresAt: null`로 통일하고 `"No Expiration"` / `"무제한 (만료 없음)"` 정적 문구를 표시하며, 레거시 `EXPIRED` 카드 중 잔액이 남아 있으면 조회/차감 시 자동으로 `ACTIVE`로 복구 (`QA-06`, `QA-12`, `QA-25`).
- **회귀 테스트 ID**: `QA-06`, `QA-12`, `QA-25`

---

## PITFALL-013: 루트 프로젝트 내 분리된 하위 프로젝트(`main-site/`)의 `tsconfig.json` 및 ESLint 격리 누락
- **증상**: 분리 구축된 하위 Next.js 프로젝트(`main-site/`) 자체 빌드는 성공하지만, 루트 `pnpm build:firebase` 또는 `pnpm lint` 실행 시 루트의 `tsconfig.json` / `eslint.config.mjs`가 `main-site/**/*.tsx`까지 검사하여 `@/*` 경로 alias 오류(`TS2307`)나 ESLint 경고가 발생하며 빌드가 실패함.
- **근본 원인**: 루트 `tsconfig.json`의 `"include": ["**/*.ts", "**/*.tsx", ...]`가 하위 디렉터리를 재귀적으로 포함하며, `"exclude"`에 `"functions"`만 제외되어 있음.
- **절대 금지**: 루트 워크스페이스 아래에 독립 `package.json`을 가진 하위 프로젝트를 생성할 때 루트 `tsconfig.json` `"exclude"`와 `eslint.config.mjs` `globalIgnores` 등록을 누락하거나 `pnpm install`을 `--ignore-workspace` 없이 실행 금지.
- **올바른 패턴**: 독립 하위 프로젝트 생성 시 `tsconfig.json` `"exclude"` 및 `eslint.config.mjs` `globalIgnores`에 해당 디렉터리를 추가하고, 의존성 설치는 `pnpm --dir <dir> install --ignore-workspace`로 격리.
- **회귀 테스트 ID**: `QA-23`, `pnpm build:firebase`

---

## PITFALL-014: 정적 복제 메인 사이트(`main-site/`)의 지점별 실제 메뉴 불일치, Sticky 투명 배경 겹침, 헤더 앵커 가림 및 분할 레이아웃 404 누락
- **증상**:
  1. 포트리(Fort Lee) 선택 시 실제 매장에 없는 `Wet Head Spa` 6개와 `Calm & Comfort Facial`이 `"Ask for price"`로 노출됨.
  2. `.cs-price-region-switcher`의 기본 배경이 투명(`background: 0 0`)이고 `data-stuck="true"` 토글이 없어 스크롤 시 아래 카드 텍스트와 겹침.
  3. `#services`·`#contact` 앵커 이동 시 고정 유틸리티 바 + 헤더 합산 높이(`130px+`)가 기본 `scroll-padding-top: 94px`보다 커서 섹션 제목을 가림.
  4. `(redirect)`와 `(site)` 이중 루트 레이아웃 구조 때문에 Next.js 정적 내보내기 `out/404.html`이 브랜드 404가 아닌 기본 흰색 화면으로 생성됨.
- **근본 원인**:
  - 원본 정적 추출 데이터에 지점 미운영/가격문의 더미가 포함되었고, 정적 CSS가 의존하는 `data-stuck`·동적 헤더 높이를 React 컴포넌트가 갱신하지 않았으며, 다중 루트 레이아웃에서는 루트 `not-found.tsx`가 동작하지 않음.
- **올바른 패턴**:
  - 지점 메뉴는 실제 운영·가격 확정 시술(`fort-lee` = 11개)만 유지하고, 2인 시술 시간은 90분 동시 시술과 GlossGenius 180분 표기 기준을 병기.
  - `.cs-price-region-switcher` 기본 배경은 불투명 `var(--md-sys-color-surface)`, 고정 시 `data-stuck="true"`로 글래스 표면 전환, `SiteHeader`가 `ResizeObserver`로 `--k-sys-layout-header-sticky-offset`을 갱신하며 앵커 `scroll-margin-top`을 확보.
  - 단일 루트 `src/app/layout.tsx` + `src/app/not-found.tsx`로 `out/404.html`을 브랜드 404 페이지로 내보내고, 모든 SNS(`Instagram`, `TikTok @kheadspawellness.ny`, `YouTube @kheadspawellness`)를 헤더·모바일 드로어·푸터·JSON-LD에 노출.
- **회귀 테스트 ID**: `QA-29`

---

## PITFALL-015: `ResizeObserver` 측정 높이를 관찰 대상의 CSS 크기 토큰으로 재귀 대입 금지 (무한 팽창 루프) & 홈/지점/기프트카드 메뉴 일치
- **증상**:
  1. `SiteHeader`가 `ResizeObserver`로 `.cs-utility-bar`의 외곽 높이(`min-height + 1px border`)를 측정해 `.cs-utility-bar-inner`의 `min-height: var(--k-sys-layout-utility-bar-height)`가 읽는 동일 CSS 변수에 되돌려 써서 바 높이가 초당 25px씩 무한 증가함.
  2. 홈페이지(`extracted-data.json`), 지점 서브페이지, 예약(GlossGenius), 기프트 카드(`page.tsx` / `GiftCardForm.tsx`) 간 시술 목록·명칭이 불일치함 (`Ask for price` 미운영 시술 및 `Scalp Detox Express` 등 목업 시술명).
- **근본 원인**: `ResizeObserver` 출력 변수와 피측정 요소 자신의 CSS 크기 입력 변수를 분리하지 않은 피드백 루프 및 데이터 정제 누락.
- **절대 금지**:
  - `ResizeObserver`로 측정한 요소 높이를 해당 요소(또는 직계 자식)의 `height` / `min-height` / `padding`이 참조하는 CSS 변수에 쓰기 금지.
  - 홈페이지·지점 페이지·기프트 카드 UI 간 존재하지 않는 시술명/더미 가격(`Ask for price`, `Scalp Detox Express`, `15-Step Waterfall Sanctuary`) 사용 금지.
- **올바른 패턴**:
  - 측정값은 오프셋 전용 별도 변수(`--k-measured-utility-height`, `--k-measured-chrome-offset`)에만 기록해 `top`·`scroll-padding-top`·`scroll-margin-top`에서만 소비하고, 유틸리티 바 자체 `min-height`는 정적 디자인 토큰(`--k-sys-layout-utility-bar-height`)만 유지.
  - 홈페이지·지점·GlossGenius 메뉴 수 일치 (`Manhattan 17`, `Norwood 16`, `Fort Lee 11`) 및 기프트 카드 시술명·프리셋도 실제 메뉴와 통일.
- **회귀 테스트 ID**: `QA-30`

---

## PITFALL-016: 스테이징 테스트(`pk_test_`/`sk_test_`) 환경의 데모 차단, 모바일 헤더 `shrink-0` 오버플로, POS 지점 화이트리스트 폴백
- **증상**:
  1. `Header.tsx` 양쪽 자식(`shrink-0`)에 `min-w-0`/`truncate`/브레이크포인트 숨김이 없어 `390~1024px`에서 가로 오버플로 발생.
  2. `isDemoCheckoutAllowed()`가 `sk_test_`/`pk_test_` 테스트 키까지 차단해 스테이징 데모 시뮬레이션이 비활성화됨.
  3. `/api/gift-cards/redeem`이 허용되지 않은 지점(`"Atlantis"`)을 400으로 거부하지 않고 `'Manhattan'`으로 조용히 폴백함.
- **올바른 패턴**:
  - 헤더 로고는 `min-w-0 flex-1` + `truncate`, 서브카피·보조 링크는 `xl:flex`, `<header>`에는 `overflow-x-clip` 적용.
  - 데모 체크아웃은 `production` 환경 또는 실결제 라이브 키(`sk_live_` / `pk_live_`)일 때만 차단하고, 스테이징 테스트 키(`sk_test_` / `pk_test_`) + `ALLOW_DEMO_CHECKOUT=true`에서는 Stripe 테스트·데모 양쪽 모두 허용.
  - 허용 지점(`Manhattan`, `Norwood`, `Fort Lee`) 외 값은 양쪽 백엔드(`src/app/api/**` & `functions/src/index.ts`)에서 400 거부하고 직원 PIN에는 IP별 실패 횟수 제한(429)을 적용.
- **회귀 테스트 ID**: `QA-31`, `QA-32`

---

## PITFALL-017: 커스텀 금액 상한 초과 시 히어로 프리뷰 잔존값, 거래 일시 로케일/요약 혼용 및 POS 차감 응답 마스킹 불일치
- **증상**:
  1. `GiftCardForm`에서 범위 밖 커스텀 금액(`2500`) 타이핑 시 `amount` 상태가 직전 유효 prefix(`250`)에 머물러 히어로 카드에 `$250.00`이 표시되는 반면 주문 요약에는 `$2,500.00`이 표시됨.
  2. `BalanceTracker`와 `GiftCardVoucher`가 `toLocaleString()`을 로케일 없이 호출하고 `'1 records'` 복수형 고정 문자열을 쓰며, `localizeTxSummary`가 `'매장 시술 차감'`을 영문 모드로 치환하지 못해 EN 화면에 한국어가 혼용됨.
  3. `/api/gift-cards/redeem` 응답이 `recipientMaskedName` 대신 원본 `recipientName`을 반환해 Staff POS 조회(`Q***r`)와 차감 후 표시가 불일치함.
- **절대 금지**:
  - 커스텀 금액이 허용 범위 밖일 때 이전 유효 부분값을 `amount`에 남기거나 UI에서 `toLocaleString()`을 로케일 인자 없이 호출 금지.
  - `/api/gift-cards/redeem`(`src/app/api/gift-cards/redeem/route.ts` & `functions/src/index.ts`)에서 원본 `recipientName` 직접 노출 금지.
- **올바른 패턴**:
  - 범위 밖 커스텀 금액 입력 시 즉시 `setAmount(0)` + 인라인 오류 안내 및 버튼 비활성화로 히어로/요약/버튼 일관성 유지.
  - `src/lib/barcode.ts`의 `localizeTxSummary`, `formatTxTimestamp(iso, lang)`, `formatRecordCount(count, lang)`, `maskName`으로 전 UI·API 표기 통일 및 이메일 전용 발송 안내 정합 유지.
- **회귀 테스트 ID**: `QA-33`

---

## PITFALL-018: 모바일(iOS Chrome) Google OAuth 리다이렉트 시 Step 1 초기화 및 팝업-폴백 페이지 오류
- **증상**: 모바일(iOS Chrome)에서 Step 3 Google 로그인 후 복귀 시 `1. Service` 맨 처음 화면으로 리셋되고, 2차 시도 시 `Can't open this page` 오류가 발생함.
- **근본 원인**:
  1. `signInWithRedirect` 호출 전 선택한 지점/시술/날짜/시간/step/입력값을 `sessionStorage`에 저장·복원하지 않아 리다이렉트 복귀 시 상태가 초기화됨.
  2. 모바일/iOS 브라우저에서도 `signInWithPopup`을 먼저 호출한 뒤 비동기 `catch`에서 `signInWithRedirect`를 호출하고 `auth.currentUser`를 재사용하지 않아 iOS WKWebView에서 사용자 제스처 상실 및 내비게이션 충돌이 발생함.
  3. `getRedirectResult`만 단독 호출하고 `onAuthStateChanged` 구독이 누락되어 리다이렉트 복귀 직후 로그인 상태가 즉시 반영되지 않는 경우가 있음.
- **절대 금지**:
  - 모바일/iOS 브라우저에서 `signInWithPopup` → 비동기 `signInWithRedirect` 폴백 패턴 사용 금지.
  - `signInWithRedirect` 호출 전 예약 상태 `sessionStorage` 저장 및 `auth.currentUser` 재사용 생략 금지.
- **올바른 패턴**:
  - `src/lib/firebase-client.ts`: `auth.currentUser` 우선 재사용, 모바일/iOS 브라우저는 즉시 `signInWithRedirect` 호출, `subscribeBookingAuthState(onAuthStateChanged)` 제공.
  - `src/components/booking/BookingClient.tsx`: 로그인 시작 직전 `sessionStorage`(`kheadspa_booking_redirect_state_v1`)에 예약 상태 저장 후 `getRedirectResult` 및 `onAuthStateChanged` 비동기 콜백에서 복원 (`PITFALL-011` 준수).
- **회귀 테스트 ID**: `QA-37`

---

## PITFALL-019: 모바일 숫자 키패드(`inputMode="numeric"`) 생년월일 입력란 슬래시(`/`) 자동 포맷 누락
- **증상**: Step 4 사전 설문 1번(`q1_dob`, *What’s your date of birth?*) 입력란이 `inputMode="numeric"`을 사용해 모바일에서 숫자 키패드(`/` 키 없음)를 띄우면서, `/` 자동 포맷 없이 원시 문자열만 저장하고 `isValidIntakeDateInput()`가 8자리 숫자(`05121992`)를 거부해 사용자가 생년월일을 입력할 수 없음.
- **근본 원인**: `IntakeFormStep.tsx`의 `q.type === 'date'` `<input>`이 `onChange={(e) => onChangeAnswer(q.id, e.target.value)}`로 원시 입력만 전달하고, `intake-schema.ts`에 자동 슬래시 포맷터 및 8자리 숫자/실제 달력 일수 검증이 없었음.
- **절대 금지**:
  - `inputMode="numeric"` 날짜 입력란에 자동 포맷터 없이 raw `e.target.value` 연결 금지.
  - 2자리/4자리 직후 trailing `/`를 무조건 붙여 Backspace 삭제를 막거나 `<input maxLength={10}>`을 설정해 `"05 / 12 / 1992"` 붙여넣기를 잘라내는 패턴 금지.
- **올바른 패턴**:
  - `src/lib/intake-schema.ts`: `formatIntakeDateInput()`으로 숫자만 입력 시 `MM/DD/YYYY` 자동 포맷(2/4자리에서 trailing `/` 미부여로 Backspace 자연 삭제, 데스크톱 `5/`·`05/3/` 및 ISO/공백 포함 붙여넣기 지원) 및 `isValidIntakeDateInput()`에서 `MM/DD/YYYY`·8자리 숫자·`YYYY-MM-DD`와 실제 윤년/월말 일수 검증.
  - `src/components/booking/IntakeFormStep.tsx`: `formatIntakeDateInput(e.target.value)` 적용 및 `autoComplete="bday"` 설정 (`maxLength={10}` 미사용).
- **회귀 테스트 ID**: `QA-38`, `QA-39`

---

## PITFALL-020: Twilio SMS 연동 시 Git 시크릿 노출 위험 및 A2P 10DLC 심사 중 응답 예외 방어 누락
- **증상**: Twilio 발신 정보(Account SID, Auth Token)가 Git 추적 파일에 노출되거나, A2P 10DLC 등록 진행 중(Started) 상태에서 통신사/API 거부(예: error 30034) 발생 시 기프트 카드 발급 또는 예약 확정 트랜잭션 전체가 롤백/중단됨.
- **근본 원인**: 시크릿을 `.env.example` 등 Git 추적 파일에 직접 작성하거나, SMS 발송 비동기 호출을 비차단(non-fatal) 격리하지 않고 상위 비즈니스 트랜잭션과 동기 결합함.
- **절대 금지**:
  - Git 추적 파일(`.env.example`, `.env.staging.example`, `AGENTS.md` 등)에 Twilio Auth Token 등 실 시크릿 기록 금지.
  - SMS 발송 결과를 결제/예약 성공의 필수 차단 조건으로 동기 결합 금지.
- **올바른 패턴**:
  - 시크릿은 비추적 `.env.staging`, `.env.production`에만 보관하고 `prepare-firebase-deploy.mjs`를 통해 `functions/.env`로 안전하게 주입 배포.
  - `sendTwilioSms` 및 `sendBookingConfirmationSms`는 `Promise.allSettled` 및 비차단 `try/catch`로 래핑하여 A2P 심사 중 오류나 통신사 장애 시에도 트랜잭션을 정상 완료하고 안전한 경고 로그를 남김.
  - 배포 범위 엄수: 스테이징은 Gift + Booking 모두 연동, 운영은 Gift에만 연동(운영 Booking은 GlossGenius 유지).
- **회귀 테스트 ID**: `QA-48`

---

## PITFALL-021: 예약 메일 발신자 환경변수 불일치(`EMAIL_FROM` vs `RESEND_FROM_EMAIL`) 및 스테이징 메일 일괄 차단
- **증상**:
  1. 운영에서 예약 확정 시 `sendBookingConfirmationEmail()`이 호출되었음에도 예약자에게 메일이 도착하지 않음.
  2. 스테이징에서 예약 확정/OTP 테스트 시 Resend 키가 설정되어 있어도 메일이 전혀 발송되지 않음.
- **근본 원인**:
  1. `.env.*`, `functions/.env`, `prepare-firebase-deploy.mjs`, `notifications.ts`는 모두 `EMAIL_FROM`을 사용하는데 `booking-engine.ts`만 `RESEND_FROM_EMAIL`을 읽어 미검증 기본값 `onboarding@resend.dev`로 폴백되었고, Resend 403 거부 응답을 `res.ok` 검사 없이 `.catch(() => {})`로 삼킴.
  2. `sendBookingConfirmationEmail()`과 `sendBookingEmailOtp()`가 `isTestEnvironment()`일 때 무조건 리턴하여 스테이징 메일 테스트를 차단함.
- **절대 금지**:
  - `onboarding@resend.dev` 폴백 또는 `EMAIL_FROM` 외의 다른 발신 환경변수 단독 참조 금지.
  - Resend `fetch` 응답에서 `!res.ok` 검사 및 오류 로깅 생략 금지.
- **올바른 패턴**:
  - `getBookingEmailFrom()`으로 `process.env.EMAIL_FROM` 우선 참조(기본값 `K-headspa & wellness <noreply@kheadspawellness.com>`).
  - 스테이징에서도 `[TEST] ` 접두어를 붙여 실제 Resend 메일 발송을 수행하되, 확정/취소/스테이징 OTP 메일 실패 시 비차단 로깅 + 상태 반환.
  - `handleCancelBookingCustomer()`에서 취소 SMS와 함께 `sendBookingCancellationEmail()` 병행 발송 및 `handleAdminBookings`에 `resend_confirmation_email` 지원.
- **회귀 테스트 ID**: `QA-50`, `QA-51`

---

## PITFALL-022: 예약 Step 2 날짜 전환 시 직전 날짜의 `sameDayBlocked`/`closedDay` 상태 잔존으로 인한 로딩 중 안내 깜빡임
- **증상**: `/book` Step 2에서 당일(`sameDayBlocked: true`)이 선택된 상태에서 다른 미래 날짜 칩을 클릭할 때, `/api/bookings/availability` 응답이 도착하기 전 찰나에 이전 날짜의 `"당일 예약은 전화 또는 문자로 문의해 주세요"` 안내 카드가 일시 노출되었다가 응답 후 정상 슬롯/안내로 전환됨.
- **근본 원인**: 날짜·시술·지점 전환 이벤트 핸들러에서 `setSlotsLoading(true)`만 설정하고 직전 날짜의 서버 응답 상태(`sameDayBlocked`, `closedDay`, `slots`)를 초기화하지 않았으며, 렌더 분기가 `slotsLoading`보다 `sameDayBlocked`/`closedDay`를 먼저 평가함.
- **절대 금지**:
  - 날짜/시술/지점 전환 시 이전 날짜의 `sameDayBlocked`/`closedDay`를 초기화하지 않거나 `availabilityDateKey` 및 `!slotsLoading` 가드 없이 서버 플래그를 직접 렌더 분기에 사용 금지.
  - 이미 선택된 날짜 칩(`dk === activeDate`) 클릭 시 `slotsLoading`만 `true`로 두고 `useEffect` 재실행 없이 로딩에 고착시키는 패턴 금지.
- **올바른 패턴**:
  - `BookingClient.tsx`에 `resetAvailabilityForReload()` 헬퍼(`setSlotsLoading(true)`, `setSameDayBlocked(false)`, `setClosedDay(false)`, `setSlots([])`, `setAvailabilityDateKey('')`)를 두고 모든 날짜·시술·지점 전환 핸들러에서 호출 (`PITFALL-011` 준수로 `useEffect` 내 동기 호출 금지).
  - 서버 응답 플래그는 `isAvailabilityForActiveDate = !slotsLoading && availabilityDateKey === activeDate`와 결합한 `effectiveSameDayBlocked` / `effectiveClosedDay`로만 평가하고, 동일 날짜 칩 클릭은 `if (isClosedChip || dk === activeDate) return;`으로 조기 반환.
- **회귀 테스트 ID**: `QA-61`

---

## PITFALL-023: SMS 본문 내 `*.web.app` 공용 호스팅 URL 포함으로 인한 미국 통신사 A2P 10DLC 차단 (`undelivered`)
- **증상**: Quo REST API(`POST /v1/messages`)는 `HTTP 202`로 정상 접수되지만 2~3초 후 `GET /v1/messages/{id}` 상태가 `undelivered`로 전환됨 (동일 발신·수신 번호에서 링크 없는 일반 문자는 `delivered` 성공).
- **근본 원인**: 스테이징 `NEXT_PUBLIC_APP_URL`(`https://kheadspa-giftcard-staging.web.app`)이 SMS 본문에 그대로 삽입되면서 미국 이동통신사 A2P 10DLC 스팸 필터(Error 30007)가 공용 호스팅 도메인(`*.web.app`, `*.firebaseapp.com`) 링크를 피싱 의심으로 자동 차단함.
- **절대 금지**: `*.web.app`, `*.firebaseapp.com`, `localhost` 등 공용/임시 호스팅 URL을 SMS 본문에 직접 삽입 금지.
- **올바른 패턴**: `src/lib/notifications.ts`의 `isCarrierSafeSmsUrl()`로 공식 브랜드 도메인(`https://gift.kheadspawellness.com`)일 때만 링크를 포함하고 공용 호스팅 URL은 이메일 확인 안내 문구로 자동 대체하며, `SMS_INCLUDE_LINKS=false` 긴급 차단 스위치를 병행 지원.
- **회귀 테스트 ID**: `QA-71`, `QA-72`

---

## PITFALL-024: `ExpressCheckoutElement`에 deprecated `wallets` 옵션 병기 시 `paymentMethods.link: 'never'` 런타임 증발
- **증상**: `ExpressCheckoutElement`에 `paymentMethods: { ..., link: 'never', paypal: 'never', klarna: 'never' }`를 명시했는데도 실제 결제창에 Stripe `Link` 버튼이 노출됨.
- **근본 원인**: `ExpressCheckoutElement` 옵션에 deprecated `wallets: { applePay: 'auto', googlePay: 'auto' }`를 함께 전달하면 `js.stripe.com/v3` 정규화 로직이 `paymentMethods` 객체 전체를 `wallets` 결과로 통째로 덮어써 `link: 'never'`·`paypal: 'never'`·`klarna: 'never'` 설정이 기본값 `'auto'`로 초기화됨.
- **절대 금지**: `ExpressCheckoutElement` 옵션에 `wallets` 키 추가 또는 `paymentMethods`와 병기 금지. 상단 Express Checkout과 하단 `PaymentElement`에 월렛을 중복 `'auto'`로 노출하거나 가용 수단 확인 없이 고정 제목 하드코딩 금지.
- **올바른 패턴**: `ExpressCheckoutElement`에는 `paymentMethods`만 단일 지정(`link: 'never'`, `paypal: 'never'`, `klarna: 'never'`)하고 `onReady({ availablePaymentMethods })`의 실제 노출 수단으로 동적 제목을 렌더링하며, 하단 `PaymentElement`는 `wallets: { applePay: 'never', googlePay: 'never', link: 'never' }`로 중복 월렛을 숨김.
- **회귀 테스트 ID**: `QA-75`

---

## 신규 버그 사후 기록 템플릿 (Postmortem Template)
새로운 버그를 해결할 때마다 아래 형식으로 이 파일에 추가하고 대응하는 회귀 테스트를 `run-qa-suite.mjs`에 등록하세요:

```markdown
## PITFALL-XXX: <짧은 제목>
- **증상**: <관측된 오류 또는 잘못된 동작>
- **근본 원인**: <정확한 코드/설정 원인>
- **절대 금지**: <다시는 하지 말아야 할 패턴>
- **올바른 패턴**: <검증된 해결 패턴>
- **회귀 테스트 ID**: <QA-XX>
```
