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
| `QA-47` | 땡스기빙 스페셜 프로모션 정정 문구 ($330 기준 · `Free Korean Aroma Glow Facial ($100)` 통일) | 상단 배너(EN·KO, PC·모바일 부제 동시 노출), `1. Select Stored Value` 소제목/안내박스($330 기준 · `Free Korean Aroma Glow Facial ($100)` · `20% OFF + Gift`), 구형 `$100 Glow Facial`/`FREE $100 FACIAL`/`$136`/`$300` 미노출, 모바일 KO 주문 요약 간격(`gap-3`·`whitespace-nowrap`), `$200/$500` `+ Free Facial` 및 주문 요약 `Special Gift` 행 제거 검증 | 배너·폼 3곳 `Free Korean Aroma Glow Facial ($100)` 통일, 모바일 KO 간격 보정, 레거시 약칭·`$136`/`$300` 및 특전 행 미노출 확인 |
| `QA-48` | Twilio SMS 연동 (Gift + Booking, A2P 예외 방어, 환경별 배포 범위) | `notifications.ts` `sendTwilioSms`/`isTwilioConfigured`, `booking-engine.ts` 확정/취소 SMS 연동, Twilio A2P 비차단 에러 핸들링, 비추적 시크릿 보호 검증 | SMS 연동 및 시크릿 비노출 보안 100% 일치 |
| `QA-49` | AdminRoomCalendar 인테이크 문진/전자서명 열람 UI & 관리자 계정 제한(`kheadspawellness@gmail.com`) | `AdminRoomCalendar.tsx` 10개 문항 문진 답변/전자 서명 모달 열람, `StaffTerminal.tsx` Google 인증 연동 및 `kheadspawellness@gmail.com` 공식 계정 제한, `booking-config.ts`/`auth.ts`/`functions` 이중 백엔드 이메일 화이트리스트 검증 | 문진/서명 열람 모달 및 관리자 계정 제한 100% 일치 |
| `QA-75` | `Free Korean Aroma Glow Facial ($100)` 통일·Option-A 잔존 차단 & Express Checkout `wallets` 재유입 금지·동적 제목·중복 월렛 숨김 | `PromotionBanner`/`GiftCardForm`의 `Free Korean Aroma Glow Facial ($100)` 통일 및 Option-A 잔존 차단, `ExpressCheckoutElement` deprecated `wallets:` 금지(`link:'never'` 보호), `availableExpressLabels` 기반 동적 제목, 하단 `PaymentElement` `applePay/googlePay/link:'never'` 중복 숨김, Apple Pay 도메인 검증 파일 확인 | 통일 문구 적용 및 Option-A 잔존 0건, deprecated `wallets` 재유입 차단, 동적 제목 및 중복 월렛 숨김 100% 일치 |
| `QA-77` | 맨해튼 당일 예약 최소 3시간 이후 허용 (포트리·노우드 차단 유지) 런타임 경계 검증 | 맨해튼 토요일 영업일 10:00:00 AM ET(780=1:00 PM 허용, 765=12:45 PM 미노출·차단), 10:00:01 AM ET(780=1:00 PM 미노출·차단, 795=1:15 PM 허용), 14:01 PM ET(잔여 슬롯 0건·차단), 일요일 휴무(`BRANCH_CLOSED_DAY`), 포트리·노우드 `SAME_DAY_BOOKING_BLOCKED` 유지, 어드민 워크인(`allowSameDay: true`) 허용 | 프론트/백엔드 동일 기준 일치, 3시간 미만·지난 슬롯 미노출 및 생성 차단, 포트리·노우드 당일 차단 유지 |
| `QA-78` | 맨해튼 당일 3시간 정책 Step 2 UI 및 `create-payment-intent` `startMin` 전달 정합 | `booking-catalog.ts`, `BookingClient.tsx`(`same-day-lead-notice`, `same-day-no-slots-notice`, `SAME_DAY_LEAD_TIME_REQUIRED`), `BookingPaymentStep.tsx`(`startMin` 전달) 정적 검증 | UI 안내·슬롯 제어·결제 준비 API 간 100% 정합 |
| `QA-79` | 기프트카드 상단 헤더 공식 홈페이지(`https://kheadspawellness.com`) 이동 링크 및 모바일/데스크톱 오버플로 방어 | `Header.tsx` 브랜드 로고(`header-home-logo`) 및 데스크톱 버튼(`header-home-link`)의 `OFFICIAL_HOME_URL` 연결, 모바일 `← Main Site` / `← 공식 홈페이지` 서브라벨, `overflow-x-clip`/`min-w-0`/`truncate` 정적 검증 | 390px·1440px 전 구간 겹침/줄바꿈 깨짐 없이 공식 홈페이지 복귀 동선 제공 |
