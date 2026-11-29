# K-HeadSpa Gift Card Test Matrix

신규 기능 개발 또는 버그 수정 시 아래 매트릭스를 기준으로 테스트 케이스 누락 여부를 점검합니다.

| ID | 영역 | 시나리오명 | 기대 결과 |
| :--- | :--- | :--- | :--- |
| `QA-01` | 프로모션 계산 | 활성 프로모션(20% OFF) 금액 산출 (`$200`, `$150`, `$99`) | `chargeAmount`가 정확히 80% 금액으로 소수점 2자리 반올림 산출 |
| `QA-02` | 1D 바코드 | `CODE128B` SVG 및 Base64 Data URL 생성 및 비ASCII 차단 | `<svg>` 및 `data:image/svg+xml;base64,` 유효 생성, 한글 등 비ASCII 입력 시 예외 발생 |
| `QA-03` | 코드 정규화 | 소문자, 하이픈 생략 16자리, `?card=` URL 입력 정규화 | 모두 표준 `KSPA-XXXX-XXXX-XXXX` 형식으로 통일 |
| `QA-04` | 전화번호 정규화 | 미국 10자리, `1`+10자리, 국제 `+82...`, 빈 문자열 | `+1XXXXXXXXXX`, `+82...`, `undefined`로 정확히 변환 |
| `QA-05` | 카드 테마 | 8종 카드 테마 조회 및 미등록 ID 폴백 | `CARD_DESIGNS` 8종 확인 및 알 수 없는 ID 시 `signature-gold` 폴백 |
| `QA-06` | 카드 발급 | `issueGiftCard` 정상 발급 및 무제한 유효기간 검증 | 코드 `KSPA-...`, `expiresAt: null`, QR URL, 1D 바코드 생성 |
| `QA-07` | 결제 재사용 방지 | 동일 `stripePaymentIntentId`로 2회 발급 시도 | 두 번째 호출에서 중복 발급 차단 예외 발생 |
| `QA-08` | 분할 차감 | 하이픈 없는 코드로 조회 후 `$150` 차감 (`$200` 원금) | `currentBalance === 50`, `status === 'ACTIVE'`, 이력 2건 기록 |
| `QA-09` | 잔액 초과 차감 | 잔액 `$50` 카드에서 `$60` 차감 요청 | `success === false`, 잔액 `$50` 그대로 보존 |
| `QA-10` | 비정상 금액 차감 | `$0` 또는 `-$50` 차감 시도 | `success === false` 거부 및 잔액 불변 |
| `QA-11` | 잔액 소진 | 남은 `$50` 전액 차감 및 이후 추가 `$1` 차감 시도 | 상태 `EXHAUSTED` 전환, 이후 추가 차감 차단 |
| `QA-12` | 무제한 유효기간 검증 | 레거시 과거 `expiresAt` 카드 조회·차감 허용 및 `CANCELLED` 상태 차단 | `expiresAt: null` & `ACTIVE` 복구, `$10` 차감 성공(`$90`), `CANCELLED` 상태 차감 거부 |
| `QA-13` | 직원 PIN 인증 | PIN 미설정, 헤더 누락, 오답 PIN, 정답 PIN(`x-staff-pin` / `Bearer`) | 미설정/누락/오답 시 `authorized: false`, 정답 시 `true` |
| `QA-14` | 무키 알림 안전성 | Resend/Twilio 키 빈 상태에서 즉시 발송 호출 | 예외 없이 `deliveryStatus === 'SKIPPED_NO_CREDENTIALS'` 반환 |
| `QA-15` | 예약 발송 | 미래 날짜(`2099-12-31`) 지정 발급 및 스케줄 조회 | `PENDING_SCHEDULED` 저장, `'2026-11-01'` 조회 미포함 / `'2099-12-31'` 조회 포함 |
| `QA-16` | PII 마스킹 감사 | 공개 조회 API(`check/route.ts` & `functions/src/index.ts`) 응답 구조 점검 | `system-invariants.json`의 금지된 PII 키 미노출 확인 |
| `QA-17` | 이중 백엔드 정합성 | 필수 6개 API 라우트 양쪽 존재 및 `no-store` 헤더 검사 | Next.js API 및 `functions/src/index.ts` 모두 경로 및 `no-store` 보유 |
| `QA-18` | 프리렌더 & 실결제 | 클라이언트 `useMemo(..., new Date)` 금지 및 Stripe `pk_live_` 허용 검사 | 위험 패턴 0건, `pk_test_` + `pk_live_` 지원 확인 |
| `QA-19` | 센트 정밀도 차감 | `0.004`, `10.999`, `NaN`, `Infinity` 차감 요청 | 모두 `success === false` 차단 및 잔액 `$100.00` 불변 |
| `QA-20` | 프로모션 동기화 | `page.tsx`, `GiftCardHero`, `GiftCardForm` 동적 프로모션 연동 | 하드코딩 `const discountRate = 20` 제거, `/api/promotions` 및 `intentData.chargeAmount` 동기화 |
| `QA-21` | 재발송 연락처 검증 | `validateResendContacts` 잘못된 이메일/전화번호 입력 검증 | 잘못된 형식 거부(`valid: false`), 빈 값 유지 허용, 정상 값 E.164 변환 |
| `QA-22` | 금액 상한 & 선물 수신자 | `create-payment-intent` & `issue` 양쪽 백엔드 `$20~$2,000` 및 `recipientEmail` 검증 | `isValidDollarCents(amount, 20, 2000)` 및 `isValidEmail` 양쪽 동기화 |
| `QA-23` | 전체 ESLint 게이트 | `pnpm lint` 실행 (`src/` 및 `functions/src/`) | ESLint 에러 및 경고 0건 (Exit Code 0) |
| `QA-24` | Stitch UI 토큰 & 안전성 | `globals.css` `--stitch-*` 토큰, `buy-section` 앵커 및 외부 CDN 스크립트 누출 점검 | 토큰·앵커 존재, `cdn.tailwindcss.com` 및 Stitch 목업 URL 누출 0건 |
| `QA-25` | 무제한 유효기간 전수 검사 | `src/` 및 `functions/src/` 내 `2년`/`2-Year` 문구 및 `new Date(...expiresAt)` 점검 | 잔존 2년 만료 문구 및 `new Date(null)` 위험 호출 0건 |
| `QA-26` | 데모 시뮬레이션 & 자동 잠금 | `pi_demo_` HMAC 서명 검증, 금액 위변조 차단, 실키(`sk_live_`) 또는 `production` 환경에서 자동 비활성화 | 스테이징 서명 통과, `APP_ENV=production`·위변조·실키 설정 시 `false`/거부 |
| `QA-27` | 환경 분리 & `TEST-` 접두어 | `staging` 시 `TEST-` 발급 및 `KSPA-` ↔ `TEST-` 교차 조회·차감 차단 검증 | `staging`은 `TEST-` 생성 + `KSPA-` 차단, `production`은 `TEST-` 조회·차감 차단 |
| `QA-28` | 지점 실주소 동기화 | `page.tsx` 및 `Footer.tsx` 3개 지점 주소(`94 Gansevoort St` 등) 실사이트 동기화 검증 | 라이브 주소 3건 포함, 구 placeholder 주소(`820 Washington St` 등) 0건 |
| `QA-29` | 메인 사이트 6대 이슈 회귀 검증 | `main-site/` 포트리 11개 실메뉴 일치(`Wet Head Spa`/`Ask for price` 0건), Sticky 스위처 불투명 배경 & `data-stuck`, `#services`/`#contact` `scroll-margin-top`, 브랜드 커스텀 `404.html`, `1 treatment`/`50분`/`EllaB`/2인 180분 문구 정비, TikTok·YouTube 노출 검증 | 포트리 11개 & 0문의, 스티키·앵커 CSS, 커스텀 404, 문구 및 SNS 3채널 모두 통과 |
| `QA-30` | 유틸리티 바 무한 팽창 차단 & 전 지점·기프트카드 메뉴 통일 | `SiteHeader` `--k-measured-*` 오프셋 분리(자기증폭 차단), 홈=지점 시술 수 일치(맨해튼 17·노우드 16·포트리 11, `Ask for price` 0건), 기프트카드 앱 실메뉴명 동기화 검증 | 루프 유발 `setProperty` 0건, 3지점 메뉴 수 100% 일치, 목업 시술명 0건 |
| `QA-31` | 스테이징 데모 공존·지점 검증·금액 포맷·PIN 레이트리밋 | `sk_test_`+`ALLOW_DEMO_CHECKOUT=true` 스테이징 데모 허용(`sk_live_`/운영은 차단), `"Atlantis"` 지점 차감 차단, `formatUsd(1600.8)`, IP당 PIN 5회 실패 시 `429` 잠금 검증 | 스테이징 데모+테스트 Stripe 공존, 불허 지점 거부, 429 차단 |
| `QA-32` | 모바일 헤더·결제 US 기본국·이중 백엔드 POS/위치 정합성 | `Header.tsx` 모바일 오버플로 방어(`overflow-x-clip`/`min-w-0`/`truncate`), `PaymentElement` `country: 'US'`, 양쪽 백엔드 `pos=1` PIN 검증·`isAllowedLocation` 400·`Retry-After` 429 동기화 검증 | 모바일 헤더 오버플로 방어 및 이중 백엔드 보안 100% 일치 |
| `QA-33` | 2차 QA Minor 정합 (로케일·단복수·상한 프리뷰·이메일 전용 문구·POS 마스킹) | `localizeTxSummary` `'매장 시술 차감'`→`EN`, `formatTxTimestamp`/`formatRecordCount`(`1 record`), `redeem` 양쪽 백엔드 `recipientMaskedName`, 커스텀 상한 `setAmount(0)` 및 정적 `Email & SMS` 제거 검증 | 영/한 UI 일관성, 상·하한 동일 방어, POS 마스킹 통일 |
| `QA-46` | `/book` 스튜디오 픽커 모달 & 땡스기빙 기본 에디션 및 아트워크 | `/book` 단독 진입 시 지점 선택 모달 자동 표시, 지점 단독 잠금(`?branch=`), 기본 에디션 `thanksgiving` 및 보태니컬 아트워크 검증 | `/book` 모달 및 땡스기빙 기본 선택 일치 |
| `QA-47` | 블랙 프라이데이 스페셜 프로모션 문구 ($330 기준 · Pay $160, Get $330 in Spa Care) | 상단 배너(`BLACK FRIDAY SPECIAL` / `Black Friday Special`, EN·KO, PC·모바일 부제 동시 노출), `1. Select Stored Value` 및 주문 요약 프로모션 명칭(`Black Friday Special`), 바우처 특전 배너, `"Happy Thanksgiving"` 시즌 카드 디자인 유지 검증 | 블랙 프라이데이 문구 100% 일치, 기존 Thanksgiving 프로모션 문구 미노출 및 Happy Thanksgiving 디자인 유지 확인 |
| `QA-48` | Twilio SMS 연동 (Gift + Booking, A2P 예외 방어, 환경별 배포 범위) | `notifications.ts` `sendTwilioSms`/`isTwilioConfigured`, `booking-engine.ts` 확정/취소 SMS 연동, Twilio A2P 비차단 에러 핸들링, 비추적 시크릿 보호 검증 | SMS 연동 및 시크릿 비노출 보안 100% 일치 |
| `QA-49` | AdminRoomCalendar 인테이크 문진/전자서명 열람 UI & 관리자 계정 제한(`kheadspawellness@gmail.com`) | `AdminRoomCalendar.tsx` 10개 문항 문진 답변/전자 서명 모달 열람, `StaffTerminal.tsx` Google 인증 연동 및 `kheadspawellness@gmail.com` 공식 계정 제한, `booking-config.ts`/`auth.ts`/`functions` 이중 백엔드 이메일 화이트리스트 검증 | 문진/서명 열람 모달 및 관리자 계정 제한 100% 일치 |
| `QA-55` | 맨해튼 룸별 정규 영업시간 (Room 1 연중무휴 월–토 10–18 / 일 13–19, Room 2 화·금·토 10–18) & 2인 시술 요일 제한 | `booking-catalog.ts`의 `roomWeeklyHours` 및 `booking-engine.ts` 일요일·단일룸 요일 1인 예약 허용 / 2인(`for Two`) 차단 검증 | 일/월/수/목 1룸 오픈 및 2인 예약 차단, 화/금/토 2룸 오픈 일치 |
| `QA-56` | `AdminRoomCalendar` 룸별 주간 설정 UI 및 `main-site` 맨해튼 운영시간·JSON-LD 동기화 | `AdminRoomCalendar.tsx`, `main-site/src/data/site-data.ts`, `main-site/src/data/extracted-data.json` 정적 검증 | 룸별 UI 토큰 및 `10:00–18:00` / 일 `13:00–19:00` 반영 확인 |
| `QA-66` | Phase 1 `/admin` RBAC & 부트스트랩 | 미인증 `401`, 오답 PIN 5회 후 `429`, `HQ_ADMIN` 전체 탭·`pinHash` 비노출·PII 마스킹, `TECHNICIAN` 제한 탭·`?tab=hq` `403`, `FRONT_DESK` 허용 탭 및 PII 열람 검증 | 역할별 탭·지점·PII 격리 및 레이트리밋 100% 통과 |
| `QA-67` | Phase 1 빠른 작업자 PIN 전환 | `/api/admin/pin/verify` 동일 지점 PIN 전환 `200`, 타 지점 직원 PIN `403 FORBIDDEN_LOCATION`, 반복 오답 `429` 검증 | 지점 격리 및 `pinHash` 비노출 100% 통과 |
| `QA-68` | Phase 1 `/admin` 이중 백엔드·배포 정합성 | `bootstrap`/`pin/verify` Next↔Functions 동기화, `no-store`, `timingSafeEqual`, `admin.html` 내보내기, `noindex`, `AdminShell.tsx` 프리렌더/React 19 안전성 검증 | 정적 불변 조건 및 보안 가드 100% 통과 |
| `QA-69` | 통합 RBAC 인증 (`verifyStaffPinHeadersWithRbac`) | `FRONT_DESK`(POS·판매내역·본인지점 캘린더 허용, 타지점 `403`), `TECHNICIAN`(캘린더 조회만 허용, 쓰기 `403 FORBIDDEN_ROLE`, POS/판매내역 `403 FORBIDDEN_TAB`), `HQ_ADMIN`·레거시 PIN·비허용 이메일 `401` 검증 | 역할·지점·쓰기 권한 경계 100% 통과 |
| `QA-70` | 기존 5개 API RBAC 통합 및 세션 PIN 보존 | `check`/`redeem`/`resend`/`sales`/`bookings/admin` 양쪽 백엔드 통합 RBAC 연결 및 `AdminShell.tsx` `if (!counterPin)` 가드 정적 검증 | 이중 백엔드 동기화 및 세션 PIN 보존 100% 통과 |
| `QA-71` | 비대칭 룸별 주간 영업시간(Asymmetric Room Weekly Hours), 슬롯/이동 단위 검증 및 Date Override 우선순위 | `handleAdminBookings(weekly_schedule, roomWeeklyHours)`로 수요일 R1(10–18)·R2(12–16) 설정 후 시간대별 1룸/2룸 가용성, 룸 이동 차단 및 일요일 Date Override 우선 적용 검증 | 슬롯·예약·룸이동·예외일 우선순위 모두 통과 |
| `QA-72` | Phase 2 CRM & 두피 SOAP 차트 | `privatePii/contact` 격리 저장, `TECHNICIAN`/`HQ_ADMIN` PII 마스킹 및 원문 검색 차단, 타지점 `403`, 테크니션 두피 SOAP 차트 작성(`201`) 검증 | 개인정보 격리·마스킹 및 차트 기록 100% 통과 |
| `QA-73` | Phase 2 통합 POS 주문 & NY/NJ 세금·할인 한도 | 맨해튼(NY 4.5%/8.88%) vs 포트리(NJ 0%/6.63%) 세금 분리 계산, `maxDiscountPct` 초과 시 `403 DISCOUNT_LIMIT_EXCEEDED`, `TECHNICIAN` `403 FORBIDDEN_TAB` 검증 | 주별 세금·할인 한도·역할 가드 100% 통과 |
| `QA-74` | Phase 2 3종 분할결제(Tap to Pay+현금+기프트카드) & 정합성 가드 | `TENDER_TOTAL_MISMATCH`(`400`), 센트 미만 소수점 차단, 변조 PI 차단, 기프트카드 잔액 원자적 차감 및 이중결제 `409 ORDER_ALREADY_PAID` 검증 | 분할결제 정합성·원자적 차감 100% 통과 |
| `QA-75` | Phase 2 겸용 Stripe Terminal (Wi-Fi 단말기 + Tap to Pay) & 운영 데모 차단 | 스테이징 리더 조회(`readers`), `pst_demo_` 토큰 발급, `card_terminal` PI 생성 및 `APP_ENV=production` 데모 차단 검증 | 단말기·Tap to Pay 백엔드 및 운영 차단 100% 통과 |
| `QA-76` | Phase 2 이중 백엔드 동기화 & React 19/Next 16 안전성 | 신규 CRM/POS/Terminal 8개 API의 Next.js↔Functions 동기화, `no-store` 헤더, `AdminShell` 패널 마운트 및 프리렌더 안전성 검증 | 정적 불변 조건 및 UI 통합 100% 통과 |
| `QA-77` | Capacitor Tap to Pay 브릿지 & 지점별 Terminal Location 매핑 | 모의 `@capacitor-community/stripe-terminal` SDK 라이프사이클, 운영 시뮬레이터 차단, `STRIPE_TERMINAL_LOCATION_*` (`tml_...`) 자동 해석 및 오형식 거부 | 라이프사이클·차단·매핑 모두 일치 |
| `QA-78` | `mobile-pos/` Capacitor 8 래퍼 격리·네이티브 권한 템플릿 정합성 | 루트 `tsconfig.json`/`eslint.config.mjs` 격리(`PITFALL-013`), `capacitor.config.ts`, iOS ProximityReader Entitlement, Android NFC 권한, SSR 안전 스냅샷 검증 | 정적 불변 조건 100% 통과 |
| `QA-79` | Tap to Pay 기본 비활성화 차단 & Wi-Fi 단말기 유지 검증 | `ENABLE_TAP_TO_PAY` 미설정 시 `connection-token`/`card_tap_to_pay` 인텐트·결제 `403 TAP_TO_PAY_DISABLED` 차단 및 `card_terminal`+`cash` `200 PAID` 정상 동작 검증 | 차단(403) 및 단말기(200) 모두 통과 |
| `QA-80` | 외부 POS 병행 기록(`external_pos`) · Wi-Fi 단말기 상태폴링/취소 · 미사용 탭 숨김 | `external_pos`+`giftcard`+`cash` 무Stripe 분할결제, `GET`/`DELETE` `payment-intent` 핸들러 및 이중 백엔드 동기화, `AdminShell` 미런칭 `franchise`/`hq` 탭 숨김 검증 | 정산·상태조회/취소·UI/이중백엔드 100% 통과 |
| `QA-81` | `/admin` 내 셀프 Wi-Fi 단말기 등록·삭제(`POST`/`DELETE /readers`) | 미인증 `401`, `TECHNICIAN` `403`, 타지점 `403`, 오형식 `400`, 정상 등록 `201`·해제 `200`, 운영 실키 미설정 차단, 모달 UI 및 이중 백엔드 동기화 검증 | 권한·등록·해제·UI/이중백엔드 100% 통과 |
