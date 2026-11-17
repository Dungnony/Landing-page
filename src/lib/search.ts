/**
 * Chuẩn hóa văn bản để tìm kiếm có/không dấu: bỏ dấu tiếng Việt, đ -> d, chữ thường,
 * chỉ giữ chữ cái Latin, chữ số và khoảng trắng.
 * "Muối Xuyên Tiêu" -> "muoi xuyen tieu"; "LỢN ĐEN" -> "lon den".
 * Ký tự đặc biệt (%, _, \) bị loại, nên không cần thoát ký tự khi dùng trong LIKE/contains.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
