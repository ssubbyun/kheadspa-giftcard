# K-HeadSpa 통합 매장·경영 관리 플랫폼(/admin) 단계별 구현 계획

- **작성일**: 2026-11-29
- **대상 저장소**: `c:\project\HeadSpa` (`ssubbyun/kheadspa-giftcard`, 브랜치 `feat/voice-bridge-gemini-live` @ `2fd7df8`)
- **비교 기준 저장소**: `ssubbyun/project-t` (`main` @ `d2cd907`, K-HeadSpa MVP)

---

## 1. 문서 개요 및 비교 기준

본 문서는 `ssubbyun/project-t`의 백오피스·경영 관리 기능을 현재 `HeadSpa` 프로젝트에 안전하게 통합하기 위한 아키텍처 기준과 단계별(Phase 1~4) 구현 로드맵을 정의한다.

### 1.1 `project-t` 대비 현재 `HeadSpa`의 누락 기능 요약

| # | 누락 영역 | `project-t` 기준 핵심 기능 | 현재 `HeadSpa` 상태 |
| --- | --- | --- | --- |
| **1** | **멀티-테넌트 RBAC & 고객 PII 마스킹** | 4단계 역할(`HQ_ADMIN`, `FRANCHISE_OWNER`, `BRANCH_MANAGER`/`FRONT_DESK`, `TECHNICIAN`), 법인/지점 격리, `clients`와 `privatePii/contact` 분리, 공용 POS 빠른 직원 PIN 전환(`/api/app/pin/verify`) | [StaffTerminal.tsx](file:///c:/project/HeadSpa/src/components/StaffTerminal.tsx)에 단일 관리자 이메일(`kheadspawellness@gmail.com`) + 공용 Staff PIN 1개만 존재 |
| **2** | **현장 통합 POS & 분할결제** | 예약 연동 주문(`/api/app/pos/orders`), 카드+현금+기프트카드 복합 분할결제, 리테일 상품(`retailProducts`) 판매, 주(NY/NJ)별 서비스/리테일 세금 분리, 직원별 최대 할인 한도(`maxDiscountPct`) 및 팁 배분 | 기프트카드 잔액 차감(Redeem) 및 판매 내역([GiftCardSalesHistory.tsx](file:///c:/project/HeadSpa/src/components/GiftCardSalesHistory.tsx)) 조회만 존재 |
| **3** | **고객 CRM & 두피 SOAP 차트** | 고객 마스터 등록·검색, 지점별 방문 이력, 알레르기(`allergies`), 노쇼 누적(`noShowCount`) 및 온라인 예약 차단(`onlineBookingBlocked`), 패키지 크레딧, 시술자별 두피 SOAP 차트(`scalpCharts`) | [AdminRoomCalendar.tsx](file:///c:/project/HeadSpa/src/components/booking/AdminRoomCalendar.tsx)에서 예약 단건 Intake Form/전자서명 열람만 가능 |
| **4** | **테크니션 캘린더 & 이중 슬롯 잠금** | Room ↔ Staff 뷰 전환, `slotLocks` 기반 Room+Staff 이중 원자적 잠금, 시술 후 정리 버퍼(`cleanUpTimeMinutes`), 현장 상태 세분화(`checked_in` → `in_service` → `completed`/`no_show`/`cancelled`), 고객 셀프 일정 변경(`Reschedule`) | Room 기준 캘린더만 존재. 테크니션 배정, 정리 버퍼 분리, `checked_in`/`in_service`, 셀프 일정 변경 없음 |
| **5** | **가맹점주(Franchise) 대시보드 & 로컬 가격** | 법인/지점 통합 KPI(매출·로열티·예상 정산 순액), 본사 `Unlocked` 시술에 한한 로컬 가격/활성화 오버라이드(`Locked` 시술 수정 시 `403`), 지점 범위 정산 원장 조회 | 미구현 |
| **6** | **본사(HQ) 콘솔 & 동적 마스터 CMS** | 직영 vs 가맹 법인 롤업, 마스터 서비스 CRUD + `isLockedByCorp`(Lock/Unlock), 지점(`locations`) 동적 CRUD, 직원(`staffMemberships`) 동적 CRUD 및 개별 POS PIN 발급 | 지점(3곳)·룸·서비스·가격이 [booking-catalog.ts](file:///c:/project/HeadSpa/src/lib/booking-catalog.ts)에 하드코딩됨 |
| **7** | **크로스-지점 정산 원장 & Stripe Connect** | 타 지점·가맹 발행 기프트카드/패키지 사용 시 `interLocationLedger` 자동 기록 및 월말 정산(`OPEN` → `SETTLED`), 가맹점별 `stripeAccountId` 및 플랫폼 수수료(`applicationFeeCents`) 분리 정산 | 단일 Stripe 계정 구조만 사용 |

### 1.2 유지·계승해야 할 현재 `HeadSpa` 핵심 강점
- **공식 마케팅 사이트 & SEO**: [main-site/](file:///c:/project/HeadSpa/main-site) (EN/KO 다국어, 지점별 서브페이지, `robots.txt`, `sitemap.xml`)
- **기프트카드 온라인 스토어 & 바우처**: [GiftCardForm.tsx](file:///c:/project/HeadSpa/src/components/GiftCardForm.tsx), [GiftCardVoucher.tsx](file:///c:/project/HeadSpa/src/components/GiftCardVoucher.tsx), [GiftCardSalesHistory.tsx](file:///c:/project/HeadSpa/src/components/GiftCardSalesHistory.tsx) (프로모션 할인, 바코드/QR, 이메일·SMS 발송 및 재발송)
- **지점별 예외 스케줄 & 룸 차단**: [AdminRoomCalendar.tsx](file:///c:/project/HeadSpa/src/components/booking/AdminRoomCalendar.tsx), [src/app/api/bookings/schedule/route.ts](file:///c:/project/HeadSpa/src/app/api/bookings/schedule/route.ts) (주간 영업시간, 특정일 휴무/단축, 룸 차단)
- **고객 Intake Form + 전자서명** 및 **24/7 Gemini Live AI 전화 예약 브릿지** ([voice-bridge/](file:///c:/project/HeadSpa/voice-bridge))

---

## 2. 아키텍처 결정: 통합 백엔드 + 별도 `/admin` UI 모듈

### 2.1 하이브리드 구조 채택 이유
1. **데이터·백엔드 통합**: 온라인 예약(`/book`), 기프트카드(`/`), 현장 POS, 고객 CRM, 룸/테크니션 스케줄이 단일 Firestore 원장과 Cloud Functions API를 공유해 이중 동기화 및 데이터 불일치를 방지한다.
2. **프론트엔드 UI 모듈 분리(`/admin`)**: 고객용 `/` 및 `/book` 번들에서 무거운 관리자 UI·로직을 분리하여 성능·SEO·보안 경계를 유지하고, 기존 고객 흐름의 회귀 위험을 차단한다. 향후 독립 서브도메인(`admin.kheadspawellness.com`) 분리가 필요해질 때도 `src/app/admin/` + `src/components/admin/` 경계를 그대로 이관할 수 있다.

### 2.2 목표 디렉터리 및 모듈 배치

```text
c:\project\HeadSpa\
├── main-site/                    # [무변경] 공식 마케팅 홈페이지
├── voice-bridge/                 # [무변경] Gemini Live AI 전화 브릿지
│
├── src/
│   ├── app/
│   │   ├── page.tsx              # [유지] 고객용 기프트카드 (Staff 탭은 /admin 진입 링크로 단순화)
│   │   ├── book/page.tsx         # [유지] 고객용 온라인 예약
│   │   ├── admin/                # [신설] 관리자 전용 별도 UI 라우트 모듈
│   │   │   ├── layout.tsx        #   사이드바, RBAC 인증 가드, 빠른 PIN 전환 헤더
│   │   │   └── page.tsx          #   역할별 워크스페이스 (Calendar&POS, GiftCard, Clients, Franchise, HQ)
│   │   └── api/
│   │       ├── bookings/         # [유지/확장] 테크니션 슬롯 잠금·상태 전이·Reschedule
│   │       ├── gift-cards/       # [유지] 기프트카드 발급/조회/차감/재발송/판매내역
│   │       └── admin/            # [신설] bootstrap, pin/verify, clients/**, pos/**, franchises/**, hq/**
│   │
│   ├── components/
│   │   ├── admin/                # [신설] 도메인별 관리자 패널
│   │   │   ├── AdminShell.tsx
│   │   │   ├── CalendarPosPanel.tsx
│   │   │   ├── ClientsChartPanel.tsx
│   │   │   ├── FranchisePanel.tsx
│   │   │   └── HqConsolePanel.tsx
│   │   └── (기존 StaffTerminal.tsx · GiftCardSalesHistory.tsx · AdminRoomCalendar.tsx 연계/흡수)
│   │
│   └── lib/
│       ├── rbac.ts               # [신설] Bearer 토큰/권한 검증, 지점·가맹 격리, PIN 검증
│       ├── crm-handlers.ts       # [신설] 고객 마스터, privatePii 분리, 두피 SOAP 차트
│       ├── pos-handlers.ts       # [신설] 주문, 분할결제, 리테일, 주별 세금, 할인/팁, GC 연동
│       └── hq-handlers.ts        # [신설] 본사/가맹 롤업, 동적 카탈로그/매장/직원 CRUD, 정산 원장
│
├── functions/src/index.ts        # [확장] /api/admin/** 라우트를 단일 Cloud Function(api)에 동기화
├── firestore.rules               # [확장] 역할·소유자·PII 분리 규칙 (firestore-rules-author 위임 필수)
└── firestore.indexes.json        # [확장] 신규 컬렉션 복합 인덱스 정의
```

### 2.3 필수 준수 시스템 불변 조건 (`.agents/memory/`)
[system-invariants.json](file:///c:/project/HeadSpa/.agents/memory/system-invariants.json) 및 [known-pitfalls.md](file:///c:/project/HeadSpa/.agents/memory/known-pitfalls.md)에 따라 아래 규칙을 모든 단계에서 강제한다.
- **듀얼 백엔드 동기화**: 모든 신규 API는 Next.js `src/app/api/**`와 Firebase `functions/src/index.ts`에 동일 계약으로 반영한다.
- **보안 및 캐시 헤더**: 인증/PIN 비교에 `timingSafeEqual`을 사용하고, 모든 동적 API 응답에 `Cache-Control: no-store`를 설정한다.
- **Next.js 16 프리렌더링 가드**: [next.config.mjs](file:///c:/project/HeadSpa/next.config.mjs)의 `cacheComponents: true` 환경에서 `/admin` 레이아웃·페이지는 빌드 타임에 `new Date()`, `window.location`, `searchParams`를 직접 읽지 않도록 클라이언트 훅/Effect/외부 스토어 패턴을 유지한다.
- **Firestore 보안 규칙 위임**: `firestore.rules` 생성·수정은 반드시 `firestore-rules-author` 서브에이전트에 위임한다.
- **스테이징/프로덕션 환경 격리**: `TEST-`/`KSPA-` 카드 프리픽스, Stripe 테스트/라이브 키, 스테이징 전용 시드(`/api/staging/*` 등)가 프로덕션에서 활성화되지 않도록 차단한다.

---

## 3. 데이터 모델 & 권한(RBAC) 설계

### 3.1 컬렉션 구조 (기존 유지 + 신규 확장)
- **기존 유지 컬렉션**: `bookings`, `giftCards`, `roomBlocks`, `scheduleConfig` (기존 문서 구조 하위 호환 유지)
- **신규 추가 컬렉션**:
  - 조직/매장/자원: `organizations`, `franchiseGroups`, `locations`, `locations/{locationId}/rooms`, `staffMemberships`
  - 카탈로그/가격: `services`, `addOns`, `retailProducts`, `locationServiceOverrides`
  - 고객/차트: `clients` (비식별 요약·알레르기·노쇼·크레딧) + `clients/{clientId}/privatePii/contact` + `clients/{clientId}/scalpCharts`
  - 예약 잠금/주문/결제/정산: `slotLocks`, `orders`, `payments`, `interLocationLedger`

### 3.2 4단계 역할 권한 매트릭스

| 역할 (`globalRole` / `locationRole`) | 접근 가능 탭 | 데이터 범위 | 고객 PII 열람 |
| --- | --- | --- | --- |
| `HQ_ADMIN` | HQ Console, Franchise, Calendar & POS, Clients, Gift Card | 전 법인·전 지점 | 마스킹 (감사 정책 준수) |
| `FRANCHISE_OWNER` | Franchise, Calendar & POS, Clients, Gift Card | 소유 `ownedFranchiseIds` 지점만 | **열람 가능** (소유 지점 방문 고객) |
| `STAFF` / `BRANCH_MANAGER` · `FRONT_DESK` | Calendar & POS, Clients, Gift Card | 배정 `assignedLocationId` 지점만 | **열람 가능** (`canReadClientPii`) |
| `STAFF` / `TECHNICIAN` | Clients & Charts, 본인 예약 확인 | 본인 배정 예약·지점 고객 요약만 | **마스킹** (`maskedLabel`만 표시) |

---

## 4. 단계별 구현 로드맵 (Phase 1 ~ Phase 4)

### Phase 1: 기반 구축 — `/admin` 셸, RBAC/직원 PIN, 기존 관리 기능 이관
- **목표**: 고객용 `/` 페이지와 관리자 UI를 분리하고, 단일 관리자 로그인에서 다중 역할·지점 격리 기반의 `/admin` 셸로 전환한다.
- **주요 작업**:
  1. `src/lib/rbac.ts` 구현: Firebase ID Token 검증, `staffMemberships` 기반 역할·지점·가맹 컨텍스트 하이드레이션, 공용 POS 빠른 직원 PIN 전환(`timingSafeEqual`/해시 검증) 및 작업자(`actedByStaff`) 기록.
  2. API 신설: `GET /api/admin/bootstrap`, `POST /api/admin/pin/verify` (Next Route + `functions/src/index.ts` 동시 등록, `no-store` 헤더).
  3. `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/components/admin/AdminShell.tsx` 신설: 역할별 사이드바 탭 노출 및 권한 가드 적용.
  4. 기존 [StaffTerminal.tsx](file:///c:/project/HeadSpa/src/components/StaffTerminal.tsx), [GiftCardSalesHistory.tsx](file:///c:/project/HeadSpa/src/components/GiftCardSalesHistory.tsx), [AdminRoomCalendar.tsx](file:///c:/project/HeadSpa/src/components/booking/AdminRoomCalendar.tsx)를 `/admin` 내부 탭으로 배치하고, [src/app/page.tsx](file:///c:/project/HeadSpa/src/app/page.tsx)의 기존 Staff 진입점은 `/admin` 이동 링크/안내로 단순화(하위 호환 유지).
  5. `firestore.rules`에 `staffMemberships` 기본 거부 + 역할 기반 규칙 추가 (`firestore-rules-author` 위임).
- **완료 기준(DoD)**:
  - 비인증 사용자 `/admin` 접근 차단, 역할별 허용 탭 외 API 호출 시 `403` 반환.
  - 기존 기프트카드 POS(조회/차감/재발송/판매내역) 및 룸 캘린더/예외 스케줄 기능이 `/admin`에서 동일하게 동작.
  - QA 시나리오: RBAC 권한 경계 테스트, PIN 전환 검증, `/admin` 프리렌더링 빌드 통과.

### Phase 2: 매장 현장 운영 — 고객 CRM & 두피 SOAP 차트 + 통합 POS
- **목표**: 현장에서 고객 이력·차트 기록부터 예약/리테일 복합 결제까지 완결할 수 있는 매장 운영 시스템을 구축한다.
- **주요 작업**:
  1. **고객 CRM & 두피 SOAP 차트** (`src/lib/crm-handlers.ts`, `ClientsChartPanel.tsx`):
     - API: `GET/POST /api/admin/clients`, `GET /api/admin/clients/:id`, `POST /api/admin/clients/:id/charts`.
     - `clients` 요약 문서와 `privatePii/contact` 서브컬렉션 분리 저장 및 `TECHNICIAN`/`HQ_ADMIN` 마스킹 적용.
     - 알레르기, 초기 두피 요약, 노쇼 카운트/온라인 예약 차단 토글, 패키지 잔여 크레딧, 시술자별 두피 SOAP 차트 누적 저장 및 기존 예약 Intake Form 조회 연계.
  2. **현장 통합 POS & 분할결제** (`src/lib/pos-handlers.ts`, `CalendarPosPanel.tsx`):
     - API: `POST /api/admin/pos/orders`, `POST /api/admin/pos/orders/:id/checkout`.
     - 예약 기반 주문 자동 생성 + 리테일 상품(`retailProducts`) 추가.
     - 분할결제(Split Tender): 카드(Stripe/현장 단말) + 현금 + 기프트카드 동시 처리(기존 기프트카드 `redeem` 원장과 트랜잭션 연동).
     - 주(NY/NJ)별 서비스 세율(`taxRateServiceBps`) 및 리테일 세율(`taxRateRetailBps`) 자동 분리 계산, 직원별 할인 한도(`maxDiscountPct`) 검증, 팁 입력 및 시술자 배분.
- **완료 기준(DoD)**:
  - `TECHNICIAN` 계정 조회 시 고객 실명·전화·이메일 미노출(마스킹) 확인.
  - 예약 1건 + 리테일 상품 1건에 대해 할인·주별 세금·팁 계산 후 `카드 + 현금 + 기프트카드` 분할결제 완료 및 기프트카드 잔액 원자적 차감 확인.
  - QA 시나리오: PII 마스킹 경계, 할인 한도 초과 `403`, 분할결제 합계 불일치 차단, 소수점 미만(sub-cent) 정밀도 검증.

### Phase 3: 테크니션 스케줄링 고도화 & 예약 워크플로우 확장
- **목표**: 룸 단위 캘린더를 테크니션 배정·정리 버퍼·현장 상태 전이까지 포함하는 완전한 스케줄 엔진으로 확장한다.
- **주요 작업**:
  1. **이중 자원 슬롯 잠금(`slotLocks`)**: [booking-engine.ts](file:///c:/project/HeadSpa/src/lib/booking-engine.ts)를 확장해 Room뿐 아니라 `TECHNICIAN`의 중복 예약을 Firestore 트랜잭션으로 동시 차단(기존 `roomBlocks`·영업시간 예외 스케줄 로직과 결합).
  2. **시술 후 정리 버퍼(`cleanUpTimeMinutes`)**: 고객 가용 슬롯 계산 및 점유 캘린더에 시술 시간과 정리 시간을 구분 표시.
  3. **Room ↔ Staff 캘린더 뷰 전환**: `CalendarPosPanel.tsx`에서 지점별 Room 컬럼 뷰와 Staff(테크니션) 컬럼 뷰 전환 지원.
  4. **현장 상태 세분화 & 셀프 일정 변경**:
     - 상태 전이 확장: `CONFIRMED` → `CHECKED_IN` → `IN_SERVICE` → `COMPLETED` / `NO_SHOW` / `CANCELED` (`NO_SHOW`/`CANCELED` 시 `slotLocks` 즉시 해제 및 `noShowCount` 반영).
     - 고객 셀프 일정 변경 API(`POST /api/bookings/reschedule` 및 `functions/src/index.ts` 미러) 추가 및 `/book` 조회 화면 연결.
- **완료 기준(DoD)**:
  - 동일 테크니션 또는 동일 룸에 대한 동시 예약 요청 경합 시 1건만 성공하고 나머지는 `409` 충돌 차단.
  - 노쇼·취소 처리 시 해당 슬롯이 즉시 가용 슬롯으로 복귀.
  - QA 시나리오: 동시성 슬롯 잠금 경합, 정리 버퍼 겹침 차단, 셀프 Reschedule 후 구 슬롯 해제 확인.

### Phase 4: 다지점·프랜차이즈 경영 — 동적 CMS, 가맹/본사 콘솔, 크로스-지점 정산
- **목표**: 코드 하드코딩 카탈로그를 동적 DB CMS로 전환하고, 다지점·가맹 확장 및 지점 간 정산 체계를 완성한다.
- **주요 작업**:
  1. **동적 마스터 카탈로그 & 매장/직원 CMS** (`src/lib/hq-handlers.ts`, `HqConsolePanel.tsx`):
     - API: `GET /api/admin/hq/overview`, `POST /api/admin/hq/locations`, `POST /api/admin/hq/services`, `PATCH /api/admin/hq/catalog/:id`, `POST /api/admin/hq/staff`.
     - [booking-catalog.ts](file:///c:/project/HeadSpa/src/lib/booking-catalog.ts)의 정적 데이터를 초기 시드이자 Firestore 장애 시 읽기 전용 Fallback으로 전환하고, 마스터 서비스(`isLockedByCorp` Lock/Unlock), 지점, 직원(시프트·가능 시술·PIN)을 UI에서 동적 관리.
  2. **가맹점주 대시보드 & 로컬 가격 오버라이드** (`FranchisePanel.tsx`):
     - API: `GET /api/admin/franchises/:id/overview`, `PUT /api/admin/locations/:id/services/:svcId`.
     - 소속 지점 매출·예약·로열티·예상 순정산 KPI 조회 및 본사 `Unlocked` 시술에 한한 로컬 가격/활성화 설정(`Locked` 시술 변경 시 `403`).
  3. **크로스-지점 정산 원장 & Stripe Connect 라우팅**:
     - API: `POST /api/admin/hq/clearing/:id/settle`.
     - A지점(또는 직영/가맹) 발행 기프트카드·패키지를 B지점 POS에서 사용 시 `interLocationLedger`에 `OPEN` 정산 항목 자동 생성, 본사에서 월말 `SETTLED` 확정 처리.
     - 지점별 `stripeAccountId` 및 본사 `applicationFeeCents` 정산 메타데이터 연동.
- **완료 기준(DoD)**:
  - 본사 `Locked` 서비스 가격을 가맹점주 계정으로 오버라이드 시도 시 `403` 차단, `Unlocked` 서비스는 즉시 `/book` 및 POS 가격에 반영.
  - 타 지점 발행 기프트카드 사용 시 `interLocationLedger` 자동 기록 및 본사 정산 확정(`SETTLED`) 동작.
  - QA 시나리오: 법인/가맹 간 데이터 격리(타 가맹 ID 조회 `403`), 카탈로그 Lock/Unlock 권한 테스트, 크로스-지점 정산 원장 정합성 테스트.

---

## 5. 마이그레이션·리스크 관리 및 검증 게이트

### 5.1 무중단 전환 전략
- **기존 공용 Staff PIN 호환**: Phase 1 초기에는 기존 환경변수 기반 Staff PIN(`STAFF_PIN`)을 `HQ_ADMIN`/`FRONT_DESK` 비상 Fallback으로 유지하고, 모든 직원의 `staffMemberships` 등록 완료 후 단계적으로 폐기한다.
- **기존 예약·기프트카드 문서 호환**: 기존 `bookings` 및 `giftCards` 문서에 `franchiseId`, `locationId`, `issuedLocationId` 필드가 없는 레거시 레코드는 지점 ID 매핑(`manhattan`/`norwood`/`fort-lee`) 및 기본 법인(`kheadspa-corp`)으로 안전하게 정규화한다.
- **Hosting/Rewrite 점검**: [firebase.json](file:///c:/project/HeadSpa/firebase.json)의 `/api/**` rewrite가 신규 `/api/admin/**` 요청을 모두 `api` Cloud Function으로 라우팅하며, 정적 export 산출물(`.firebase-public`)에 `/admin` 페이지가 정상 생성되는지 확인한다.

### 5.2 매 Phase 필수 통과 게이트
각 Phase 구현 완료 후 다음 3개 게이트를 모두 통과해야 완료로 판정한다(먼저 스테이징 배포 검증 후 프로덕션 반영).
1. `pnpm qa` — 기존 E2E/보안/불변조건 테스트 + 해당 Phase 신규 회귀 시나리오(Happy-path, Boundary, RBAC/Security) 전체 통과
2. `pnpm qa:verify-fix --allowed <수정파일목록>` — 허용 파일 범위 및 듀얼 백엔드·불변조건 검증 통과
3. `pnpm build:firebase` — Next.js 정적 빌드(`.firebase-public`) 및 `functions` TypeScript 빌드(`functions/lib/index.js`) 오류 없이 통과

---

## 6. 향후 선택 확장 Backlog (Phase 5 후보)

본 계획(`project-t` 기반 4단계 통합)의 핵심 범위에는 포함하지 않되, 추후 매장 요청 시 `Head-SPA-DAY-Program`의 검증된 운영 기능을 `/admin` 하위 탭으로 추가 확장할 수 있다.
- **근태 & 급여 정산**: 실시간 출퇴근 타임펀치(`Time Punch`), 타임카드 수정(`Timecard Mgt`), 시급 + 팁(현금/카드 10% 수수료 공제/Venmo) 합산 급여 원장(`Payroll`)
- **상담 & AI 기록 보조**: 두피/피부/바디 유형별 전문 상담 가이드(`Counseling`), 매장 제품 처방 계획(`Product Plan`), AI 종이 시술기록지 OCR 자동 바인딩
