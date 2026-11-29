# K-HeadSpa SEO Audit & Implementation Checklist

## 1. On-Page & Metadata Checklist
- [ ] `title` 태그: 페이지별 고유 제목, 브랜드명(`K-headspa & wellness`) 포함
- [ ] `meta description`: 클릭을 유도하는 구체적 설명(지점명, 주요 시술, 혜택 포함)
- [ ] `canonical`: 절대/상대 경로 일관성 유지 (`metadataBase` 기준)
- [ ] `hreflang`: `en`, `ko`, `x-default` 상호 참조 누락 없음
- [ ] Open Graph (`og:title`, `og:description`, `og:image`, `og:url`, `og:locale`) 및 Twitter Card 설정

## 2. Structured Data (JSON-LD) Checklist
- [ ] `HealthAndBeautyBusiness` / `DaySpa` 타입 사용
- [ ] 지점별 `PostalAddress` (`streetAddress`, `addressLocality`, `addressRegion`, `postalCode`, `addressCountry: "US"`) 정확히 기재
- [ ] `telephone`, `openingHoursSpecification`, `geo` (위도/경도), `url` 포함
- [ ] Google Rich Results Test에서 오류/경고 0건 확인

## 3. Local SEO & Off-Page Checklist (운영/비코드 영역)
- [ ] Google Search Console에 `https://kheadspawellness.com/sitemap.xml` 제출 및 색인 상태 점검
- [ ] Google Business Profile 3개 지점(Manhattan, Norwood, Fort Lee) 각각 등록 및 해당 지점 URL 연결
- [ ] Yelp, Instagram, 예약 플랫폼(GlossGenius 등)의 NAP(상호·주소·전화번호) 100% 일치
- [ ] 방문 고객 리뷰 확보 및 전 리뷰 답글 관리

## 4. Core Web Vitals & Technical Checklist
- [ ] 폰트 `preload` 및 `font-display: swap` 적용 확인
- [ ] LCP(Largest Contentful Paint) 이미지 우선 로딩(`priority` / `fetchPriority="high"`)
- [ ] CLS(Cumulative Layout Shift) 방지를 위한 이미지 크기(`width`/`height` 또는 aspect-ratio) 명시
- [ ] `pnpm build:main` 또는 `pnpm build:firebase` 빌드 에러 0건
