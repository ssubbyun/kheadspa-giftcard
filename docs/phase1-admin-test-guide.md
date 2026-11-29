# K-HeadSpa Phase 1 `/admin` 플랫폼·RBAC·PIN 전환 테스트 가이드

- **작성일**: 2026-11-29
- **대상 단계**: [admin-platform-integration-plan.md](file:///c:/project/HeadSpa/docs/admin-platform-integration-plan.md) Phase 1
- **대상 경로**: `c:\project\HeadSpa` (로컬 URL `http://localhost:3000/admin`)

---

## 1. Phase 1 구현 범위 및 아키텍처 요약

Phase 1은 고객용 스토어프론트(`/`, `/book`)와 분리된 **`/admin` 관리자 전용 UI 모듈**과 **4단계 역할 기반 접근 제어(RBAC) + 빠른 카운터 PIN 전환 백엔드**를 구축하고, 기존 기프트카드 POS·판매 내역·5개 방 예약 캘린더를 `/admin` 안으로 통합한 단계입니다.

### 주요 구현 파일
- **도메인 타입 & RBAC 엔진**:
  - [src/types/admin.ts](file:///c:/project/HeadSpa/src/types/admin.ts)
  - [src/lib/rbac.ts](file:///c:/project/HeadSpa/src/lib/rbac.ts)
- **이중 백엔드 API (`Cache-Control: no-store`, `timingSafeEqual`, IP별 5회 실패 시 `429` 차단)**:
  - Next.js Route: [src/app/api/admin/bootstrap/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/bootstrap/route.ts) (`GET /api/admin/bootstrap`)
  - Next.js Route: [src/app/api/admin/pin/verify/route.ts](file:///c:/project/HeadSpa/src/app/api/admin/pin/verify/route.ts) (`POST /api/admin/pin/verify`)
  - Cloud Functions 미러: [functions/src/index.ts](file:///c:/project/HeadSpa/functions/src/index.ts)
- **`/admin` UI & 기존 컴포넌트 연동**:
  - [src/app/admin/layout.tsx](file:///c:/project/HeadSpa/src/app/admin/layout.tsx) (`robots: noindex, nofollow`)
  - [src/app/admin/page.tsx](file:///c:/project/HeadSpa/src/app/admin/page.tsx)
  - [src/components/admin/AdminShell.tsx](file:///c:/project/HeadSpa/src/components/admin/AdminShell.tsx)
  - [src/components/StaffTerminal.tsx](file:///c:/project/HeadSpa/src/components/StaffTerminal.tsx) (기존 `/` Staff 탭 하위 호환 + `/admin` 이동 링크 추가)
- **정적 내보내기 & Firebase Hosting 설정**:
  - [scripts/prepare-firebase-deploy.mjs](file:///c:/project/HeadSpa/scripts/prepare-firebase-deploy.mjs) (`.firebase-public/admin.html` 복사)
  - [firebase.json](file:///c:/project/HeadSpa/firebase.json) (`/admin/`, `/admin/index.html` → `/admin` 301 리다이렉트, `no-store` & `X-Robots-Tag: noindex, nofollow`)

---

## 2. 자체 점검(Self-Verification) 통과 결과

| 검증 게이트 | 실행 명령 | 결과 | 확인 내용 |
| --- | --- | --- | --- |
| **ESLint** | `pnpm lint` | **PASS (Exit 0)** | 경고/에러 0건 |
| **자동 QA 스위트** | `pnpm qa` | **PASS (69 / 69)** | 기존 `QA-01`~`QA-65` + 신규 `QA-66`~`QA-68` 전부 통과 (`QA-57` 시계 결정성 보완 포함) |
| **Firebase 빌드** | `pnpm build:firebase` | **PASS (Exit 0)** | `.firebase-public/admin.html`, `index.html`, `404.html`, `functions/lib/index.js` 정상 생성 |
| **수정 안전성 검증** | `pnpm qa:verify-fix --allowed ...` | **PASS (Exit 0)** | 허용 파일 범위, 듀얼 백엔드 동기화, `timingSafeEqual`, `no-store`, `functions/.env` 예약 접두어 점검 통과 |

---

## 3. 테스트 환경 실행 방법

### 3.1 로컬 개발 서버 실행 (UI + Next.js API 테스트)
```bash
cd c:\project\HeadSpa
pnpm dev
```
- 관리자 콘솔: `http://localhost:3000/admin`
- 기존 스토어프론트(기프트카드 & Staff 탭 하위 호환): `http://localhost:3000/?mode=staff`
- 기본 `STAFF_PORTAL_PIN`은 `.env.local` (또는 `.env.staging` / `.env.production`)의 설정 값을 사용합니다.

### 3.2 자동화 단위/정적 QA 실행
```bash
pnpm qa
```
- 결과 리포트: `.agents/reports/qa-report.md`, `.agents/reports/qa-report.json`

### 3.3 역할별 테스트 데이터 (`staff_memberships`) 안내
- Firestore `staff_memberships` 컬렉션에 활성 문서가 없으면 `src/lib/rbac.ts`가 기본 `HQ_ADMIN` 프로필(`kheadspawellness@gmail.com`) + `STAFF_PORTAL_PIN`으로 동작합니다.
- 다중 역할(`FRANCHISE_OWNER`, `FRONT_DESK`, `TECHNICIAN`) E2E 검증 시에는 스테이징 Firestore `staff_memberships` 컬렉션에 각 역할 문서를 등록하거나, 자동 테스트 `QA-66`·`QA-67`의 `setLocalStaffProfilesForTests` 시나리오를 참고하세요.

---

## 4. E2E 및 API 테스트 시나리오 (`TC-01` ~ `TC-10`, `QA-66` ~ `QA-69`)

### 자동 회귀 테스트 (완료/유지 검증 대상)
- **`QA-66` (RBAC & `/api/admin/bootstrap`)**: 미인증 `401`, 오답 PIN 5회 초과 시 `429`, `HQ_ADMIN` 전체 탭·`pinHash` 비노출·PII 마스킹, `TECHNICIAN` 제한 탭(`['clients','calendar']`)·`?tab=hq` `403`, `FRONT_DESK` PII 열람 허용 및 `hq` `403`.
- **`QA-67` (빠른 작업자 PIN 전환 `/api/admin/pin/verify`)**: 동일 지점 직원 PIN `200` + `actedByStaff` 반환, 타 지점 직원 PIN `403 FORBIDDEN_LOCATION`, 반복 오답 `429` 차단(인증 버킷과 독립 레이트리밋).
- **`QA-68` (이중 백엔드 & 배포 정합성)**: Next↔Functions 라우트·`no-store`·`timingSafeEqual`·`admin.html` 내보내기·`noindex`·React 19/Next 16 프리렌더 규칙.
- **`QA-69` (기존 POS·판매내역·예약 API RBAC 통합)**: `/api/gift-cards/*`·`/api/bookings/admin`이 `verifyStaffAuthWithRbac` / `verifyStaffPinHeadersWithRbac`로 통합되어 `FRONT_DESK`는 본인 지점·POS·판매내역 정상 접근 및 타 지점 예약 `403 FORBIDDEN_LOCATION`, `TECHNICIAN`은 캘린더 조회만 허용(`POST`/`PATCH`/`DELETE` `403 FORBIDDEN_ROLE`, `gift-cards`/`sales` `403 FORBIDDEN_TAB`), `AdminShell` PIN 전환 시 기존 세션 PIN 보존 검증.

### 수동/브라우저 E2E 테스트 체크리스트

| ID | 시나리오명 | 사전 조건 / 입력 | 기대 결과 (Pass 기준) |
| --- | --- | --- | --- |
| **`TC-01`** | 미인증 `/admin` 게이트 & 오답 차단 | 로그인 전 `http://localhost:3000/admin` 진입 → 잘못된 PIN(`0000`) 입력 후 `[data-testid="admin-login-btn"]` 클릭 | 로그인 화면만 노출(관리 탭 미노출), `[data-testid="admin-auth-error"]` 오류 표시, `GET /api/admin/bootstrap` `401` 반환 |
| **`TC-02`** | 5회 연속 PIN 실패 `429` 잠금 | 동일 IP에서 잘못된 PIN 5회 시도 후 6번째 시도 | 6번째 요청에서 HTTP `429` 및 `Retry-After` 헤더 반환, 대기 안내 메시지 노출 |
| **`TC-03`** | 정상 보안 PIN 로그인 (`HQ_ADMIN`) | `[data-testid="admin-pin-input"]`에 유효 PIN 입력 후 로그인 | `[data-testid="admin-workspace"]` 진입, 역할 배지(`[data-testid="admin-role-badge"]`)에 `HQ_ADMIN` 표시, 6개 탭(`calendar`, `gift-cards`, `sales`, `clients`, `franchise`, `hq`) 모두 노출 |
| **`TC-04`** | 역할별 탭 & PII 마스킹 격리 | `TECHNICIAN`(`3003`) 또는 `FRONT_DESK`(`2001` Manhattan) PIN으로 로그인 | • `TECHNICIAN`: `clients`, `calendar` 탭만 노출(`hq`, `franchise`, `sales` 미노출), `[data-testid="admin-pii-badge"]`가 `PII Masked / PII 마스킹` 표시, `?tab=hq`·`/api/gift-cards/sales` 호출 시 `403 FORBIDDEN_TAB`<br>• `FRONT_DESK`(`2001`): `PII Authorized / PII 열람 허용` 표시, `gift-cards`/`sales`/`calendar`(본인 지점) 정상 동작, 타 지점(`fort-lee`) 예약 조회 시 `403 FORBIDDEN_LOCATION` |
| **`TC-05`** | 빠른 작업자 PIN 전환 (정상 및 타 지점 차단) | 상단 `[data-testid="admin-open-pin-switcher"]` 클릭 → 모달(`[data-testid="admin-pin-switch-modal"]`)에서 지점 선택 + 직원 PIN 입력 후 전환 | • 소속 지점 일치 시: `200`, `[data-testid="admin-operator-badge"]` 이름이 전환된 직원으로 갱신되며 기존 세션 권한(`counterPin`)은 유지<br>• 타 지점 직원 PIN 입력 시: `403 FORBIDDEN_LOCATION` 및 오류 배너 표시 |
| **`TC-06`** | 기프트카드 POS 통합 동작 | `/admin` 내 `[data-testid="admin-nav-gift-cards"]` 탭 선택 → 테스트 카드 코드 조회 및 소액 차감 | `HQ_ADMIN` 및 `FRONT_DESK` 세션 모두 PIN 재입력 없이 카드 조회/차감 정상 동작, 마스킹된 수신자명 유지 |
| **`TC-07`** | 판매 내역 → POS 연동 | `[data-testid="admin-nav-sales"]` 탭에서 목록 조회 후 카드의 POS 연결 버튼 클릭 | `gift-cards` 탭으로 자동 전환되며 선택한 카드 코드가 입력란에 채워짐 |
| **`TC-08`** | 방별 예약 캘린더 통합 동작 | `[data-testid="admin-nav-calendar"]` 탭 선택(내부 예약 활성화 환경) | 기존 5개 방 예약 캘린더, Walk-in 예약, 영업시간/예외 스케줄 모달이 `/admin` 내부에서 정상 동작 (`FRONT_DESK`는 배정 지점으로 자동 스코프) |
| **`TC-09`** | `/` 기존 Staff 탭 하위 호환 | `http://localhost:3000/?mode=staff` 접속 | 기존 3개 서브탭(`staff-pos-tab`, `staff-sales-tab`, `staff-bookings-tab`) 정상 동작 + `[data-testid="open-full-admin-link"]` 클릭 시 `/admin`으로 이동 |
| **`TC-10`** | SEO `noindex`, `no-store`, 모바일 반응형 | `/admin` HTML 메타·응답 헤더 점검 및 모바일 뷰포트(390px) 확인 | `<meta name="robots" content="noindex, nofollow">` 존재, API 응답 `Cache-Control: no-store`, 모바일 화면에서 상단 바·사이드 메뉴 가로 넘침(`overflow`) 없음 |

---

## 5. 테스트 결과 회신 양식 (에이전트 보고용)

테스트 완료 후 아래 항목으로 결과를 회신해 주세요.
1. **환경**: 테스트 URL(로컬/스테이징) 및 커밋/브랜치
2. **케이스별 판정**: `TC-01` ~ `TC-10` 각 `PASS` / `FAIL` (실패 시 재현 절차, HTTP 상태코드, 콘솔/네트워크 오류, 스크린샷 첨부)
3. **회귀 여부**: 기존 고객 페이지(`/`, `/book`) 이상 유무
