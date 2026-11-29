import type { PosTaxPolicy, RetailProductItem } from '@/types/admin';
import type { BranchId } from '@/types/booking';

export const POS_TAX_POLICIES_BY_BRANCH: Record<BranchId, PosTaxPolicy> = {
  manhattan: {
    branchId: 'manhattan',
    state: 'NY',
    taxRateServiceBps: 450,
    taxRateRetailBps: 888,
  },
  'fort-lee': {
    branchId: 'fort-lee',
    state: 'NJ',
    taxRateServiceBps: 0,
    taxRateRetailBps: 663,
  },
  norwood: {
    branchId: 'norwood',
    state: 'NJ',
    taxRateServiceBps: 0,
    taxRateRetailBps: 663,
  },
};

export const POS_RETAIL_PRODUCTS: RetailProductItem[] = [
  {
    id: 'retail-botanical-scalp-shampoo',
    sku: 'KHS-RT-101',
    nameEn: 'Botanical Amino Scalp Shampoo (300ml)',
    nameKo: '보태니컬 아미노 두피 샴푸 (300ml)',
    category: 'Scalp Care',
    priceCents: 4800,
    taxable: true,
    isActive: true,
  },
  {
    id: 'retail-root-revival-tonic',
    sku: 'KHS-RT-102',
    nameEn: 'Bio-Cellular Root Revival Tonic (120ml)',
    nameKo: '바이오 셀룰러 모근 리바이벌 토닉 (120ml)',
    category: 'Scalp Care',
    priceCents: 6500,
    taxable: true,
    isActive: true,
  },
  {
    id: 'retail-silky-repair-hair-mask',
    sku: 'KHS-RT-103',
    nameEn: 'Camellia Intensive Repair Hair Mask (250ml)',
    nameKo: '카멜리아 인텐시브 헤어 마스크 (250ml)',
    category: 'Hair Care',
    priceCents: 5400,
    taxable: true,
    isActive: true,
  },
  {
    id: 'retail-dewy-glass-skin-mist',
    sku: 'KHS-RT-201',
    nameEn: 'PDRN Glass Skin Hydrating Mist (100ml)',
    nameKo: 'PDRN 글래스 스킨 수분 미스트 (100ml)',
    category: 'K-Facial Care',
    priceCents: 5800,
    taxable: true,
    isActive: true,
  },
];
