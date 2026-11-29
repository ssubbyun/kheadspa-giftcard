---
name: kheadspa-seo
description: >-
  Use this skill when auditing, implementing, or optimizing Search Engine Optimization (SEO),
  Local SEO, bilingual EN/KO hreflang, JSON-LD structured data, metadata, sitemaps,
  robots.txt, or Core Web Vitals for K-headspa & wellness (main-site and gift card app).
---

# K-HeadSpa & Wellness SEO Skill

이 스킬은 **K-headspa & wellness** 프로젝트의 검색엔진 최적화(Google Search, Local Pack, AI Search)를 위한 맞춤형 작업 지침입니다.

## 프로젝트 구조 & SEO 범위

이 저장소는 두 개의 Next.js 앱으로 구성됩니다:

1. **메인 브랜드 사이트 (`main-site/`)** — `https://kheadspawellness.com`
   - 다국어 라우트: `/en/`, `/ko/` 및 지점별 페이지 (`/en/locations/manhattan/`, `/en/locations/norwood/`, `/en/locations/fort-lee/`, `/ko/locations/...`)
   - 핵심 파일:
     - `main-site/src/app/layout.tsx` (`metadataBase`, `robots`)
     - `main-site/src/app/[locale]/page.tsx` (홈 메타데이터, `hreflang`, `getHomepageJsonLd`)
     - `main-site/src/app/[locale]/locations/[slug]/page.tsx` (지점별 `LocalBusiness` JSON-LD, `canonical`, `hreflang`)
     - `main-site/src/data/site-data.ts` (카피, 지점 정보, JSON-LD 생성기)
     - `main-site/public/robots.txt`, `main-site/public/sitemap.xml`
2. **기프트카드 & 예약 앱 (루트 `src/app/`)** — `https://kheadspa-giftcard.web.app` (또는 연결 서브도메인)
   - 핵심 파일:
     - `src/app/layout.tsx` (전역 `Metadata`)
     - `src/app/page.tsx` (현재 `'use client'` 기반 — SEO 노출 시 서버 컴포넌트 래핑/정적 텍스트 고려)
     - `src/app/book/` (예약 리다이렉트/진입점)

## 3개 오프라인 지점 (NAP 일관성 기준)

모든 메타데이터, JSON-LD, Google Business Profile, 외부 디렉토리의 **상호·주소(NAP)**는 아래 기준과 100% 일치해야 합니다:

- **Manhattan Flagship**: `Suite 16 & 25, 94 Gansevoort Street, New York, NY 10014`
- **Norwood Studio**: `521 Livingston Street #14, Norwood, NJ 07648`
- **Fort Lee Studio**: `2175 Lemoine Avenue #103, Fort Lee, NJ 07024`

## SEO 점검 및 수정 워크플로우

### 1단계: 기술적 SEO 감사 (Technical Audit)
코드 변경 전 아래 항목을 먼저 확인하세요. 상세 기준은 [seo-checklist.md](./references/seo-checklist.md)를 참고합니다:

1. **크롤링 & 색인 (`robots.txt`, `sitemap.xml`, `robots` 메타)**
   - 신규 페이지/지점 추가 시 `main-site/public/sitemap.xml`에 `/en/`과 `/ko/` URL이 모두 반영되었는지 확인.
   - 스테이징 환경(`staging`)은 검색엔진에 색인되지 않도록 주의.
2. **메타데이터 & 다국어 `hreflang`**
   - 모든 공개 페이지에 고유한 `title` (50~60자 권장)과 `description` (120~155자 권장) 제공.
   - `alternates.canonical` 및 `alternates.languages` (`en`, `ko`, `x-default`)가 자기 자신과 상대 언어를 정확히 가리키는지 확인.
3. **구조화 데이터 (JSON-LD)**
   - 홈: `Organization` / `HealthAndBeautyBusiness` + 3개 지점 연결.
   - 지점 페이지: `HealthAndBeautyBusiness` / `DaySpa` 스키마(`name`, `address`, `telephone`, `openingHoursSpecification`, `geo`, `url`, `sameAs`, `priceRange`).
   - FAQ 섹션이 있는 경우 `FAQPage` 스키마 검토.
4. **기프트카드 앱 (`src/app/`) SEO 보강 시**
   - `src/app/layout.tsx`에 `metadataBase`, `robots`, `alternates.canonical` 설정.
   - 루트 `public/robots.txt` 및 `public/sitemap.xml` 필요 여부 확인.
   - 메인 사이트와 기프트카드 앱 간 상호 내부 링크(`rel="noopener"` 등 불필요한 차단 없이) 연결 유지.

### 2단계: 타겟 키워드 & 온페이지 최적화
- **영어 핵심 키워드**:
  - `Korean head spa Manhattan` / `head spa Meatpacking District` / `scalp treatment NYC`
  - `Korean head spa Fort Lee` / `head spa Bergen County NJ` / `head spa Norwood NJ`
  - `head spa gift card NYC` / `Korean scalp spa gift card`
- **한국어 핵심 키워드**:
  - `뉴욕 헤드스파`, `맨해튼 두피관리`, `포트리 헤드스파`, `노우드 헤드스파`, `뉴저지 두피 케어`, `헤드스파 기프트카드`
- **원칙**:
  - 페이지당 `<h1>`은 1개만 사용하고, 핵심 지역 + 서비스 키워드를 자연스럽게 포함.
  - 이미지에는 설명적인 `alt` 텍스트 작성, `next/image` 또는 최적화된 포맷(WebP/AVIF) 사용.
  - 기존 사용자 경험을 해치는 키워드 스터핑(과도한 반복) 금지.

### 3단계: 안전 규칙 & 검증 게이트
SEO 관련 코드를 수정할 때도 저장소의 안전 규칙을 반드시 준수합니다:
- 루트 기프트카드 앱(`src/**`) 수정 시:
  - `.agents/memory/known-pitfalls.md` 및 `.agents/memory/system-invariants.json` 확인.
  - `pnpm qa` 및 `pnpm build:firebase` 통과 필수.
- 메인 사이트(`main-site/**`) 수정 시:
  - `pnpm build:main` (정적 export/빌드) 및 생성된 HTML 내 `<title>`, `canonical`, `hreflang`, `application/ld+json` 출력 확인.
  - 변경 후 `main-site/public/sitemap.xml` 및 `robots.txt` 정합성 확인.

## Reference Materials
- K-HeadSpa SEO 상세 체크리스트: [seo-checklist.md](./references/seo-checklist.md)
