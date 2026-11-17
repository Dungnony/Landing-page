import type { ProductPublic, ProductSummary } from './contracts';
import type { ProductTypeName } from './product-display';

/** Kiểu dữ liệu trang website, dùng chung giữa Server Components và component giao diện. */
export type Highlight = { label: string; value: string };
export type ProductCardData = ProductSummary & { highlights: Highlight[] };
export type KnowledgeSection = { type: string; title: string; content: string; sourceUrl: string };
export type ProductPageData = { product: ProductPublic; productType: ProductTypeName; categoryName: string; knowledge: KnowledgeSection[] };

/** Một sản phẩm trên vòng trưng bày trang chủ (runway). */
export type RunwayItem = ProductCardData & { categoryName: string; categoryPath: string };
export type RunwayData = { items: RunwayItem[]; categories: { categoryKey: string; name: string; path: string; productCount: number }[] };
