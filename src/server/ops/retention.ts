import 'server-only';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getEnv } from '../config/env';
import { assertFeature } from '../config/features';
import { getDb } from '../db/client';
import { AppError } from '../errors';

/**
 * Thời hạn lưu dữ liệu (retention). Chạy từ tác vụ định kỳ (GET /api/cron/cleanup) hoặc thao tác của Admin.
 *
 * | Dữ liệu | Cách xử lý | Cấu hình |
 * | Phiên chat (tin nhắn, lượt) | XÓA phiên không hoạt động quá hạn (xóa dây chuyền lượt + tin nhắn) | CHAT_RETENTION_DAYS (mặc định 30) |
 * | Bộ đếm hạn mức, giá đệm | XÓA bản ghi đã hết hạn | cố định |
 * | Yêu cầu tư vấn đã đóng | ẨN DANH HÓA (không xóa: giữ số liệu, trạng thái, nhật ký) | LEAD_RETENTION_DAYS (mặc định: tắt) |
 * | Sự kiện analytics | XÓA bản ghi quá hạn (database chỉ cho xóa bản ghi > 30 ngày) | ANALYTICS_RETENTION_DAYS (mặc định: tắt) |
 *
 * Mỗi lần chạy xử lý theo lô và dừng khi gần hết thời gian, để nằm trong giới hạn thời gian hàm của nền tảng;
 * phần còn lại được xử lý ở lần chạy sau.
 */

export const ANONYMIZED = '[đã ẩn danh]';
const BATCH = 500;

type Counts = { chatSessions: number; usageBuckets: number; offerCache: number; leadsAnonymized: number; analyticsEvents: number };

/** Ẩn danh hóa một yêu cầu: thay tên, số điện thoại, email, nội dung và ghi chú nội bộ. Không khôi phục được. */
async function anonymize(leadId: string, actor: StaffContext | null, reason: 'retention' | 'customer_request', now: Date): Promise<boolean> {
  return getDb().$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; anonymizedAt: Date | null }[]>`SELECT id, "anonymizedAt" FROM app."Lead" WHERE id = ${leadId}::uuid FOR UPDATE`;
    if (!locked.length) throw new AppError('NOT_FOUND', 'Không tìm thấy yêu cầu tư vấn.');
    if (locked[0]!.anonymizedAt) return false;
    await tx.lead.update({ where: { id: leadId }, data: { fullName: ANONYMIZED, phone: '0000000000', email: null, message: null, anonymizedAt: now } });
    const notes = await tx.leadNote.updateMany({ where: { leadId, NOT: { body: ANONYMIZED } }, data: { body: ANONYMIZED } });
    await recordAudit(tx, { actor, action: 'lead.anonymize', entityType: 'Lead', entityId: leadId, metadata: { reason, notes: notes.count } });
    return true;
  });
}

/** Admin ẩn danh hóa theo yêu cầu của khách (quyền xóa dữ liệu cá nhân). */
export async function anonymizeLeadOnRequest(staff: StaffContext, leadId: string, now: Date = new Date()): Promise<{ anonymized: boolean }> {
  authorize(staff, 'lead.anonymize');
  return { anonymized: await anonymize(leadId, staff, 'customer_request', now) };
}

export async function runRetention(options: { now?: Date; deadlineMs?: number } = {}): Promise<{ counts: Counts; complete: boolean }> {
  assertFeature('database');
  const now = options.now ?? new Date();
  const deadline = Date.now() + (options.deadlineMs ?? 45_000);
  const { retention } = getEnv();
  const db = getDb();
  const counts: Counts = { chatSessions: 0, usageBuckets: 0, offerCache: 0, leadsAnonymized: 0, analyticsEvents: 0 };
  const timeLeft = () => Date.now() < deadline;

  // 1. Phiên chat không hoạt động quá hạn (lượt + tin nhắn bị xóa dây chuyền; lead giữ lại, mất liên kết phiên).
  const chatCutoff = new Date(now.getTime() - retention.chatDays * 86_400_000);
  while (timeLeft()) {
    const ids = (await db.chatSession.findMany({ where: { lastActiveAt: { lt: chatCutoff } }, select: { id: true }, take: BATCH })).map((s) => s.id);
    if (!ids.length) break;
    counts.chatSessions += (await db.chatSession.deleteMany({ where: { id: { in: ids } } })).count;
  }
  // 2. Bộ đếm hạn mức và giá đệm đã hết hạn.
  if (timeLeft()) counts.usageBuckets = (await db.usageBucket.deleteMany({ where: { expiresAt: { lt: now } } })).count;
  if (timeLeft()) counts.offerCache = (await db.offerCache.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } })).count;
  // 3. Yêu cầu tư vấn đã đóng quá hạn: ẩn danh hóa.
  if (retention.leadDays !== null) {
    const leadCutoff = new Date(now.getTime() - retention.leadDays * 86_400_000);
    while (timeLeft()) {
      const ids = (await db.lead.findMany({ where: { status: 'CLOSED', closedAt: { lt: leadCutoff }, anonymizedAt: null }, select: { id: true }, take: 50 })).map((l) => l.id);
      if (!ids.length) break;
      for (const id of ids) if (timeLeft() && (await anonymize(id, null, 'retention', now))) counts.leadsAnonymized++;
    }
  }
  // 4. Sự kiện analytics quá hạn.
  if (retention.analyticsDays !== null) {
    const cutoff = new Date(now.getTime() - Math.max(31, retention.analyticsDays) * 86_400_000);
    while (timeLeft()) {
      const ids = (await db.analyticsEvent.findMany({ where: { createdAt: { lt: cutoff } }, select: { id: true }, take: BATCH })).map((e) => e.id);
      if (!ids.length) break;
      counts.analyticsEvents += (await db.analyticsEvent.deleteMany({ where: { id: { in: ids } } })).count;
    }
  }
  return { counts, complete: timeLeft() };
}
