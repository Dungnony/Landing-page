/**
 * Dữ liệu có cấu trúc (schema.org). Chỉ đưa thông tin có thật từ bản ghi đã xuất bản:
 * không có đánh giá, số lượng bán hay giá (giá hiện hành thay đổi và lấy ở client).
 * Escape "<" để chuỗi trong dữ liệu không thể đóng thẻ script.
 */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
