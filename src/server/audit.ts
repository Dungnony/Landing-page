import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { StaffContext } from './auth/staff';
import type { Tx } from './db/client';
import { currentRequestId } from './request-context';

export type AuditEntry = {
  actor: StaffContext | null;
  action: string;
  entityType: string;
  entityId: string;
  /** Không đưa thông tin cá nhân của khách (tên, số điện thoại, email, nội dung) vào đây. */
  metadata?: Prisma.InputJsonObject;
};

/** Ghi nhật ký trong CÙNG transaction với thao tác, để không có thao tác nào thiếu nhật ký. */
export async function recordAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorType: entry.actor ? 'STAFF' : 'SYSTEM',
      actorId: entry.actor?.staffId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      metadata: entry.metadata ?? {},
      requestId: currentRequestId(),
    },
  });
}
