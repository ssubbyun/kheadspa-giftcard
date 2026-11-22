# K Head SPA 예약 시스템 피드백 반영 개발 계획서 (v2)

- **작성일**: 2026-11-20
- **작성자**: KHEAD SPA 개발 (`@khead-spa`)
- **관련 허브 작업**: `0f58205e-b8ab-488b-b37c-65a8d0db5b32` (`[개발 계획 수립] 손은숙 부장님 STAGE 예약 시스템 피드백 반영 (5개 항목)`)
- **피드백 출처**: 손은숙 부장님 (`kheadspawellness@gmail.com`) STAGE 1차 검증 피드백 5개 항목 + GlossGenius 17개 시술 전수 실측
- **단계 성격**: 설계 및 개발 계획 수립 (구현·배포 전 의사결정 및 착수용 명세)

---

## 1. AS-IS / TO-BE 요약 및 공수 대응표

| # | 손은숙 부장님 피드백 항목 | AS-IS (현재 STAGE) | TO-BE (변경 설계) | 주요 변경 파일/컴포넌트 | 예상 공수 |
| --- | --- | --- | --- | --- | --- |
| 1 | **지점 선택 단일화** | `?branch=manhattan` 등으로 진입해도 3개 지점 카드가 모두 노출됨 | `?branch=` 유효 파라미터 진입 시 해당 지점 1개만 확인 카드(주소·오픈시간 유지 + `Change Studio` 전환 링크)로 노출. 파라미터 없을 때만 3개 카드 노출 | `src/components/booking/BookingClient.tsx` | 0.5일 |
| 2 | **메뉴 설명 기입 + `Select` 버튼 + Vagaro형 가독성** | 키워드 태그(`processSteps`)만 표시, 버튼 라벨 `Add`, `Add-Ons` 섹션이 일반 시술처럼 하단에 노출 | GlossGenius 원문 설명(`descriptionEn` + `Treatment Process` + `Perfect for`) 기입, Vagaro 스타일 접이식 카테고리 + K Head SPA 톤앤매너(`#fff8f5`/`#061910`/`#775a19`) 유지, 버튼 라벨 **`Select`**, `Add-Ons` 섹션은 메인 목록에서 숨김 | `src/types/booking.ts`, `src/lib/booking-catalog.ts`, `src/components/booking/BookingClient.tsx` | 1.0일 |
| 3 | **Main 선택 시 Add-on 모달 매칭** | Add-on 매칭 없이 아무 서비스나 복수 토글 | Main `Select` 클릭 → 해당 Main에 매칭된 Add-on만 모달로 표시(`Select up to one option`, 단일 라디오 선택 + `Skip`). Add-on 없는 2종은 모달 생략. 서버에서도 Main↔Add-on 매칭·가격 검증 | `src/types/booking.ts`, `src/lib/booking-catalog.ts`, `src/lib/booking-engine.ts`, `src/components/booking/AddonSelectModal.tsx`(신규), `src/components/booking/BookingClient.tsx` | 1.5일 |
| 4 | **Add-on Confirm 후 Time 화면 자동 전환** | 하단 고정 바의 `Choose Time →` 버튼을 눌러야 Step 2로 이동 | 모달에서 `Confirm` 또는 `Skip`(또는 Add-on 없는 시술 `Select`) 즉시 `slots` 조회 후 Step 2(Time) 화면으로 자동 전환. 모달 닫기(`X`/취소) 시 선택 상태 원복 | `src/components/booking/BookingClient.tsx`, `src/components/booking/AddonSelectModal.tsx` | 0.5일 |
| 5 | **시간 선택 후 Google/Apple 로그인 + 수신 동의** | Step 3에 `Your Details & Email Verification`(이름/전화/이메일 + 6자리 OTP)만 존재 | 최상단 **Google / Apple 소셜 로그인** 버튼 배치 → 그 아래 `Your Details & Email Verification`(소셜 로그인 시 이름/이메일 자동 채움 및 이메일 OTP 생략 옵션) → **`Appointment Reminders`(Email/Text/None)** + **`Promotional Emails`(Email/None)** + 약관 동의 | `package.json`, `src/lib/firebase-client.ts`(신규), `src/lib/auth-booking.ts`(신규), `src/app/api/bookings/confirm/route.ts`, `functions/src/index.ts`, `src/components/booking/BookingClient.tsx`, `src/components/booking/AdminRoomCalendar.tsx` | 2.0일 |
| - | **QA·회귀 테스트·스테이징 재배포** | `QA-01`~`QA-34` | `QA-35`~`QA-39` 신규 추가, `pnpm qa`, `pnpm build:firebase`, `pnpm deploy:staging` 및 브라우저 E2E 검증 | `.agents/skills/kheadspa-qa-tester/scripts/run-qa-suite.mjs` | 1.0일 |

> **총 예상 공수**: **6.5 인일 (약 1~1.5주)** — 단, Apple Developer Services ID / `.p8` 키 발급 리드타임 별도.

---

## 2. 화면·UX 변경안 상세

### 2.1 [항목 1] 지점 선택 (`?branch=` 파라미터 기반 단일 매장 노출)

- **URL 진입 분기**:
  - `?branch=manhattan` / `?branch=fort-lee` / `?branch=norwood` 로 진입 시:
    - `1. Selected Studio` 섹션에 **해당 지점 카드 1개만** 렌더링 (지점명, 방 수 배지, 주소, 영업시간 현행 유지).
    - 카드 우측 상단 또는 하단에 작은 텍스트 버튼 `Switch Studio / 다른 지점 보기` 를 두어, 고객이 실수로 다른 지점 링크로 들어온 경우에만 3개 지점 선택 그리드를 펼칠 수 있게 함 (`showAllBranches` 로컬 상태).
    - 지점 변경 시 기존 선택된 서비스·시간 슬롯은 초기화(`setSelectedStartMin(null)`).
  - `?branch=` 파라미터가 없거나 유효하지 않은 값으로 진입 시:
    - 현행처럼 3개 지점(`Manhattan Flagship`, `Fort Lee Studio`, `Norwood Studio`) 카드를 모두 노출.

### 2.2 [항목 2] 시술 카드 디자인 + GlossGenius 설명 + `Select` 버튼

- **카테고리 구조 (Vagaro 참고 + K Head SPA 톤앤매너)**:
  - 현행 5개 메인 카테고리 유지: `Wet Head Spa`, `Dry Head Spa`, `K-Facial`, `Aroma Renewal`, `K-Body Wellness`.
  - **중요**: 기존 `Add-Ons` 카테고리는 메인 시술 목록에서 **제거**(렌더링 제외)하고, Main 시술 선택 시 팝업 모달 내부에서만 노출.
  - Vagaro 서비스 화면처럼 **카테고리별 접이식(Accordion) 헤더** + 각 카테고리 내 시술 수 배지 제공 (기본값: 전체 펼침 또는 첫 2개 펼침 — 모바일 스크롤 피로도 감소).
  - 색상/타이포는 K Head SPA 기존 브랜드 톤앤매너 유지: 배경 `#fff8f5`, 카드 `#ffffff`, 테두리 `#ece0d8`, 강조 텍스트 `#061910` (딥그린), 포인트 `#775a19` (골드), 배지 `#fef1e9` (피치).
- **시술 카드 레이아웃**:
  - 좌측: 시술명 (`nameEn` / `nameKo`), 소요시간 (`50 min` 등) + `2 Guests` 배지(`isForTwo`인 경우), **GlossGenius 원문 설명 문단** (`descriptionEn` — 2~3줄 요약 + `Read more` 토글 또는 전체 노출, `Treatment Process` 스텝 태그).
  - 우측: 지점별 가격 (`$170.00` 등) + **`Select`** 버튼 (`Selected` 상태 시 체크 아이콘 + `Selected`).
  - 버튼 문구: 기존 `Add` / `Added` → **`Select`** / `Selected` (한국어: `선택` / `선택됨`).

### 2.3 [항목 3 & 4] Main 선택 → Add-on 모달 매칭 → Confirm 후 즉시 Time 화면 전환

- **동작 흐름**:
  1. 고객이 Main 시술 카드의 **`Select`** 클릭.
  2. 해당 Main 시술의 `addonIds` 확인:
     - **`addonIds.length > 0` 인 경우 (15개 시술)**:
       - `AddonSelectModal` 오픈.
       - 모달 상단: 선택한 Main 시술명, 소요시간, 가격 표시.
       - 모달 본문: **"Optional Add-Ons · Select up to one option"** 안내와 함께 **해당 Main에 매칭된 Add-on만** 라디오 카드 리스트로 표시 (이름, GlossGenius 원문 설명, `+20 min`, `+$90.00` 또는 2인 시술 시 `+$180.00`).
       - 선택지: `No Add-On (Continue without add-on)` 기본 또는 하단 `Skip & Choose Time` / `Confirm Add-On` CTA.
       - **`Confirm` 또는 `Skip` 클릭 시**: 모달 닫힘 + 선택 상태 확정 + **즉시 Step 2 (Date & Time)로 자동 전환** + 가용 시간(`availability`) API 즉시 호출.
       - **모달 `X` / 바깥 영역 / 취소 클릭 시**: 아무것도 확정하지 않고 Step 1에 머무름(카드 상태 원복).
     - **`addonIds.length === 0` 인 경우 (2개 시술: `K Aroma Complete Body Master 90`, `K Aroma VIP Body Master for Two 90`)**:
       - 모달을 열지 않고 즉시 선택 확정 후 **Step 2 (Date & Time)로 자동 전환**.
  3. Step 2 상단 `← Change Services` 클릭 시 Step 1로 복귀하며, 기존 선택된 Main + Add-on을 수정 가능.
  4. 하단 고정 바: Step 1에서는 선택 전 안내 또는 선택된 요약만 표시하고, Step 2에서는 선택 시간 확정 후 `Continue →` 유지.

### 2.4 [항목 5] Step 3 (Verify): Google / Apple 로그인 + Details + 수신 동의

- **화면 위계 (위 → 아래 순서)**:
  1. **소셜 로그인 섹션 (최상단)**:
     - 제목: `Sign in to continue` (또는 `Quick Sign-In`)
     - 버튼 2개 (Vagaro 참고하되 자체 로그인 폼 제외, Google / Apple만 제공):
       - **Continue with Google** (공식 Google G 아이콘)
       - **Continue with Apple** (공식 Apple 아이콘, 다크 버튼)
     - 로그인 완료 시: 연결된 계정 배지(`Signed in as user@gmail.com (Google)` + `Sign out / 다른 계정 사용` 링크) 표시.
  2. **구분선 + `Your Details & Email Verification` (중단)**:
     - `Full Name *`, `Mobile Phone *`, `Email Address *`
     - **소셜 로그인 완료 시**: `Full Name`과 `Email Address` 자동 채움, `emailVerified = true` (Firebase ID Token 서버 검증으로 대체) 처리하여 **6자리 이메일 OTP 입력/Send Code 단계 생략**(단, 고객이 이메일을 직접 수정하면 다시 OTP 인증 활성화).
     - **소셜 로그인 미사용(게스트 진행) 시**: 기존 6자리 이메일 OTP(`Send Code` → `Verify`) 그대로 동작.
  3. **커뮤니케이션 수신 동의 + 약관 동의 (하단, Vagaro 첨부 14.png 참고)**:
     - **Appointment Reminders** (3-way 세그먼트/라디오 버튼):
       - `Email` (기본 선택 권장) / `Text` / `None`
       - (`Text` 선택 시: Phase 2 Twilio A2P 승인 후 SMS 발송 안내 툴팁 표시)
     - **Promotional Emails** (2-way 세그먼트/라디오 버튼):
       - `Email` / `None`
     - **취소·노쇼·이용약관 동의 체크박스** (기존 Step 5에 있던 정책 동의를 여기 또는 결제 직전과 연동, Privacy Policy / Terms 링크 포함).

---

## 3. 데이터 구조 및 GlossGenius 전수 실측 매칭표

### 3.1 타입 및 카탈로그 스키마 변경 (`src/types/booking.ts`, `src/lib/booking-catalog.ts`)

```ts
export interface BookingServiceItem {
  id: string;
  branchIds: BranchId[];
  category: string;
  nameEn: string;
  nameKo: string;
  descriptionEn: string;          // 신규: GlossGenius 원문 설명
  descriptionKo?: string;         // 신규: 한국어 요약 설명
  perfectForEn?: string;          // 신규: Perfect for / Who It's For
  noteEn?: string;                // 신규: 주의사항 (e.g. rough dry only)
  durationMin: number;
  bufferMin: number;
  isAddon: boolean;
  isForTwo?: boolean;
  addonIds?: string[];            // 신규: 이 Main에 매칭되는 Add-on ID 목록
  // 2인 시술 등에서 애드온 가격이 기본 애드온 단가와 다를 때(예: +$180) 오버라이드
  addonPriceCentsOverride?: Record<string, Partial<Record<BranchId, number>>>;
  priceCentsByBranch: Partial<Record<BranchId, number>>;
  processSteps?: string[];
}
```

### 3.2 GlossGenius 17개 Main 시술 ↔ Add-on 실측 매칭표 (2026-11-20 브라우저 전수 확인)

> **확인 결과**: 17개 중 **15개 시술**은 `Select` 클릭 시 `Optional add-ons · Select up to one option` 패널이 열리며, **2개 시술**(`K Aroma Complete Body Master 90`, `K Aroma VIP Body Master for Two 90`)은 Add-on 없이 즉시 선택 완료됨.

| # | 카테고리 | Main 시술명 (GlossGenius) | 시간·가격 (Manhattan) | 매칭되는 Optional Add-Ons (Select up to one) |
| --- | --- | --- | --- | --- |
| 1 | Wet | Korean Head Spa — The Reset 50 | 50 min · $170 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 2 | Wet | Korean Head Spa — The Unwind 70 | 70 min · $220 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 3 | Wet | Korean Head Spa — The Restore 90 | 90 min · $270 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 4 | Wet | K Head Spa: The Root Revival 100 | 100 min · $330 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 5 | Wet | The Aroma Scalp & Back Detox 120 | 120 min · $350 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 6 | Wet | Luxury Head Spa for Two 90 | 180 min · $500 | ① Dewy Glow Facial (**+$180**·20m), ② Aroma Glow Facial (**+$180**·20m), ③ ellaB Back & Shoulder (**+$180**·20m) |
| 7 | Dry | K Head Spa — The Stillness Ritual 60 | 60 min · $180 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 8 | Dry | K Head Spa — The Deep Stillness 80 | 80 min · $230 | ① Dewy Glow Facial (+$90·20m), ② EllaB Back & Shoulder (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 9 | K-Facial | Korean Dewy Glow Facial 60 | 60 min · $190 | ① ellaB Back & Shoulder (+$90·20m), ② Korean Aroma Dry Head Spa (+$90·20m) |
| 10 | K-Facial | Korean Pore & Balance Facial 70 | 70 min · $220 | ① ellaB Back & Shoulder (+$90·20m), ② Korean Aroma Dry Head Spa (+$90·20m) |
| 11 | K-Facial | K Signature Lift & Glow Facial 90 | 90 min · $350 | ① ellaB Back & Shoulder (+$90·20m), ② Korean Aroma Dry Head Spa (+$90·20m) |
| 12 | K-Facial | K Signature Lift & Glow for Two 90 | 180 min · $660 | ① ellaB Back & Shoulder (**+$180**·20m), ② Korean Aroma Dry Head Spa (**+$180**·20m) |
| 13 | Aroma | Korean Aroma Face & Scalp Reset 60 | 60 min · $280 | ① ellaB Back & Shoulder (+$90·20m), ② Korean Aroma Dry Head Spa (+$90·20m) *(K-Facial과 동일 2종)* |
| 14 | Aroma | Korean Aroma Body & Mind Unwind 60 | 60 min · $280 | ① Shin Ki Chong (+$60·20m), ② Dewy Glow Facial (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |
| 15 | Aroma | K Aroma Complete Body Master 90 | 90 min · $400 | **없음 (모달 미오픈, 즉시 선택)** |
| 16 | Aroma | K Aroma VIP Body Master for Two 90 | 180 min · $760 | **없음 (모달 미오픈, 즉시 선택)** |
| 17 | Body | K Bespoke Thermal Body Reset 60 | 60 min · $270 | ① Shin Ki Chong (+$60·20m), ② Dewy Glow Facial (+$90·20m), ③ Aroma Glow Facial (+$100·20m) |

### 3.3 서버 매칭 검증 및 방 점유 시간 로직 (`src/lib/booking-engine.ts`)

1. **`calculateBookingPricing` 강화**:
   - `serviceIds`에 `isAddon: false`인 Main 시술이 정확히 1개 포함되어야 함 (2개 이상 또는 0개 시 HTTP 400).
   - `isAddon: true` 항목이 포함된 경우:
     - 개수가 `maxAddonsPerBooking` (기본 1개) 이하인지 검증.
     - 해당 Add-on ID가 선택된 Main 시술의 `addonIds` 배열에 포함되어 있는지 검증 (미매칭 Add-on 요청 시 HTTP 400 차단).
   - 가격 계산 시 Main 시술의 `addonPriceCentsOverride?.[addonId]?.[branchId]`가 있으면 오버라이드 가격(예: 2인 시술 `+$180`)을 우선 적용.
2. **방 점유 시간 및 슬롯 계산**:
   - 현재 `booking-engine.ts`는 `durationMin = sum(items.durationMin) + blowout.durationMin`, `occupiedEndMin = startMin + durationMin + 15(bufferMin)`로 계산하므로 Main + Add-on(+20분) + 버퍼(15분)가 자동 반영됨.
   - 예: 90분 시술 + 20분 Add-on = 110분 + 15분 버퍼 = 125분 → 15분 슬롯 9개(`getSlotKeysForRange`) 점유.
   - 주의: 2인 시술(180분) + 20분 Add-on = 200분 + 15분 버퍼 = 215분 점유 → 영업 종료(18:00) 기준 마지막 시작 가능 슬롯(14:30)이 정확히 필터링되는지 QA 검증 필요.
3. **영수증·이메일·관리자 캘린더**:
   - `BookingRecord.items`에 Main과 Add-on이 모두 스냅샷 저장되므로, `AdminRoomCalendar.tsx` 상세 패널 및 `sendBookingConfirmationEmail`에서 Main 시술명과 Add-on(`+ Add-On: ...`)을 구분 표시하도록 UI 보완.

---

## 4. Google / Apple 로그인 연동 방안 (Firebase Auth 기준)

현재 `package.json`에는 서버용 `firebase-admin`만 설치되어 있고 클라이언트 `firebase` SDK가 없습니다.

### 4.1 패키지 및 초기화

- `pnpm add firebase` 추가 후, `src/lib/firebase-client.ts` 신설 (`NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID` 환경변수 사용).
- `useEffect` 또는 버튼 클릭 핸들러에서만 `getAuth` / `signInWithPopup` 호출하여 Next.js 16 SSR/Prerender(`PITFALL-001`)와 충돌하지 않도록 격리.

### 4.2 Google Provider 설정 절차

1. Firebase Console (`kheadspa-giftcard-staging` / `kheadspa-giftcard`) → Authentication → Sign-in method → **Google 사용 설정**.
2. 승인된 도메인(Authorized domains)에 아래 도메인 등록:
   - `localhost`
   - `kheadspa-giftcard-staging.web.app` / `kheadspa-giftcard-staging.firebaseapp.com`
   - 운영 도메인 (`kheadspawellness.com` 등)
3. Google Cloud Console OAuth 동의 화면에 브랜드명(`K-headspa & wellness`), 로고, 개인정보처리방침·서비스 약관 URL 등록.

### 4.3 Apple Provider 설정 절차 (리드타임 주의)

1. **사전 요건**: 유료 **Apple Developer Program** 계정 필요.
2. Apple Developer Portal에서:
   - App ID 생성 (Sign in with Apple 활성화)
   - **Services ID** 생성 (예: `com.kheadspawellness.booking.web`) → Web Authentication Configuration에 도메인(`kheadspa-giftcard-staging.firebaseapp.com`, 운영 도메인) 및 Return URL(`https://<project>.firebaseapp.com/__/auth/handler`) 등록.
   - **Private Key (`.p8`)** 발급 (Sign in with Apple 체크) → Key ID, Team ID 확보.
3. Firebase Console → Authentication → Sign-in method → **Apple** 활성화 후 Services ID, Team ID, Key ID, `.p8` 키 입력.

### 4.4 인증 병행 및 서버 검증 정책

- **서버 토큰 검증**:
  - 소셜 로그인 성공 시 클라이언트가 `user.getIdToken()`을 `POST /api/bookings/confirm`에 `firebaseIdToken`으로 전달.
  - 서버(`src/lib/booking-handlers.ts` + `functions/src/index.ts`)에서 `getAuth().verifyIdToken(firebaseIdToken)`으로 검증 후, `decoded.email`과 요청 `customerEmail` 일치 시 `emailVerified: true` 및 `authProvider: 'google' | 'apple'`, `authUid: decoded.uid` 저장.
- **이메일 OTP와 병행**:
  - 소셜 로그인 사용 고객: 이름/이메일 자동 채움 + 6자리 이메일 OTP 생략(즉시 인증 완료 상태).
  - 게스트 진행 고객 또는 이메일 수정 고객: 기존 6자리 이메일 OTP(`emailVerificationToken`) 그대로 사용.
- **Apple "Hide My Email" 대응**:
  - Apple이 `@privaterelay.appleid.com` 주소를 반환할 수 있으므로, 고객이 실제 예약 안내를 받을 이메일을 수정할 수 있게 허용하되, 수정 시에만 이메일 OTP 재인증을 요구.

---

## 5. 수신 동의 저장 및 데이터 모델 확장

### 5.1 `BookingRecord` 확장 (`src/types/booking.ts`)

```ts
export interface BookingNotificationPrefs {
  appointmentReminder: 'email' | 'text' | 'none';
  promotionalEmail: 'email' | 'none';
  termsAcceptedAtIso: string;
}

// BookingRecord에 추가:
authProvider?: 'google' | 'apple' | 'email_otp';
authUid?: string;
notificationPrefs: BookingNotificationPrefs;
```

### 5.2 활용 및 노출 범위

- **서버 저장**: `handleConfirmBooking`에서 `notificationPrefs` 유효성 검사 후 Firestore `bookings` 문서에 저장 (`appointmentReminder` 기본 `'email'`, `promotionalEmail` 기본 `'none'`).
- **관리자 캘린더 (`AdminRoomCalendar.tsx`)**: 예약 상세 모달/사이드패널에 `Reminder: Email/Text/None` · `Promo: Email/None` 배지 표시.
- **Phase 2 SMS 연동**: 추후 Twilio A2P 10DLC 승인 완료 시 `appointmentReminder === 'text'`인 예약만 24시간 전 리마인더 SMS 발송 대상으로 필터링.

---

## 6. 단계별 개발 일정 및 검증 게이트

| Phase | 작업 내용 | 선행 조건 | 예상 공수 |
| --- | --- | --- | --- |
| **Phase 1** | 데이터 모델·카탈로그 정비 (`booking.ts`, `booking-catalog.ts` 17종 GlossGenius 원문 설명 + `addonIds` + 2인 오버라이드 가격 + `booking-engine.ts` 서버 매칭 검증) | 확인 질문 #1~#4 확정 | 1.5일 |
| **Phase 2** | UI 개편 (`?branch=` 단일 매장 노출, Vagaro 스타일 접이식 카테고리 + 설명 + `Select` 버튼, `AddonSelectModal` + Confirm/Skip 후 즉시 Step 2 전환) | Phase 1 완료 | 2.0일 |
| **Phase 3** | Step 3 인증·수신 동의 (`firebase` 클라이언트 SDK, Google/Apple 로그인, 서버 `verifyIdToken` 검증, `Appointment Reminders` / `Promotional Emails` 저장 및 관리자 표시) | 확인 질문 #5~#6, Firebase/Apple 키 세팅 | 2.0일 |
| **Phase 4** | 듀얼 백엔드(`functions/src/index.ts`) 동기화, QA 테스트(`QA-35`~`QA-39`) 추가, `pnpm qa` + `pnpm build:firebase` + `pnpm deploy:staging` + 손은숙 부장님 2차 재테스트 | Phase 1~3 완료 | 1.0일 |

---

## 7. 리스크 및 구현 전 확인 필요 사항 (손은숙 부장님 확인 요청 6건)

1. **Body 2종(`Korean Aroma Body & Mind Unwind 60`, `K Bespoke Thermal Body Reset 60`)의 Add-on 범위**:
   - **메일 기준**: `Korean Shin Ki Chong` **1종**만 표시
   - **GlossGenius 실측 기준**: `Shin Ki Chong` + `Dewy Glow Facial` + `Aroma Glow Facial` **3종** 모두 노출
   - → 어느 기준(1종 vs 3종)으로 맞출지 확인 필요.
2. **Add-on 최대 선택 개수**:
   - GlossGenius 기준은 **Main 1개당 최대 1개(`Select up to one option`)**입니다. 동일하게 **1개 단일 선택**으로 구현할지, 복수 선택을 허용할지 확인 필요.
3. **2인 시술(`for Two`) Add-on 가격 및 룸/테라피스트 점유**:
   - GlossGenius에서는 `Luxury Head Spa for Two 90`, `K Signature Lift & Glow for Two 90`의 Add-on 가격이 2인 기준 **`+$180`**(+20분)로 설정되어 있습니다. 동일하게 `+$180`을 적용할지 확인 필요.
   - 또한 `180분 + 20분 = 200분(+15분 버퍼 = 215분)` 예약 시 현재 시스템은 **방 1개**를 점유합니다(Norwood는 총 1개 방). 운영상 문제없는지 확인 필요.
4. **Fort Lee / Norwood 지점 설명 및 한국어(KO) 번역**:
   - GlossGenius는 Manhattan 기준 영문 설명만 존재합니다. Fort Lee / Norwood 지점에도 동일한 설명을 적용할지, 그리고 상단 `KO` 토글 선택 시 한국어 번역을 함께 기입할지 확인 필요.
5. **Apple Developer 계정 및 키 발급 리드타임**:
   - `Sign in with Apple` 연동에는 유료 Apple Developer Program 계정의 Services ID와 `.p8` 키가 필요합니다. 계정 보유 여부 확인 및 키 발급이 지연될 경우 **Google 로그인 + 이메일 인증 선오픈 후 Apple 2차 추가** 전략 권장.
6. **소셜 로그인 완료 시 6자리 이메일 OTP 생략 여부**:
   - Google/Apple 로그인으로 본인 이메일이 이미 검증된 경우, 하단 `Your Details`에서 이름·이메일을 자동 채움하고 **6자리 이메일 코드 입력을 생략**(휴대폰 번호만 입력)해도 되는지 확인 필요.
