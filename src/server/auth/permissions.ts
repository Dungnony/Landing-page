import type { StaffRole } from '@/generated/prisma/enums';

/**
 * Ma trận quyền. Nguồn sự thật duy nhất cho phân quyền quản trị (docs/ADMIN.md mục "Ma trận quyền").
 * Vai trò lấy từ StaffProfile trong database, KHÔNG lấy từ token hay metadata của người dùng.
 * Mọi route /api/admin/* gọi requireStaff(permission); service gọi lại authorize() và tự áp phạm vi dữ liệu
 * (ví dụ Support chỉ thấy lead được phân công cho mình).
 */
export const PERMISSIONS = {
  /** Vào khu quản trị, xem hồ sơ của chính mình. */
  'admin.access': ['ADMIN', 'EDITOR', 'SUPPORT'],
  /** Xem sản phẩm, danh mục, tri thức (kể cả bản nháp), nguồn và cờ dữ liệu. */
  'content.read': ['ADMIN', 'EDITOR'],
  /** Tạo và sửa bản nháp sản phẩm, tri thức; sửa danh mục chưa xuất bản; gắn cờ dữ liệu. */
  'content.write': ['ADMIN', 'EDITOR'],
  /** Duyệt bản nháp (DRAFT -> APPROVED). Người duyệt là nhân viên; AI không tự duyệt. */
  'content.approve': ['ADMIN'],
  /** Xuất bản phiên bản đã duyệt, xuất bản danh mục. */
  'content.publish': ['ADMIN'],
  /** Thu hồi: lưu trữ phiên bản, gỡ sản phẩm / danh mục / tri thức khỏi website và chatbot. */
  'content.archive': ['ADMIN'],
  /** Đóng cờ dữ liệu (cần ghi chú). Người đóng là người duyệt. */
  'issue.resolve': ['ADMIN'],
  /** Xem yêu cầu tư vấn. Support chỉ thấy yêu cầu được phân công cho mình (áp trong service). */
  'lead.read': ['ADMIN', 'SUPPORT'],
  /** Xem MỌI yêu cầu tư vấn (không giới hạn người phụ trách). */
  'lead.read_all': ['ADMIN'],
  /** Phân công / đổi người phụ trách. */
  'lead.assign': ['ADMIN'],
  /** Ẩn danh hóa yêu cầu theo yêu cầu của khách (xóa dữ liệu cá nhân). Không khôi phục được. */
  'lead.anonymize': ['ADMIN'],
  /** Đổi trạng thái, thêm ghi chú (Support: chỉ yêu cầu của mình). */
  'lead.update': ['ADMIN', 'SUPPORT'],
  /** Xem câu hỏi chat chưa trả lời được (đã che PII), tạo FAQ nháp, bỏ qua câu hỏi. */
  'chat.review': ['ADMIN', 'EDITOR'],
  /** Xem số liệu sử dụng và lỗi của chatbot. */
  'chat.usage': ['ADMIN'],
  /** Xem số liệu analytics (lượt xem, mở chat, bấm mua, gửi yêu cầu). */
  'analytics.read': ['ADMIN'],
  /** Thêm, đổi vai trò, vô hiệu hóa nhân viên. */
  'staff.manage': ['ADMIN'],
  /** Xem nhật ký thao tác. */
  'audit.read': ['ADMIN'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: StaffRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}

export function permissionsOf(role: StaffRole): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
}
