# K-headspa & wellness 공식 웹사이트 (`main-site`)

`https://kheadspawellness.com`을 클린 Next.js 16 정적 Export(`output: 'export'`)로 분리 구축한 프로젝트입니다.
기존 기프트 카드 앱(`../`, `gift.kheadspawellness.com`)과 동일한 Firebase 프로젝트에 **Firebase Hosting Multi-Site** 방식으로 함께 호스팅됩니다.

---

## 1. 주요 연동 및 구성

- **기프트 카드 링크 연결**: 히어로 `GIFT CARDS`/`기프트 카드`, 상단 헤더 네비게이션, 모바일 메뉴 드로어, 푸터 링크 모두 **`https://gift.kheadspawellness.com`** 으로 연결됩니다.
- **기존 외부 기능 100% 유지**:
  - GlossGenius 지점별 예약 링크 3종 (Manhattan / Norwood / Fort Lee)
  - Google Maps 길찾기 및 모달 내 지연 로딩(`lazy`) 지도 `<iframe>` 3종
  - 전화(`tel:+15513054770`), 사전 작성 이메일 문의(`mailto:kheadspawellness@gmail.com?...`), 인스타그램(`@kheadspawellness`), Schema.org JSON-LD
- **Firebase Multi-Site 매핑**:
  - **Staging**: `kheadspa-giftcard-staging` 프로젝트 → `kheadspa-main-web-staging` (`https://kheadspa-main-web-staging.web.app`)
  - **Production**: `kheadspa-giftcard` 프로젝트 → `kheadspa-main-web` (`https://kheadspa-main-web.web.app`)

---

## 2. 로컬 실행 및 배포 명령어

루트 기프트 카드 앱의 `pnpm` 워크스페이스와 락파일 오염을 막기 위해 의존성 설치 시 `--ignore-workspace`를 사용합니다.

```bash
# 의존성 설치 (최초 1회)
pnpm --dir main-site install --ignore-workspace

# 로컬 개발 서버 (http://localhost:3100)
pnpm --dir main-site run dev

# 정적 빌드 (out/ 생성)
pnpm --dir main-site run build

# 스테이징 프리뷰 배포 (https://kheadspa-main-web-staging.web.app)
pnpm --dir main-site run deploy:staging

# 실운영 프로덕션 배포 (https://kheadspa-main-web.web.app / kheadspawellness.com)
pnpm --dir main-site run deploy:prod
```

루트 폴더(`c:\project\HeadSpa`)에서는 단축 스크립트로도 바로 실행할 수 있습니다:
- 개발 서버: `pnpm dev:main`
- 정적 빌드: `pnpm build:main`
- 스테이징 배포: `pnpm deploy:main:staging`
- 실운영 프로덕션 배포: `pnpm deploy:main:prod`

---

## 3. `kheadspawellness.com` 무중단 도메인 전환 (Zero-Downtime Cutover) 절차

1. **Cloudflare DNS 백업**: 전환 전 Cloudflare 대시보드에서 현재 DNS 레코드(`@`, `www`, `MX`, `TXT`, `CNAME` 등)를 내보내기(Export)해 백업합니다.
2. **기프트 카드 서버 실운영 배포**: 루트 프로젝트(`../`)에서 [ENVIRONMENT_GUIDE.md](../ENVIRONMENT_GUIDE.md)에 따라 실결제 Stripe/PIN/알림 키를 설정한 뒤 `pnpm deploy:prod`를 실행하고, `gift.kheadspawellness.com` 커스텀 도메인 SSL을 먼저 활성화합니다.
3. **공식 홈페이지 실운영 빌드 배포**: `main-site/`에서 아래 명령어로 `kheadspa-main-web`에 배포합니다.
   ```bash
   pnpm --dir main-site run deploy:prod
   ```
4. **Firebase 커스텀 도메인 연결**:
   - Firebase Console → **`kheadspa-giftcard`** 프로젝트 → **Hosting** → **`kheadspa-main-web`** 사이트 선택 → **Add custom domain**
   - `kheadspawellness.com` 및 `www.kheadspawellness.com` 등록 후 안내되는 소유권 확인 `TXT` 및 `A` 레코드 값을 복사합니다.
5. **Cloudflare DNS 전환 (다운타임 0초)**:
   - Cloudflare DNS에서 `@`(`kheadspawellness.com`) 및 `www` 레코드만 Firebase가 발급한 `A`/`TXT` 값으로 교체합니다.
   - Firebase SSL 인증서 자동 발급 시 검증 장애가 없도록 전환 직후에는 프록시 상태를 **DNS only (회색 구름)** 으로 설정하는 것을 권장합니다. (기존 `MX`, SPF/DKIM `TXT`, `gift` 레코드는 그대로 유지)
6. **최종 점검**: `https://kheadspawellness.com` 접속 시 `/en/` 308 리다이렉트, 한/영 전환, 다크/라이트 테마, 3개 지점 예약 링크, `gift.kheadspawellness.com` 이동이 정상 동작하는지 확인합니다.
