# K-HeadSpa Phase 2A CRM·두피 SOAP 차트 & 통합 POS·듀얼모드 Stripe Terminal 테스트 가이드

- **작성일**: 2026-11-29
- **대상 단계**: [admin-platform-integration-plan.md](file:///c:/project/HeadSpa/docs/admin-platform-integration-plan.md) Phase 2A (`feat/admin-platform-phase2`, 커밋 `fb64abb`)
- **스테이징 테스트 URL**: `https://kheadspa-giftcard-staging.web.app/admin`
- **운영 격리 상태**: `https://gift.kheadspawellness.com/admin` 및 `/api/admin/**`는 `HTTP 404` 유지 (운영 미배포)

---

## 1. Phase 2A 구현 범위 및 아키텍처 요약

Phase 2A는 `/admin` 콘솔 내부에 **고객 CRM·두피 SOAP 차트 모듈**과 **예약 연동 통합 POS(NY/NJ 분리 과세·할인 한도·3중 분할결제)·듀얼모드 Stripe Terminal(Wi-Fi 단말기 + 스마트폰 Tap to Pay + 저장 카드)** 백엔드/프론트엔드를 구축하고 **Firebase Staging 전용**으로 배포한 단계입니다.

### 주요 구현 파일
- **고객 CRM & 두피 SOAP 차트**:
  - 핸들러: [src/lib/crm-handlers.ts](file:///c:/project/HeadSpa/src/lib/crm-handlers.ts) (`clients`, `client_private_pii`, `scalp_charts`)
  - UI 패널: [src/components/admin/ClientsChartPanel.tsx](file:///c:/project/HeadSpa/src/components/admin/ClientsChartPanel.tsx) (`[data-testid="admin-clients-panel"]`)
  - Next.js API Routes:
    - [src/app/api/admin/clients/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/clients/route.ts) (`GET`, `POST`)
    - [src/app/api/admin/clients/[id]/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/clients/%5Bid%5D/route.ts) (`GET`, `PATCH`)
    - [src/app/api/admin/clients/[id]/charts/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/clients/%5Bid%5D/charts/route.ts) (`POST`)
- **통합 POS · NY/NJ 분리 과세 · 분할결제**:
  - 클라이언트 안전 카탈로그/세율 정책: [src/lib/pos-catalog.ts](file:///c:/project/HeadSpa/src/lib/pos-catalog.ts)
    - Manhattan (NY): 시술 `4.50%` (`450 bps`), 리테일 `8.88%` (`888 bps`)
    - Fort Lee / Norwood (NJ): 시술 `0%` (`0 bps`), 리테일 `6.63%` (`663 bps`)
  - POS 비즈니스 엔진: [src/lib/pos-handlers.ts](file:///c:/project/HeadSpa/src/lib/pos-handlers.ts) (`pos_orders`, `pos_payments`, `maxDiscountPct`, `cash`/`giftcard`/`card_terminal`/`card_tap_to_pay`/`card_on_file` 3중 분할결제 및 기프트카드 원자적 차감)
  - UI 통합: [src/components/admin/CalendarPosPanel.tsx](file:///c:/project/HeadSpa/src/components/admin/CalendarPosPanel.tsx), [src/components/booking/AdminRoomCalendar.tsx](file:///c:/project/HeadSpa/src/components/booking/AdminRoomCalendar.tsx) (`"POS 체크아웃 →"` 연동), [src/components/admin/AdminShell.tsx](file:///c:/project/HeadSpa/src/components/admin/AdminShell.tsx)
- **듀얼모드 Stripe Terminal & Cloud Functions 미러**:
  - Stripe 헬퍼: [src/lib/stripe.ts](file:///c:/project/HeadSpa/src/lib/stripe.ts) (`createStripeTerminalConnectionToken`, `listStripeTerminalReaders`, `createPosCardPaymentIntent`, `verifySucceededPosCardPaymentIntent`, 운영 `production` 환경 데모/시뮬레이션 결제 하드 차단)
  - Next.js POS API Routes:
    - [src/app/api/admin/pos/orders/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pos/orders/route.ts) (`GET`, `POST`)
    - [src/app/api/admin/pos/orders/[id]/checkout/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pos/orders/%5Bid%5D/checkout/route.ts) (`POST`)
    - [src/app/api/admin/pos/terminal/connection-token/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pos/terminal/connection-token/route.ts) (`POST`)
    - [src/app/api/admin/pos/terminal/readers/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pos/terminal/readers/route.ts) (`GET`)
    - [src/app/api/admin/pos/terminal/payment-intent/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pos/terminal/payment-intent/route.ts) (`POST`)
  - Cloud Functions 미러: [functions/src/index.ts](file:///c:/project/HeadSpa/functions/src/index.ts) (8개 `/api/admin/**` 신규 라우트 100% 동기화)

---

## 2. 자체 점검(Self-Verification) 통과 결과

| 검증 게이트 | 실행 명령 | 결과 | 확인 내용 |
| --- | --- | --- | --- |
| **ESLint** | `pnpm lint` | **PASS (Exit 0)** | 경고/에러 0건 |
| **자동 QA 스위트** | `pnpm qa` | **PASS (77 / 77)** | 기존 `QA-01`~`QA-71` + Phase 2A `QA-72`~`QA-76` 전체 통과 |
| **수정 안전성 검증** | `pnpm qa:verify-fix` | **PASS (Exit 0)** | 듀얼 백엔드 동기화, `timingSafeEqual`, `no-store`, 허용 파일 범위 검증 통과 |
| **Firebase 빌드** | `pnpm build:firebase` | **PASS (Exit 0)** | `.firebase-public/admin.html` + `functions/lib/index.js` 정상 생성 |
| **스테이징/운영 스모크** | 라이브 HTTP 점검 | **PASS** | 스테이징 `/admin` `200`, 미인증 CRM/POS API `401`, 운영 `/admin`·`/api/admin/pos/orders` `404` |

---

## 3. 스테이징 테스트 계정 및 테스트 데이터

> **보안 안내**: 아래 계정은 **스테이징(`kheadspa-giftcard-staging`) 전용 QA 데이터**이며 운영 환경에는 반영되지 않습니다. 생성하는 테스트 고객명은 식별 및 정리를 위해 `[QA-2A]` 접두어를 사용해 주세요.

### 3.1 스테이징 역할별 테스트 PIN (`staff_memberships`)
| 표시 이름 | 스테이징 PIN | 역할 (`globalRole` / `locationRole`) | 배정 지점 | 할인 한도 (`maxDiscountPct`) | 고객 PII 권한 |
| :--- | :---: | :--- | :--- | :---: | :---: |
| `QA HQ Admin` | `1234` | `HQ_ADMIN` / `BRANCH_MANAGER` | 전 지점 | `100%` | 마스킹 (`false`) |
| `QA Franchise Owner` | `4004` | `FRANCHISE_OWNER` / `BRANCH_MANAGER` | 전 지점 | `50%` | 열람 허용 (`true`) |
| `Jina Desk (Manhattan)` | `2001` | `STAFF` / `FRONT_DESK` | `manhattan` | `15%` | 열람 허용 (`true`) |
| `Minji Desk (Fort Lee)` | `2002` | `STAFF` / `FRONT_DESK` | `fort-lee` | `15%` | 열람 허용 (`true`) |
| `Sora Tech (Manhattan)` | `3003` | `STAFF` / `TECHNICIAN` | `manhattan` | `0%` | 마스킹 (`false`) |

### 3.2 스테이징 `TEST-` 기프트카드 & 상품 ID
- 기프트카드(소액 `$1.00`~`$5.00` 차감 권장): `TEST-2XCN-KBKX-GR6G`, `TEST-3AEE-2QCR-EAK5`
- 테스트용 시술 ID: `service-stillness-ritual` (Manhattan `$180.00` / Fort Lee `$130.00`)
- 테스트용 리테일 상품 ID: `retail-botanical-scalp-shampoo` (`$48.00` = `4800` cents)

---

## 4. Phase 2A 주요 `data-testid` 셀렉터 및 API 목록

### 주요 `data-testid`
- **로그인 & 공통 셸**: `admin-pin-input`, `admin-login-btn`, `admin-workspace`, `admin-role-badge`, `admin-pii-badge`, `admin-operator-badge`, `admin-open-pin-switcher`, `admin-logout-btn`, `admin-nav-calendar`, `admin-nav-clients`, `admin-nav-gift-cards`, `admin-nav-sales`
- **CRM & 두피 차트**: `admin-clients-panel`, `clients-pii-policy-badge`, `clients-new-btn`, `clients-create-form`, `client-card-<id>`, `clients-soap-form`
- **캘린더 & 통합 POS**: `calendar-subtab-btn`, `pos-subtab-btn`, `pos-terminal-capability-badge`, `admin-unified-pos-panel`, `pos-create-order-btn`, `pos-complete-checkout-btn`, `booking-open-pos-btn`, `toggle-schedule-drawer`, `weekly-room-tab-<roomId>`

### Phase 2A 엔드포인트 (`https://kheadspa-giftcard-staging.web.app`)
1. `GET /api/admin/clients?locationId=...&search=...` / `POST /api/admin/clients`
2. `GET /api/admin/clients/:id` / `PATCH /api/admin/clients/:id`
3. `POST /api/admin/clients/:id/charts`
4. `GET /api/admin/pos/orders?locationId=...&status=...` / `POST /api/admin/pos/orders`
5. `POST /api/admin/pos/orders/:id/checkout`
6. `GET /api/admin/pos/terminal/readers?locationId=...`
7. `POST /api/admin/pos/terminal/connection-token`
8. `POST /api/admin/pos/terminal/payment-intent`

---

## 5. E2E 및 API 테스트 시나리오 (`TC-201` ~ `TC-210`)

> **실행 순서 주의**: 동일 IP에서 PIN 5회 연속 오답 시 5분간 `429` 잠금이 발생하므로, 테스트 중 유효 PIN(`1234`, `2001`, `2002`, `3003`)만 정확히 사용하고 `429` 잠금 테스트는 불필요하게 반복하지 마세요.

| ID | 시나리오명 | 테스트 절차 / 입력 | 기대 결과 (Pass 기준) |
| :--- | :--- | :--- | :--- |
| **`TC-201`** | Phase 2A API 미인증 차단 & `no-store` | `x-staff-pin` 헤더 없이 `GET /api/admin/clients`, `GET /api/admin/pos/orders`, `GET /api/admin/pos/terminal/readers`, `POST /api/admin/pos/terminal/connection-token` 호출 | 전 엔드포인트 `HTTP 401` 반환 + 응답 헤더 `Cache-Control`에 `no-store` 포함 |
| **`TC-202`** | `FRONT_DESK` 고객 CRM 생성·PII 열람·노쇼 차단 갱신 | Manhattan `FRONT_DESK`(`2001`)로 로그인 → `[data-testid="admin-nav-clients"]` → `[data-testid="clients-new-btn"]` → `[QA-2A]` 고객명/실이메일/전화번호/알레르기(`Rosemary`)/두피요약/패키지크레딧 등록 → 상세 화면에서 `noShowCount: 2`, `onlineBookingBlocked: true` 수정 | `POST /api/admin/clients` `201`, `[data-testid="clients-pii-policy-badge"]`에 열람 허용 표시, `contact` 실이메일·전화번호 원문 노출, `PATCH /api/admin/clients/:id` `200` 반영 |
| **`TC-203`** | PII 마스킹 & `TECHNICIAN` 권한 격리 | `TECHNICIAN`(`3003`) 및 `HQ_ADMIN`(`1234`)으로 `TC-202` 고객 조회 및 원문 이메일로 검색(`?search=<email>`) + `TECHNICIAN`으로 고객 생성(`POST /api/admin/clients`) 및 POS 접근(`GET /api/admin/pos/orders`) 시도 | • `3003`·`1234` 모두 UI 배지 `PII Masked / PII 마스킹`, API JSON에 `contact` 미포함(이메일/전화 마스킹), 원문 이메일 검색 시 `0건` 반환<br>• `TECHNICIAN`(`3003`): UI에서 `[data-testid="pos-subtab-btn"]`·`[data-testid="clients-new-btn"]` 미노출, `POST /api/admin/clients` `403 FORBIDDEN_ROLE`, `GET /api/admin/pos/orders` `403 FORBIDDEN_TAB` |
| **`TC-204`** | `TECHNICIAN` 두피 SOAP 차트 기록 | `TECHNICIAN`(`3003`)으로 `TC-202` 고객 카드(`[data-testid="client-card-<id>"]`) 클릭 → `[data-testid="clients-soap-form"]`에서 `scalpType: sensitive`, `rednessScore: 2`, S/O/A/P 및 사용 제품 입력 후 저장 | `POST /api/admin/clients/:id/charts` `201`, 차트 타임라인 즉시 렌더링 및 고객 `totalVisits` +1 증가 |
| **`TC-205`** | 크로스 지점(`manhattan` ↔ `fort-lee`) 격리 | Fort Lee `FRONT_DESK`(`2002`) 세션으로 Manhattan 소속 `TC-202` 고객 상세(`GET /api/admin/clients/:id`) 및 Manhattan POS 주문 조회/생성(`locationId=manhattan`) 시도 | 모두 `HTTP 403` 및 `code: "FORBIDDEN_LOCATION"` 반환 |
| **`TC-206`** | 예약 캘린더 → 통합 POS 핸드오프 | `FRONT_DESK`(`2001`) 또는 `HQ_ADMIN`(`1234`)으로 `[data-testid="admin-nav-calendar"]` 진입 → 예약 선택(없으면 Walk-In 생성) → `[data-testid="booking-open-pos-btn"]` (`"POS 체크아웃 →"`) 클릭 | 자동으로 `[data-testid="admin-unified-pos-panel"]` 서브탭으로 전환되며 해당 예약 지점과 시술 항목이 주문 빌더에 프리필됨 |
| **`TC-207`** | NY vs NJ 분리 과세 & 팁 귀속 정밀 계산 | 동일 구성(`service-stillness-ritual` + `retail-botanical-scalp-shampoo` 1개 + 팁/수령인)으로 Manhattan(`2001`)과 Fort Lee(`2002`) 주문 생성 | • **Manhattan (NY)**: 시술 `$180.00` × `4.50%` = `serviceTaxCents: 810`, 리테일 `$48.00` × `8.88%` = `retailTaxCents: 426`, `taxCents: 1236`<br>• **Fort Lee (NJ)**: 시술 `$130.00` × `0%` = `serviceTaxCents: 0`, 리테일 `$48.00` × `6.63%` = `retailTaxCents: 318`, `taxCents: 318`<br>• 팁은 과세 대상에서 제외되며 `tipRecipientStaffId` 저장됨 |
| **`TC-208`** | 직원별 할인 한도(`maxDiscountPct`) 서버 강제 검증 | `maxDiscountPct: 15`인 `FRONT_DESK`(`2001`)로 `discountPct: 20` 주문 생성 요청 → 이어서 `discountPct: 10`으로 재요청 | `discountPct: 20` → `HTTP 403` (`code: "DISCOUNT_LIMIT_EXCEEDED"`), `discountPct: 10` → `HTTP 201` 정상 생성 |
| **`TC-209`** | 3중 분할결제(카드+현금+기프트카드) & 중복 결제 차단 | Manhattan `OPEN` 주문에 대해: ① 합계 불일치 `tenders` 전송 ② `/api/admin/pos/terminal/payment-intent`(`card_tap_to_pay` 또는 `card_terminal`, `demoMode: true`)로 `pi_demo_*` 발급 후 `[card + cash + giftcard(TEST-... $1.00)]` 합계 일치 체크아웃 실행 ③ 동일 주문으로 체크아웃 1회 재요청 | • ① 오합계: `400 TENDER_TOTAL_MISMATCH`<br>• ② 정상 분할결제: `200`, `order.status === "PAID"`, 기프트카드 잔액 정확히 `$1.00` 차감<br>• ③ 중복 결제: `409 ORDER_ALREADY_PAID` |
| **`TC-210`** | 듀얼모드 Stripe Terminal API · 반응형 · 운영 격리 | ① `GET /api/admin/pos/terminal/readers?locationId=manhattan` ② `POST /api/admin/pos/terminal/connection-token` ③ `POST /api/admin/pos/terminal/payment-intent` (`card_terminal` & `card_tap_to_pay`) 확인 ④ 390px 모바일 뷰포트 `/admin` CRM·POS 가로 넘침 점검 ⑤ `/`, `/?mode=staff`, `/book` 회귀 및 `https://gift.kheadspawellness.com/admin` 상태 확인 | • Readers: `tmr_sim_manhattan_s700`, `tmr_sim_manhattan_wisepos` (`demoMode: true`) 반환<br>• Connection Token: `pst_demo_*` 반환, 두 모드 모두 `pi_demo_*` 발급<br>• 390px 가로 넘침(`scrollWidth <= innerWidth`) 없음, 콘솔 에러 없음<br>• 고객 페이지 정상 동작 및 **운영 `/admin`은 `HTTP 404` 유지** |

---

## 6. 테스트 결과 회신 양식 (에이전트 보고용)

테스트 완료 후 아래 항목으로 결과를 회신해 주세요.
1. **환경**: 테스트 URL(`https://kheadspa-giftcard-staging.web.app`), 브라우저/뷰포트 정보, 운영 `/admin` `404` 확인 여부
2. **케이스별 판정**: `TC-201` ~ `TC-210` 각 `PASS` / `FAIL` (실패 시 재현 절차, HTTP 상태코드·응답 본문, 콘솔/네트워크 오류, 스크린샷 첨부)
3. **회귀 여부**: 기존 고객 페이지(`/`, `/?mode=staff`, `/book`) 및 Phase 1 기능(`/admin` 탭 전환·PIN 전환) 이상 유무
