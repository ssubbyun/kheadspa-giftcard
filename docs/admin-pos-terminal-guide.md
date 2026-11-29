# K-HeadSpa 신규 관리자(`/admin`) · 통합 POS · Stripe 단말기 연동 가이드

- **작성일**: 2026-11-29
- **운영 URL**: `https://gift.kheadspawellness.com/admin` (`main` 브랜치)
- **스테이징 URL**: `https://kheadspa-giftcard-staging.web.app/admin` (`staging` 브랜치 — 운영과 100% 동일 코드 동기화 완료)
- **AI 전화 브릿지**: `kheadspa-voice-bridge` (`00006-pc7`, `https://gift.kheadspawellness.com` 실시간 연동)

> 본 문서는 사용자(매장·운영진) 테스트 및 실사용 안내를 위해 새로 구축된 **관리자 콘솔(`/admin`)**, **통합 POS**, **외부 POS 병행 기록**, **Stripe Wi-Fi 단말기 셀프 등록 및 결제 연동 방법**을 정리한 가이드입니다.

---

## 1. 새로 개발된 관리자 콘솔 (`/admin`) 주요 기능

### ① 통합 RBAC 권한 관리 및 빠른 작업자 PIN 전환
- **역할별 접근 격리** (`src/lib/rbac.ts`, `src/components/admin/AdminShell.tsx`):
  - `HQ_ADMIN`, `FRANCHISE_OWNER`, `BRANCH_MANAGER`, `FRONT_DESK`, `TECHNICIAN` 역할에 따라 허용 탭·지점·고객 연락처(PII) 열람 권한을 분리 적용합니다.
  - 미런칭 가맹점/본사 탭(`franchise`, `hq`)은 `NEXT_PUBLIC_SHOW_FRANCHISE_TABS` 미설정 시 UI에서 기본 숨김 처리됩니다.
- **보안 및 빠른 PIN 전환**:
  - 직원 PIN은 `scrypt` 해시 + `crypto.timingSafeEqual`로 검증하며, IP당 5회 오입력 시 `429` 일시 잠금이 동작합니다.
  - 상단 **`작업자 PIN 전환`** 모달(`/api/admin/pin/verify`)로 같은 지점 직원 간 세션 전환이 가능합니다(타 지점 PIN 전환 차단).

### ② 예약 캘린더 · 룸별 동적 스케줄 관리 (`예약 캘린더` 탭)
- **일간 / 주간(월~일 7일) 뷰**: 지점별·룸별 예약/차단 현황, 일일 매출 요약(`dailySummaries`), **2인 시술(`for Two`) 2개 방 연동 취소/이동**, **고객 10문항 인테이크 문진 및 전자서명 모달 열람**을 지원합니다.
- **룸별 정규 영업시간 및 날짜별 예외 설정 (`admin-schedule-drawer`)**:
  - **맨해튼 플래그십**: `Room 1` 월–토 `10 AM–6 PM` · 일 `1 PM–7 PM` (매일 운영), `Room 2` & 2인 동시 시술 화·금·토 `10 AM–6 PM` 운영.
  - **당일 온라인 예약 정책**: 맨해튼은 당일 현재 시각(ET) 기준 **최소 3시간 이후** 시간대 온라인 예약 허용 (포트리·노우드는 당일 온라인 예약 차단 유지, 관리자 워크인 등록은 가능).
  - 공휴일 임시 휴무/특별 오픈 및 주간 운영시간 변경을 드로어에서 저장 시 온라인 `/book`과 즉시 연동됩니다.

### ③ 고객 CRM · 두피 SOAP 차트 (`고객·차트 CRM` 탭)
- 연락처 등 개인정보는 `client_private_pii` 컬렉션에 분리 저장됩니다(`src/lib/crm-handlers.ts`, `src/components/admin/ClientsChartPanel.tsx`).
- `FRONT_DESK` / `BRANCH_MANAGER` / `FRANCHISE_OWNER`만 연락처 원문 열람 및 검색이 가능하며, `TECHNICIAN` / `HQ_ADMIN`에게는 마스킹 처리됩니다.
- 테크니션 계정도 담당 고객의 **두피 SOAP 차트 기록**(`POST /api/admin/clients/:id/charts`)을 작성할 수 있습니다.

### ④ 기프트카드 POS · 판매 내역 · 환불 (`기프트카드 POS`, `판매 내역` 탭)
- 16자리 코드/바코드 스캔 조회·부분/전액 차감·재발송, 구매자/수신자 전화번호 숫자 검색, 사용액(`usedAmount`) 조회, 원자적 **기프트카드 환불**(`POST /api/gift-cards/refund`, RBAC `sales` 권한 적용)을 지원합니다.
- Stripe 웹훅 백업 발급(`/api/webhooks/stripe`), 순수 JS PNG 바코드 CID 이메일, Quo SMS 연동까지 반영되어 있습니다.

---

## 2. 통합 POS 기능 (`예약 캘린더` → `통합 POS` 서브탭)

### ① 예약 → POS 원클릭 체크아웃
- 예약 카드의 **`POS 체크아웃 →`** 버튼을 누르면 해당 예약의 시술 항목, 지점, 고객 정보가 통합 POS 주문 빌더로 자동 불러와집니다.

### ② NY / NJ 주별 분리 세율 및 역할별 할인 한도
- **세율 자동 계산** (`src/lib/pos-catalog.ts`):
  - **Manhattan (NY)**: 시술 `4.50%` / 리테일 상품 `8.88%`
  - **Fort Lee · Norwood (NJ)**: 시술 `0%` / 리테일 상품 `6.63%`
- **할인 한도 (`maxDiscountPct`)**: `FRONT_DESK` `15%`, `FRANCHISE_OWNER` `50%`, `HQ_ADMIN` `100%`까지 허용되며, 초과 시 `403 DISCOUNT_LIMIT_EXCEEDED`로 차단됩니다(`TECHNICIAN`은 POS 결제 차단).

### ③ 분할결제(Split Tender) & 기존 외부 POS 병행 운영
- 한 주문에서 아래 결제 수단을 금액별로 조합할 수 있습니다(`src/lib/pos-handlers.ts`):
  1. **`Wi-Fi 카드 단말기` (`card_terminal`)**: Stripe S700 / WisePOS E 실물 단말기 결제
  2. **`외부 POS 기록 (병행)` (`external_pos`)**: 기존 매장에서 사용 중인 별도 카드 단말기/POS로 결제한 금액을 Stripe 호출 없이 전표 기록(현금/기프트카드와 혼합 분할결제 가능)
  3. **`현금` (`cash`)**
  4. **`기프트카드` (`giftcard`)**: 결제 확정 시 기프트카드 잔액을 원자적으로 차감
  5. **`저장 카드` (`card_on_file`)**
- *(참고: 스마트폰 `모바일 Tap to Pay`는 현재 정책상 `ENABLE_TAP_TO_PAY=false`로 기본 비활성화되어 있습니다.)*

---

## 3. Stripe Wi-Fi 단말기(S700 / WisePOS E) 연동 및 셀프 등록 방법

### STEP 1. 사전 준비 (1회, Stripe 대시보드 & 환경변수)
1. **Stripe Dashboard → Terminal → Locations**에서 매장(Manhattan, Fort Lee, Norwood)별 Location을 생성하고 `tml_...` ID를 확인합니다.
2. 환경변수(`.env.production` / `.env.staging`)에 지점별 Location ID를 입력합니다(배포 스크립트가 `functions/.env`로 자동 동기화):
   - `STRIPE_TERMINAL_LOCATION_MANHATTAN=tml_...`
   - `STRIPE_TERMINAL_LOCATION_FORT_LEE=tml_...`
   - `STRIPE_TERMINAL_LOCATION_NORWOOD=tml_...`
3. S700 또는 WisePOS E 단말기 전원을 켜고 **매장 Wi-Fi**에 연결합니다.

### STEP 2. 매장 관리자 셀프 단말기 등록 (`/admin` 화면)
별도 개발자 작업 없이 `/admin` 화면에서 직접 단말기를 등록·해제할 수 있습니다(`BRANCH_MANAGER`, `FRANCHISE_OWNER`, `HQ_ADMIN`, `FRONT_DESK` 본인 지점 가능 / `TECHNICIAN` 불가).
1. **단말기에서 페어링 코드 생성**: 단말기 화면 **왼쪽 끝을 오른쪽으로 스와이프 → `Settings` → `Generate pairing code`** 선택 → 화면에 표시된 **3단어 코드**(예: `apple-banana-cherry`) 확인
2. **`/admin` 등록 모달 열기**: `예약 캘린더` → `통합 POS` 서브탭 → **`단말기 등록`** 버튼 클릭
3. **정보 입력 후 등록**:
   - **설치 지점** 선택 (예: Manhattan)
   - **페어링 코드** 3단어 입력
   - **단말기 별칭** 입력 (선택, 예: `Manhattan Counter S700`)
   - **`단말기 등록하기`** 클릭 (`POST /api/admin/pos/terminal/readers`)
4. 등록 완료 즉시 결제 단말기 목록 드롭다운에 표시됩니다. 교체가 필요할 때는 같은 모달 목록에서 바로 삭제(`DELETE /api/admin/pos/terminal/readers`)할 수 있습니다.

### STEP 3. 실제 결제 및 대기 중 취소 흐름
1. 주문 항목 선택 후 **`주문 생성`** 클릭
2. 등록된 Wi-Fi 단말기 선택 → **`Wi-Fi 카드 단말기`** 결제 요청 (`POST /api/admin/pos/terminal/payment-intent`)
3. 단말기 화면에 결제 금액이 표시되면 고객이 카드 탭(NFC)/삽입(IC) 진행
4. `/admin` 화면이 상태를 **자동 폴링**(`GET /api/admin/pos/terminal/payment-intent`)하여 단말기 승인 시 자동으로 주문 정산 완료(`PAID`) 처리
5. 고객 결제 수단 변경이나 오입력 시 **`취소`** 버튼(`DELETE /api/admin/pos/terminal/payment-intent`)을 누르면 단말기 대기 화면과 PaymentIntent가 즉시 취소됩니다.

---

## 4. 사용자 테스트 권장 순서 (스테이징 → 운영)

1. **스테이징 먼저 점검 (`https://kheadspa-giftcard-staging.web.app/admin`)**:
   - 역할별 PIN 로그인 & 빠른 작업자 PIN 전환 확인
   - 예약 캘린더(일간/주간·인테이크 서명 열람·맨해튼 룸별 스케줄 드로어) 및 `"POS 체크아웃 →"` 연동 확인
   - 고객 CRM 생성 및 두피 SOAP 차트 작성, PII 마스킹 확인
   - 통합 POS 분할결제(`외부 POS 기록 (병행)` + `기프트카드` + `현금`) 및 시뮬레이션 Wi-Fi 단말기 등록/결제 확인
2. **운영 실환경 점검 (`https://gift.kheadspawellness.com/admin`)**:
   - 실제 예약·기프트카드 조회/차감/환불 확인
   - 기존 POS 병행 기록(`external_pos`) 전표 테스트
   - 실물 Stripe Wi-Fi 단말기 도착 시 **STEP 2** 절차로 직접 등록 후 소액 카드 테스트
3. **AI 전화 응대 점검**:
   - 단일 AI 전화번호(`kheadspa-voice-bridge`)도 운영(`https://gift.kheadspawellness.com`)의 실시간 스케줄·예약 가능 시간·프로모션·기프트카드·20% 노쇼 정책 기준으로 동작합니다.
