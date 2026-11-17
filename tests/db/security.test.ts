/**
 * Ranh giới quyền ở mức database, kiểm tra trên PostgreSQL thật (PGlite) sau khi chạy toàn bộ migration.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from './harness';

let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());
beforeEach(async () => t.reset());

async function appTables(): Promise<string[]> {
  return t.as('owner', async (db) => (await db.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'app' ORDER BY 1`)).rows.map((r) => r.tablename));
}

async function errorOf(role: string, sql: string): Promise<string> {
  return t.as(role, (db) => db.query(sql)).then(
    () => 'KHÔNG LỖI',
    (e: Error) => e.message,
  );
}

async function ownerInsertLead(): Promise<string> {
  const id = randomUUID();
  await t.as('owner', (db) =>
    db.query(
      `INSERT INTO app."Lead" (id, "fullName", phone, "consentAt", "privacyVersion", "updatedAt") VALUES ($1, 'Nguyễn Văn A', '0968689785', now(), 'v1', now())`,
      [id],
    ),
  );
  return id;
}

describe('role Data API của Supabase (anon, authenticated, service_role)', () => {
  it('migration tạo đủ 17 bảng nghiệp vụ trong schema app, không tạo bảng nào ở public', async () => {
    expect(await appTables()).toHaveLength(17);
    const publicTables = await t.as('owner', async (db) => (await db.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).rows.map((r) => r.tablename));
    expect(publicTables).toEqual(['_prisma_migrations']);
  });

  it.each(['anon', 'authenticated', 'service_role'])('%s không có USAGE trên schema app và không có quyền trên bảng nào', async (role) => {
    const result = await t.as('owner', async (db) => {
      const schema = await db.query<{ ok: boolean }>(`SELECT has_schema_privilege($1, 'app', 'USAGE') AS ok`, [role]);
      const tables = await db.query<{ tablename: string; p: boolean }>(
        `SELECT tablename,
                has_table_privilege($1, format('app.%I', tablename), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS p
           FROM pg_tables WHERE schemaname = 'app'`,
        [role],
      );
      return { schema: schema.rows[0]?.ok, granted: tables.rows.filter((r) => r.p).map((r) => r.tablename) };
    });
    expect(result.schema).toBe(false);
    expect(result.granted).toEqual([]);
  });

  it.each(['anon', 'authenticated'])('%s truy vấn trực tiếp bị từ chối (đọc, ghi)', async (role) => {
    await ownerInsertLead();
    expect(await errorOf(role, `SELECT * FROM app."Lead"`)).toContain('permission denied for schema app');
    expect(await errorOf(role, `SELECT * FROM app."ChatMessage"`)).toContain('permission denied for schema app');
    expect(await errorOf(role, `SELECT * FROM app."StaffProfile"`)).toContain('permission denied for schema app');
    expect(await errorOf(role, `INSERT INTO app."StaffProfile" (id, email, role, "updatedAt") VALUES (gen_random_uuid(), 'x@x', 'ADMIN', now())`)).toContain(
      'permission denied for schema app',
    );
  });

  it('bảng lịch sử migration ở public cũng bị chặn với anon/authenticated', async () => {
    expect(await errorOf('anon', `SELECT * FROM public._prisma_migrations`)).toContain('permission denied');
    expect(await errorOf('authenticated', `DELETE FROM public._prisma_migrations`)).toContain('permission denied');
  });

  it('nếu ai đó lỡ cấp quyền cho anon, RLS vẫn không trả dòng nào (lớp chặn thứ hai)', async () => {
    await ownerInsertLead();
    await t.as('owner', (db) => db.exec(`GRANT USAGE ON SCHEMA app TO anon; GRANT SELECT ON app."Lead" TO anon;`));
    try {
      const rows = await t.as('anon', async (db) => (await db.query(`SELECT * FROM app."Lead"`)).rows);
      expect(rows).toEqual([]);
    } finally {
      await t.as('owner', (db) => db.exec(`REVOKE SELECT ON app."Lead" FROM anon; REVOKE USAGE ON SCHEMA app FROM anon;`));
    }
  });

  it('mọi bảng trong app đều bật RLS', async () => {
    const off = await t.as('owner', async (db) =>
      (await db.query<{ relname: string }>(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relkind = 'r' AND NOT c.relrowsecurity`)).rows,
    );
    expect(off).toEqual([]);
  });
});

describe('role runtime hwin_app', () => {
  it('không phải superuser, không BYPASSRLS, không tạo được role/database, mặc định NOLOGIN', async () => {
    const role = await t.as('owner', async (db) => (await db.query(`SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname = 'hwin_app'`)).rows[0]);
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false });
  });

  it('không có quyền DDL hay TRUNCATE', async () => {
    expect(await errorOf('hwin_app', `CREATE TABLE app.x (id int)`)).toContain('permission denied');
    expect(await errorOf('hwin_app', `CREATE TABLE public.x (id int)`)).toContain('permission denied');
    expect(await errorOf('hwin_app', `ALTER TABLE app."Lead" ADD COLUMN x int`)).toContain('must be owner');
    expect(await errorOf('hwin_app', `TRUNCATE app."Lead"`)).toContain('permission denied');
    expect(await errorOf('hwin_app', `DROP TABLE app."AuditLog"`)).toContain('must be owner');
  });

  it('quyền đúng ma trận: DELETE chỉ ở bảng tạm thời', async () => {
    const privileges = await t.as('owner', async (db) =>
      (
        await db.query<{ tablename: string; s: boolean; i: boolean; u: boolean; d: boolean }>(
          `SELECT tablename,
                  has_table_privilege('hwin_app', format('app.%I', tablename), 'SELECT') s,
                  has_table_privilege('hwin_app', format('app.%I', tablename), 'INSERT') i,
                  has_table_privilege('hwin_app', format('app.%I', tablename), 'UPDATE') u,
                  has_table_privilege('hwin_app', format('app.%I', tablename), 'DELETE') d
             FROM pg_tables WHERE schemaname = 'app' ORDER BY 1`,
        )
      ).rows,
    );
    const matrix = Object.fromEntries(privileges.map((p) => [p.tablename, `${p.s ? 'S' : '-'}${p.i ? 'I' : '-'}${p.u ? 'U' : '-'}${p.d ? 'D' : '-'}`]));
    expect(matrix).toEqual({
      // DELETE chỉ cho retention; trigger chặn xóa sự kiện mới hơn 30 ngày (tests/db/ops.test.ts).
      AnalyticsEvent: 'SI-D',
      AuditLog: 'SI--',
      Category: 'SIU-',
      ChatMessage: 'SI--',
      ChatSession: 'SIUD',
      ChatTurn: 'SIU-',
      ContentIssue: 'SIU-',
      KnowledgeEntry: 'SIU-',
      KnowledgeVersion: 'SIU-',
      Lead: 'SIU-',
      LeadNote: 'SI--',
      OfferCache: 'SIUD',
      Product: 'SIU-',
      ProductRevision: 'SIU-',
      SourceSnapshot: 'SI--',
      StaffProfile: 'SIU-',
      UsageBucket: 'SIUD',
    });
  });

  it('không xóa được yêu cầu tư vấn hay hồ sơ nhân viên', async () => {
    const id = await ownerInsertLead();
    expect(await errorOf('hwin_app', `DELETE FROM app."Lead" WHERE id = '${id}'`)).toContain('permission denied');
    expect(await errorOf('hwin_app', `DELETE FROM app."StaffProfile"`)).toContain('permission denied');
  });
});

describe('bảng chỉ-thêm', () => {
  it('AuditLog: hwin_app không sửa/xóa được; kể cả chủ sở hữu cũng bị trigger chặn', async () => {
    await t.prisma.auditLog.create({ data: { actorType: 'SYSTEM', action: 'x', entityType: 'X', entityId: '1' } });
    expect(await errorOf('hwin_app', `UPDATE app."AuditLog" SET action = 'y'`)).toContain('permission denied');
    expect(await errorOf('hwin_app', `DELETE FROM app."AuditLog"`)).toContain('permission denied');
    expect(await errorOf('owner', `UPDATE app."AuditLog" SET action = 'y'`)).toContain('chỉ cho phép thêm');
    expect(await errorOf('owner', `DELETE FROM app."AuditLog"`)).toContain('chỉ cho phép thêm');
  });

  it('SourceSnapshot: không sửa được nội dung nguồn đã chụp', async () => {
    await t.prisma.sourceSnapshot.create({
      data: { sourceKey: 'product:x', url: 'https://hwingroup.com/x/', fetchedAt: new Date(), contentSha256: 'a'.repeat(64) },
    });
    expect(await errorOf('owner', `UPDATE app."SourceSnapshot" SET url = 'https://evil/'`)).toContain('chỉ cho phép thêm');
  });
});
