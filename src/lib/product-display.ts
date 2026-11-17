/**
 * Cách hiển thị thuộc tính theo LOẠI sản phẩm. Dùng chung cho trang danh mục và trang chi tiết.
 * Thuộc tính được kiểm tra theo loại khi nhập (server/catalog/attributes.ts), nên Food không bao giờ có thông số chảo;
 * ở đây chỉ chọn thứ tự và các trường nổi bật cho từng loại.
 */
export type ProductTypeName = 'HOUSEWARE' | 'FOOD';

/** Thuộc tính nổi bật trên thẻ sản phẩm trong lưới danh mục. */
export const CARD_HIGHLIGHTS: Record<ProductTypeName, string[]> = {
  HOUSEWARE: ['material', 'size', 'stove_types'],
  FOOD: ['net_weight', 'flavor', 'product_form'],
};

/** Thứ tự thuộc tính trên trang chi tiết; thuộc tính khác xếp sau theo thứ tự nguồn. */
export const DETAIL_ORDER: Record<ProductTypeName, string[]> = {
  HOUSEWARE: ['product_line', 'material', 'base_construction', 'size', 'capacity', 'color', 'handle', 'stove_types', 'usage', 'care', 'warranty', 'brand_country', 'origin', 'manufacturing_place'],
  FOOD: ['product_form', 'net_weight', 'packaging', 'ingredients', 'ingredient_ratio', 'allergens', 'flavor', 'usage', 'storage', 'shelf_life', 'preservative_claim', 'warning', 'brand_country', 'origin', 'manufacturing_place', 'manufacturer', 'distributor'],
};

/** Tên gian hàng và đường dẫn trên website. Danh mục mới phải được thêm có chủ đích. */
export const STOREFRONTS = [
  { categoryKey: 'gia-dung', path: '/gia-dung', productType: 'HOUSEWARE' as const, tagline: 'Dụng cụ nhà bếp và đồ dùng gia đình' },
  { categoryKey: 'food', path: '/food', productType: 'FOOD' as const, tagline: 'Đặc sản, đồ ăn vặt và gia vị' },
] as const;

export type Storefront = (typeof STOREFRONTS)[number];

export const storefrontOf = (categoryKey: string): Storefront | undefined => STOREFRONTS.find((s) => s.categoryKey === categoryKey);

export function sortAttributes<T extends { key: string }>(type: ProductTypeName, attributes: T[]): T[] {
  const order = DETAIL_ORDER[type];
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  return [...attributes].sort((a, b) => rank(a.key) - rank(b.key));
}
