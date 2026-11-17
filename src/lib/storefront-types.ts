import type { ProductPublic, ProductSummary } from './contracts';
import type { ProductTypeName } from './product-display';

/** Kiểu dữ liệu trang website, dùng chung giữa Server Components và component giao diện. */
export type Highlight = { label: string; value: string };
export type ProductCardData = ProductSummary & { highlights: Highlight[] };
export type KnowledgeSection = { type: string; title: string; content: string; sourceUrl: string };
export type ProductPageData = { product: ProductPublic; productType: ProductTypeName; categoryName: string; knowledge: KnowledgeSection[] };
