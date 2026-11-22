# K Head SPA 자체 방별 예약 시스템 구축 개발 계획서

- **대상 지점**: Manhattan (방 2) · Fort Lee (방 2) · Norwood (방 1) — 총 5개 방
- **작성 기준**: 요청 명세(2026-11-19 메일 스레드) 및 경쟁사(Head Spa Day / Vagaro) 플로우 분석, 기존 K Head SPA 웹/기프트카드 자산(`kheadspa-main-web`, `kheadspa-giftcard`) 연계
- **문서 성격**: 구현 가능한 수준의 단일 완성본 개발 계획서(설계·아키텍처·일정·QA·확인 필요 사항)

---

## 1. UX 및 화면 흐름 설계

### 1.1 지점 선택 UX 권장안
경쟁사(Head Spa Day)는 단일 지점이라 지점 선택이 없으나, K Head SPA는 3개 지점을 운영하므로 **지점 선택을 서비스 선택 직전(또는 동시 최상단)에 배치**해야 방 가용성과 영업시간을 정확히 계산할 수 있습니다.

- **권장안: 통합 예약 진입 + 지점별 딥링크(Deep Link) 병행**
  - 기본 진입(`/book`): Step 1에서 **지점 선택 카드(Manhattan / Fort Lee / Norwood)** 를 먼저 고르게 한 뒤 해당 지점의 서비스·슬롯을 노출.
  - 본 사이트(`kheadspa-main-web`)의 지점별 페이지나 프로모션 링크에서는 `/book?branch=manhattan`, `/book?branch=fort-lee`, `/book?branch=norwood` 형태로 진입 시 지점이 사전 선택된 상태로 바로 서비스/시간 선택 단계로 진입.
  - **이유**: 고객 대부분이 방문할 지점을 이미 정하고 유입되며, URL 파라미터 분기만으로도 단일 코드베이스에서 지점별 랜딩과 통합 예약을 동시에 지원할 수 있음.

### 1.2 고객용 화면 목록 및 화면 전이도

```text
[본 사이트 Book 버튼]
        │
        ▼
(1) 지점 & 서비스 선택 (/book)
   - 지점 선택 (Manhattan / Fort Lee / Norwood)
   - 카테고리별 서비스 카드 (소요시간, 가격, Treatment Process, + Add Service)
        │
        ▼
(2) 날짜 & 시간 슬롯 선택
   - 주간 7일 캘린더 + 날짜 선택 (America/New_York 기준)
   - 15분 간격 가용 슬롯 (오전 / 오후 / 저녁 그룹)
   - 지점 내 모든 방이 찬 슬롯은 비노출 또는 비활성(Disabled) 처리
   - 슬롯 선택 시 임시 홀드(Hold, 예: 10분 TTL) 생성 시도
        │
        ▼
(3) 고객 인증 & 본인 확인
   - 로그인 (Google / Apple / 이메일 로그인 + 게스트 예약 허용 여부 정책에 따름)
   - 이메일 인증 (6자리 OTP)
   - [2차 확장] 휴대폰 인증 (6자리 OTP — Twilio 검증 완료 후 활성화)
        │
        ▼
(4) Intake Form 작성 (22문항 + 전자서명)
   - 재방문 고객은 이전 응답 자동 프리필(Prefill) 후 변경 사항만 확인
   - 필수(*) 문항 및 전자 동의·서명 패드 완료
        │
        ▼
(5) 결제 및 취소 정책 동의
   - 서비스 금액 + 애드온(예: Blowout $60~$80) + [선택] 기프트카드 잔액 차감
   - Stripe Payment Request(Apple Pay / Google Pay) / 카드 결제 / 노쇼 방지 카드 등록
   - Cancellation Policy 전문 확인 및 체크박스 동의
        │
        ▼
(6) 예약 확정 및 완료 (/book/confirmation/:id)
   - 확정된 지점·날짜·시간·서비스·결제 내역 표시 (방 번호는 고객에게 비노출, 내부 관리용)
   - 확인 이메일(캘린더 .ics 첨부) 및 리마인더 스케줄 등록
```

### 1.3 모바일 우선(Mobile-First) 및 예외 처리 원칙
- **모바일 우선 UI**: 하단 고정 CTA 바(선택한 서비스 수·총 시간·총 금액·다음 버튼), 한 손 조작이 쉬운 44px 이상 터치 타겟의 시간 슬롯 버튼, 주간 캘린더 스와이프 지원.
- **슬롯 비노출/비활성**: 가용 방이 0개인 시간대는 아예 클릭 불가 상태로 렌더링하여 결제 직전 실패 경험 차단.
- **로딩·오류·재시도**:
  - 슬롯 조회 중 스켈레톤 UI 표시.
  - 결제·확정 요청 시 네트워크 타임아웃이나 중복 클릭이 발생해도 **멱등 키(`idempotency_key`)** 로 이중 예약/이중 결제 방지.
  - 임시 홀드(Hold) 만료 시 안내 모달과 함께 최신 가용 슬롯으로 복귀.

---

## 2. 데이터 모델(ERD) 및 방 배정·동시성 설계

### 2.1 핵심 엔티티 관계도 (ERD)

```text
branches (1) ──< rooms (N)
   │               │
   │               ├──< room_blocks (수리/청소 등 사용 중지)
   │               └──< bookings (N) >── (1) customers
   │                       │                  │
   ├──< staff (N)          ├──< booking_items (N) >── services
   │      │                ├──< intake_responses (1)
   │      └──< staff_schedules (N)
   │                       ├──< payments (N)
   │                       └──< policy_acceptances (N)
```

| 테이블 / 컬렉션 | 주요 필드 | 비고 |
| --- | --- | --- |
| `branches` | `id`, `slug`, `name`, `timezone` (`America/New_York`), `business_hours` (요일별 open/close), `holidays[]`, `is_active` | Manhattan, Fort Lee, Norwood |
| `rooms` | `id`, `branch_id`, `name` (예: Room 1, Room 2), `sort_order`, `is_active`, `maintenance_status` | 총 5개 방 독립 관리 |
| `services` | `id`, `branch_ids[]`, `category`, `name_en`, `name_ko`, `duration_min`, `buffer_min`, `price_cents`, `process_steps[]`, `is_addon` | `kheadspa-main-web`과 단일 소스 공유 |
| `staff` | `id`, `branch_id`, `name`, `role`, `qualified_service_ids[]`, `is_active` | 1차(방 중심) 또는 2차(방+스태프) |
| `staff_schedules` | `id`, `staff_id`, `branch_id`, `day_of_week` 또는 `specific_date`, `start_min`, `end_min`, `is_off` | 근무표 및 휴무 반영 |
| `bookings` | `id`, `branch_id`, `room_id`, `staff_id`(nullable), `customer_id`, `status` (`HOLD`\|`CONFIRMED`\|`COMPLETED`\|`CANCELED`\|`NO_SHOW`), `start_at_utc`, `end_at_utc`, `occupied_end_at_utc` (버퍼 포함), `hold_expires_at`, `idempotency_key`, `total_cents`, `created_at` | `room_id` 확정 저장 |
| `booking_items` | `id`, `booking_id`, `service_id`, `service_name_snapshot`, `duration_min`, `price_cents`, `is_addon` | 다중 서비스(`+ Add Service`) 지원 |
| `customers` | `id`, `auth_uid`, `email`, `email_verified`, `phone`, `phone_verified`, `name`, `created_at` | Firebase Auth 연동 |
| `intake_responses` | `id`, `booking_id`, `customer_id`, `form_version`, `answers_json` (1~22번), `signature_data_url` / `signature_storage_path`, `signed_at_utc`, `signed_ip`, `consent_electronic` | 이력 보존 및 재방문 프리필 |
| `payments` | `id`, `booking_id`, `provider` (`stripe`\|`giftcard`\|`onsite`), `stripe_payment_intent_id`, `stripe_setup_intent_id`, `giftcard_id`, `amount_cents`, `refunded_cents`, `status` | 기프트카드+카드 복합 결제 대비 |
| `policy_acceptances` | `id`, `booking_id`, `customer_id`, `policy_version`, `policy_type` (`cancellation`), `accepted_at_utc`, `accepted_ip` | 분쟁 대비 증적 |

### 2.2 방 배정 알고리즘 및 우선순위
1. **가용 시간대 계산 (Availability Query)**:
   - 고객이 지점(`branch_id`), 날짜, 서비스 목록(총 시술 시간 `D` + 전환 버퍼 `B`, 예: 80분 + 15분 = 95분)을 선택.
   - 지점 영업시간 내 15분 격자(`:00`, `:15`, `:30`, `:45`) 후보 슬롯 생성.
   - 각 슬롯 `[T, T + D + B)`에 대해 해당 지점의 활성 방(`rooms`) 중 `bookings(HOLD/CONFIRMED)` 및 `room_blocks`와 겹치지 않는 방 목록을 필터링.
   - *(스태프 연동 옵션 활성화 시)* 해당 시간대에 근무 중이며 다른 예약이 없는 `staff`가 최소 1명 이상 존재하는지도 함께 교차 검증.
   - 가용 방이 1개 이상이면 슬롯 노출, 0개면 비노출/비활성.
2. **자동 배정 우선순위**:
   - 고객이 슬롯 `T`를 선택하면, 비어 있는 방 중 **① 고정 순번(`sort_order` 오름차순)** 또는 **② 당일 가동률이 낮은 방 우선(균등 마모/청소 분산)** 기준으로 1개 방(`room_id`)을 자동 선택해 `HOLD` 상태로 임시 선점.
   - 고객 화면에는 방 번호를 노출하지 않고, 관리자 캘린더에서는 배정된 `room_id` 확인 및 드래그 이동 가능.

### 2.3 동시성 제어 및 오버부킹 방지
현재 K Head SPA 프로젝트는 **Firebase (Firestore + Cloud Functions)** 를 표준 백엔드로 사용 중이므로, 인프라 일관성을 위해 **Firestore 트랜잭션 + 슬롯 버킷 락(Slot Bucket Lock)** 방식(또는 추후 PostgreSQL 도입 시 Exclusion Constraint)으로 설계합니다.

- **Firestore 기반 동시성 제어 (권장)**:
  - 점유 시간을 15분 단위 슬롯 키로 분해 (예: `2026-11-19T13:45` -> 95분 점유 시 7개 연속 버킷: `13:45`, `14:00`, ..., `15:15`).
  - 컬렉션 `room_slot_locks/{branchId}_{roomId}_{slotKey}` 문서를 두고, 예약 생성/홀드 시 **단일 Firestore Transaction** 내에서:
    1. 대상 방의 모든 필요 슬롯 키 문서가 비어 있거나(또는 `HOLD` 만료 시간이 지났는지) 확인.
    2. 만료되지 않은 락이 하나라도 있으면 **같은 지점의 다음 가용 방으로 자동 재시도**.
    3. 모든 방이 찼으면 `SLOT_UNAVAILABLE` 반환 후 최신 가용 슬롯 재조회 유도.
    4. 성공 시 `booking` 문서 생성과 동시에 해당 `room_slot_locks` 문서들에 `booking_id`, `expires_at`을 원자적으로 기록.
  - **중복 클릭/새로고침 방어**: 클라이언트가 생성한 UUID `idempotency_key`를 `bookings`에 저장해 동일 키 재요청 시 기존 예약/홀드 반환.
- **PostgreSQL 전환 시 대안**: `EXCLUDE USING gist (room_id WITH =, tstzrange(start_at_utc, occupied_end_at_utc) WITH &&) WHERE (status IN ('HOLD', 'CONFIRMED'))` 배타 제약으로 DB 레벨에서 원천 차단.

### 2.4 시간 계산 및 DST(서머타임) 경계 처리
- 모든 지점이 미국 동부(`America/New_York`)에 위치하므로, **DB 저장은 무조건 UTC(`Timestamp`)** 로 저장하고, UI 표시 및 영업시간/슬롯 계산 시 `Intl.DateTimeFormat` 또는 `luxon` / `date-fns-tz`로 `America/New_York` 변환.
- 서머타임 전환일(3월 둘째 주 일요일 02:00 점프, 11월 첫째 주 일요일 01:00 중복)에는 로컬 시각 기준이 아닌 **실제 경과 분(UTC epoch 기준)** 으로 `end_at_utc`를 계산하여 시술 시간이 60분 늘어나거나 줄어드는 오류 방지.

### 2.5 취소·변경·노쇼 시 방 해제 및 Waitlist 판단
- **취소/노쇼/변경**: 상태 변경 트랜잭션 내에서 해당 `booking_id`에 연결된 `room_slot_locks`를 즉시 삭제(또는 새 시간대로 교체)하여 즉시 재판매 가능 상태로 전환.
- **Waitlist(대기열)**: 1차 출시에서는 방 5개 규모와 15분 간격 슬롯 특성을 고려해 **제외(슬롯 비노출)** 하고, 운영 데이터 축적 후 만실 빈도가 높은 주말 시간대에 한해 2차 기능으로 도입 검토.

---

## 3. 인증 · Intake Form · 결제 · 취소 정책 설계

### 3.1 고객 인증 및 Twilio SMS 이슈 대응
- **인증 흐름**:
  - 슬롯 선택 직후(홀드 생성 시점) 인증 단계 진입 -> **Google 로그인 / Apple 로그인 / 이메일+비밀번호** 지원.
  - 신규/미인증 고객은 **이메일 6자리 OTP 인증** 수행.
  - 재방문 고객은 로그인 시 기존 프로필 및 이전 Intake Form 응답을 즉시 불러와 예약 시간 단축.
- **휴대폰(SMS) 인증 리스크 및 단계적 적용**:
  - 현재 스테이징 **Twilio Business Profile이 사업자·웹사이트·주소·대표자 신원 검증 오류(오류코드 18601~18604)로 반려**되어 SMS 발송이 스킵되는 상태임.
  - **1차 출시 대안**: 로그인 + **이메일 인증(6자리 코드)** 을 필수로 운영하고, 휴대폰 번호는 연락처 입력(알림/긴급 연락용)으로만 수집하되 SMS OTP 검증은 비활성화.
  - **2차 활성화 조건**: Twilio 사업자/신원 정보 정정 및 재심사 통과 -> A2P 10DLC 캠페인 등록 완료 -> 발신번호 연동 후 휴대폰 6자리 OTP 및 예약 리마인더 문자 활성화.

### 3.2 Intake Form (22문항 + 전자서명) 데이터화
- 경쟁사 22문항을 하드코딩하지 않고 **버전 관리되는 JSON 폼 스키마(`intake_form_schemas/v1`)** 로 관리하여 문항 수정·필수 여부 변경이 용이하도록 설계.
- **지원 필드 타입**: `date`(1번 생년월일), `single_select`(2, 7, 11, 13, 15, 18, 19, 20, 21번), `multi_select`(3, 4, 5, 6, 8, 10번), `text`/`textarea`(9, 12, 14, 16, 17번), `checkbox`(22번 소지품 면책 + 전자서명 동의), `signature_pad`(고객 서명).
- **중복 문항 정리 제안**: 경쟁사 폼의 12번과 14번("Any known scalp conditions, skin infections or diseases?")이 동일 문항으로 중복되어 있으므로, 실제 구현 전 스파 측 확인 후 1개로 통합 권장.
- **작성 시점 및 이력**:
  - 예약 확정 전 작성 원칙(필수 `*` 문항 미입력 시 결제 단계 진입 불가).
  - 재방문 고객은 직전 예약의 `answers_json`을 프리필하되, 임신 여부(13번)·최근 시술(15번)·서명은 매 방문마다 명시적 재확인 및 신규 서명 저장.
  - 서명 이미지(PNG)는 Firebase Storage에 저장하고, `signed_at_utc`, `signed_ip`, `user_agent`를 `intake_responses`에 함께 기록해 법적 감사 추적 보장.

### 3.3 결제 설계 (Stripe 기반)
기존 `kheadspa-giftcard`에서 이미 `stripe` 및 `@stripe/react-stripe-js`를 사용 중이므로 동일 Stripe 계정을 연계합니다.
- **결제 수단**:
  - **Apple Pay / Google Pay**: Stripe Express Checkout Element(Payment Request Button) 적용.
  - **신용/체크카드**: Stripe Payment Element 적용.
  - **기프트카드 연계**: `kheadspa-giftcard` 코드 입력 시 잔액 조회 및 차감, 부족분만 카드/Apple Pay로 복합 결제.
  - **현장 결제 / 노쇼 방지**: 운영 정책 확정 결과에 따라 ① 전액 선결제, ② 보증금(Deposit) 결제, 또는 ③ Stripe `SetupIntent`로 카드 정보만 안전하게 저장(현장 결제 + 노쇼 시 자동 청구) 중 선택 가능하도록 결제 어댑터 추상화.
- **금액 계산**: 서버 사이드에서 `services` 단가 + 선택 애드온(예: Blowout Add-On $60~$80, 모발 길이 옵션 반영) - 기프트카드 적용액으로 최종 결제 금액 산출 후 `PaymentIntent` 생성(클라이언트 금액 변조 방지).

### 3.4 취소 정책 및 알림 템플릿
- *(확인 필요 항목)* 실제 취소 가능 기준 시간(예: 24시간 전 vs 48시간 전), 당일 취소/노쇼 위약금 비율 또는 정액은 스파 측 최종 확인 필요.
- **설계 기준(표준안)**:
  - 결제 직전 화면에 취소 정책 요약 및 전문 링크 노출 + 필수 동의 체크박스(`policy_acceptances` 기록).
  - 기준 시간 이전 취소: 고객 마이페이지/확인 링크에서 원클릭 취소 및 Stripe 자동 전액 환불 + 방 슬롯 즉시 해제.
  - 기준 시간 이후 취소/노쇼: 관리자 화면에서 정책에 따른 부분 환불 또는 위약금 청구 실행.
- **알림 템플릿**: 예약 확정 메일(지점 주소·주차 안내·Intake 요약·취소/변경 링크·`.ics`), 방문 24시간 전 리마인더 메일(2차로 Twilio 승인 후 SMS 리마인더 추가).

---

## 4. 관리자 · 스태프 화면 설계

기존 기프트카드 관리자 페이지와 동일한 인증/권한 체계(Firebase Auth Custom Claims 또는 Admin Allowlist) 위에 `/admin/bookings` 섹션으로 구축합니다.

1. **지점·방 통합 타임라인 캘린더**:
   - 지점 필터(전체 5개 방 한눈에 보기 / 지점별 보기) — Y축 시간(15분 눈금), X축 방(`Manhattan R1`, `Manhattan R2`, `Fort Lee R1`, `Fort Lee R2`, `Norwood R1`).
   - 상태별 색상 구분(확정, 홀드, 완료, 노쇼, 방 사용 중지 블록).
   - **드래그 앤 드롭**: 관리자 권한으로 예약의 시간대 변경 또는 같은 지점 내 다른 방으로 이동(이동 시 충돌 검사 트랜잭션 수행).
2. **예약 상세 패널**:
   - 고객 정보, 인증 상태, 선택한 서비스 및 애드온, **Intake Form 22문항 응답 및 전자서명 이미지**, 결제/기프트카드 내역, 정책 동의 시각 확인.
   - 액션: 방문 완료(Complete), 노쇼 처리(No-Show + 위약금 청구), 취소 및 환불(Cancel & Refund).
3. **방/스태프 운영 관리**:
   - 특정 방 사용 중지(Maintenance / Cleaning Block) 시간대 등록 및 해제.
   - 지점별 영업시간·휴무일 설정, 스태프 근무표 관리.
   - 전화/현장 워크인(Walk-in) 고객을 위한 **관리자 수동 예약 생성**.
4. **매출 및 가동률 리포트**:
   - 일별/주별/지점별 예약 건수, 총 매출, 애드온 매출, 노쇼율, **방별 가동률(Occupancy Rate)** 리포트 및 CSV 내보내기.

---

## 5. 단계별 개발 일정 · 기존 자산 연계 · QA 계획

### 5.1 기존 자산 연계 전략
- **본 사이트 (`kheadspa-main-web`)**:
  - 운영(`kheadspawellness.com`) 및 스테이징(`kheadspa-main-web-staging.web.app`)의 모든 `Book` / `Book Now` 버튼을 Vagaro/GlossGenius 외부 링크에서 자체 예약 URL(`/book` 또는 지점 파라미터 포함)로 교체.
- **시술 데이터 단일 소스(Single Source of Truth)**:
  - 이전 QA에서 지적된 홈 페이지와 예약 페이지 간 시술명/가격 불일치를 방지하기 위해, Firestore `services` 컬렉션(또는 공용 JSON/API)에서 `kheadspa-main-web`과 예약 시스템이 동일한 시술명(한/영)·소요시간·가격을 읽어오도록 통일.
- **기프트카드 (`kheadspa-giftcard`) 연계**:
  - 동일 Firebase 프로젝트/Functions 기반에서 기프트카드 코드 검증 및 잔액 차감 API를 내부 호출(원자적 트랜잭션으로 예약 결제와 기프트카드 차감 연동).
- **배포 파이프라인**:
  - GitHub(`Lovejunein2ai/kheadspawellness`) 기준, `staging` 프로젝트에 선배포 및 QA 검증 후 `production` 배포 (`pnpm deploy:staging` -> `pnpm deploy:prod` 패턴 유지).

### 5.2 단계별 개발 일정 (총 6주 기준, 1~2인 풀스택 기준)

| 단계 | 기간 | 주요 마일스톤 및 산출물 | 선행 조건 |
| --- | --- | --- | --- |
| **Phase 1: 기반 & 코어 엔진** | 1~2주차 | Firestore 스키마·보안규칙, 지점/방/시술 시드 데이터(`services` 단일 소스 통일), 15분 슬롯 가용성 API, `room_slot_locks` 기반 방 자동 배정 및 동시성 트랜잭션 엔진 | 지점 영업시간·시술 버퍼 정책 확정 |
| **Phase 2: 고객 예약 플로우** | 3~4주차 | 모바일 우선 예약 UI(지점/서비스 -> 주간 캘린더/슬롯 -> Google/이메일 인증 -> 22문항 Intake+전자서명 -> Stripe Apple Pay/카드 결제 -> 확정 화면/이메일) | 취소/보증금 정책 확정, Stripe 키 연동 |
| **Phase 3: 관리자 화면 & 기프트카드 연계** | 5주차 | 방 5개 타임라인 캘린더, 드래그 방 이동, 방 차단/수동 예약, Intake/서명 조회, 노쇼/환불 처리, 가동률 리포트, 기프트카드 결제 연계 | Phase 1~2 완료 |
| **Phase 4: QA, 동시성 테스트 & 전환** | 6주차 | 스테이징 E2E/경합 테스트, `kheadspa-main-web` Book 버튼 교체, 기존 Vagaro 예약 수동 이관(또는 병행 기간 운영) 후 프로덕션 오픈 | 전체 QA 게이트 통과 |
| **Phase 5: 2차 확장 (별도)** | 오픈 후 | Twilio 신원 재검증(18601~18604 해결) 및 A2P 등록 완료 후 휴대폰 6자리 OTP·SMS 리마인더 활성화, 필요 시 다국어/Waitlist 추가 | Twilio 심사 승인 |

### 5.3 출시 전 QA 계획
1. **동시성·경합 테스트 (필수)**:
   - 방 2개인 지점(Manhattan)의 동일 시간대에 5개 동시 요청 발사 -> 정확히 2건만 각각 Room 1, Room 2로 성공하고 3건은 실패/대체 슬롯 안내되는지 검증.
   - 방 1개인 지점(Norwood)의 동일 시간대에 2개 동시 요청 -> 1건만 성공 검증.
   - 동일 `idempotency_key` 중복 요청 시 1건으로만 처리되는지 검증.
2. **시간·타임존·버퍼 테스트**:
   - 시술 80분 + 버퍼 15분 예약 후 다음 가용 슬롯이 정확히 95분 이후 첫 15분 격자(`+105분` 지점)부터 열리는지 확인.
   - `America/New_York` DST 전환일 전후 예약 시간 계산 검증.
3. **결제·취소·웹훅 테스트**:
   - Stripe 테스트 카드로 결제 성공/실패/웹훅 지연 시나리오 검증.
   - 홀드(10분) 만료 후 슬롯 자동 복구 검증.
   - 취소 시 `room_slot_locks` 즉시 해제 및 환불 금액 정확성 검증.
4. **모바일 UI 및 접근성**:
   - iOS Safari(Apple Pay 노출 확인) 및 Android Chrome(Google Pay 노출 확인) 실기기 테스트, 서명 패드 터치 드로잉 정상 동작 확인.

---

## 6. 착수 전 확인 필요 사항 (Open Questions)

1. **지점별 실제 영업시간 및 휴무일**: Manhattan, Fort Lee, Norwood 각 지점의 요일별 오픈/마감 시간, 정기 휴무일, 서비스별 정리/전환 버퍼(예: 10분 vs 15분) 확정 필요.
2. **스태프 배정 범위**: 1차 출시에서 **방(Room) 단위 가용성만 관리**할지, **방 + 담당 스태프 근무표까지 동시 체크**해야 하는지 확인 필요.
3. **결제 방식 및 취소·노쇼 정책**: 전액 선결제 / 보증금(Deposit) / 카드 등록 후 현장 결제 중 선택, 그리고 무료 취소 마감 시간(예: 24시간 전) 및 당일 취소·노쇼 위약금 규정 확인 필요.
4. **휴대폰(SMS) 인증 1차 포함 여부**: 현재 Twilio Business Profile 반려(오류 18601~18604)로 SMS 발송이 불가하므로, **1차는 이메일 인증(+Google 로그인)으로 우선 출시하고 SMS는 Twilio 승인 후 2차 추가**하는 방안에 대한 승인 필요.
5. **기프트카드 결제 연계 우선순위**: 1차 출시에 `kheadspa-giftcard` 잔액 사용 기능을 포함할지, 2차로 분리할지 결정 필요.
6. **다국어(한/영) 및 Intake 문항 조정**: 본 사이트처럼 예약·Intake 화면도 한/영 전환을 1차에 제공할지(현재 Intake 원문은 영문 기준), 그리고 경쟁사 폼의 12번·14번 중복 문항을 1개로 통합해도 되는지 확인 필요.
