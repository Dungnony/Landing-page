# DEPLOYMENT

Triển khai Next.js lên **Vercel**, PostgreSQL và Auth trên **Supabase**. Mọi dịch vụ thuộc tài khoản của chủ dự án.

## Trạng thái hiện tại (2026-11-17)

| Mức | Trạng thái |
|---|---|
| **Đã chuẩn bị cấu hình** | ✅ Đã chuẩn bị: code, `vercel.json`, script kiểm tra cấu hình / smoke test / backup / restore, tài liệu. Smoke test chạy trên **bản build production tại máy** (SMOKE_TEST_REPORT.md). |
| **Đã triển khai staging** | ❌ **Chưa.** Chưa có project Vercel / Supabase của chủ dự án; máy làm việc không có Vercel CLI, Supabase CLI hay `pg_dump`. |
| **Đã phát hành production** | ❌ **Chưa.** |

**Phụ thuộc còn thiếu** (chủ dự án tạo / cấp):
1. Tài khoản Vercel, gồm 2 project hoặc 1 project có domain staging (mục 2).
2. 2 project Supabase: `hwin-staging` và `hwin-production`, cùng region Singapore (`ap-southeast-1`).
3. Domain cho staging và production.
4. Tùy chọn:
   - `OPENAI_API_KEY` (thiếu thì chat báo "chưa khả dụng");
   - khóa WooCommerce quyền Read (thiếu thì trang hiện "Xem giá và mua tại HWIN").
5. Máy hoặc CI chạy migration: Node 22, và `pg_dump` / `pg_restore` cùng phiên bản lớn với PostgreSQL của Supabase (dùng cho backup).

Không dán secret vào cuộc hội thoại, issue hay commit. Secret chỉ đặt ở:
- Vercel Dashboard → Project → Settings → Environment Variables;
- Supabase Dashboard;
- file `.env.*` trên máy người vận hành (đã nằm trong `.gitignore`).

## 1. Môi trường

| | local | staging | production |
|---|---|---|---|
| `APP_ENV` | `local` | `staging` | `production` |
| Supabase | không bắt buộc (preview cục bộ PGlite) | project `hwin-staging` | project `hwin-production` |
| Dữ liệu | Catalog nháp công khai trong `data/` | Catalog nháp công khai, nhập rồi duyệt trong trang quản trị | Catalog duyệt **lại** trên production (không sao chép database staging) |
| Yêu cầu tư vấn | Dữ liệu thử | Chỉ dữ liệu thử, ví dụ `SMOKE TEST`, số `0900000000` | Khách thật |
| Commerce | `mock` (có nhãn) | `disabled` hoặc WooCommerce thật | `disabled` hoặc WooCommerce thật. **`mock` bị chặn.** |
| Lập chỉ mục | chặn | chặn (robots + `noindex` + `X-Robots-Tag`) | cho phép |
| Truy cập | máy cá nhân | **Vercel Deployment Protection** | công khai |

**Cô lập:**
- **Không** dùng dữ liệu khách thật làm fixture.
- **Không** sao chép database production sang staging, và ngược lại.
- Mỗi môi trường có `VISITOR_TOKEN_PEPPER`, `CRON_SECRET`, mật khẩu `hwin_app` riêng.
- `npm run release:check-env -- --target production --env-file .env.production --compare .env.staging` kiểm tra hai môi trường không dùng chung project hay secret.

## 2. Vercel

### Chọn cách tổ chức project

**Cách A, khuyến nghị (cô lập mạnh):** 2 project Vercel cùng repo.
- `hwin-production`: Production env vars là cấu hình production. **Preview env vars để trống**, hoặc trỏ sang staging.
- `hwin-staging`: Production env vars là cấu hình **staging**, branch production là `staging`, domain staging.

**Cách B, một project:**
- Production env vars là production.
- Preview env vars là staging (kể cả domain staging gắn branch `staging`).
- Mọi preview deployment dùng database staging.

**Chặn trong code:** deployment có `VERCEL_ENV=preview` mà mang `APP_ENV=production` sẽ bị **tắt mọi tính năng cần database**. Health check trả `down`, API trả 503. Đã kiểm tra bằng test và smoke test.

Dù vậy, **không bao giờ** đặt `DATABASE_URL` production ở scope Preview.

### Thiết lập

1. Import repo. Framework: Next.js. Build command mặc định `next build`.
   - **Không thêm migration vào build**, vì build chạy cả cho preview.
2. Region function: `sin1` (đã đặt trong `vercel.json`), gần Supabase `ap-southeast-1`.
3. Environment Variables: theo bảng ở mục 4, đúng scope (Production / Preview).
4. **Deployment Protection** (Settings → Deployment Protection):
   - bật cho staging và preview;
   - tạo **Protection Bypass for Automation** để chạy smoke test. Giá trị đặt trong biến môi trường `SMOKE_BYPASS_SECRET` trên máy chạy smoke test, không commit.
5. **Cron:** `vercel.json` khai báo `GET /api/cron/cleanup` lúc `0 19 * * *` UTC (02:00 giờ Việt Nam).
   - Vercel tự gửi `Authorization: Bearer $CRON_SECRET` khi có biến `CRON_SECRET`.
   - Gói Hobby chỉ cho cron chạy mỗi ngày một lần, giờ chạy không chính xác tới phút. Kiểm tra giới hạn gói thực tế trên trang Vercel.
   - Route đặt `maxDuration = 60`; việc dọn tự dừng trước 45 giây và làm tiếp ở lần sau.
6. **Gói:** kiểm tra điều khoản Vercel cho website thương mại. Gói Hobby dành cho mục đích cá nhân, phi thương mại.

## 3. Supabase (làm cho TỪNG project)

1. **Tạo project,** region `ap-southeast-1`. Ghi lại `project-ref`.
2. **Data API:** Settings → API → Exposed schemas **không** chứa `app`. Ứng dụng không dùng PostgREST.
3. **Chạy migration** (mục 5) bằng `DIRECT_URL` (role `postgres`).
4. **Bật đăng nhập cho `hwin_app`:** SQL Editor, mật khẩu ngẫu nhiên ≥ 32 ký tự. Không lưu lại câu lệnh này ở đâu.
   ```sql
   ALTER ROLE hwin_app WITH LOGIN PASSWORD '<mật khẩu ngẫu nhiên>';
   ```
5. **`DATABASE_URL`** = Supavisor **transaction mode** (cổng **6543**), user `hwin_app.<project-ref>`.
   - Lấy host ở Connect → Transaction pooler.
   - Pool phía ứng dụng: tối đa 3 kết nối / instance, đóng khi idle (`src/server/db/client.ts`).
6. **Auth** (Authentication → URL Configuration / Providers / Settings):

   | Mục | Giá trị |
   |---|---|
   | Site URL | `https://<domain của môi trường>/admin` |
   | Redirect URLs | `https://<domain>/admin`. Staging thêm domain staging; **không** thêm wildcard `*.vercel.app` cho production. |
   | Allow new users to sign up | **Tắt** |
   | Email provider | Bật; mật khẩu tối thiểu 12 ký tự |
   | Confirm email | Bật |

   Trang quản trị đăng nhập bằng email + mật khẩu (`signInWithPassword`), không dùng OAuth hay magic link.

   **Lưu ý:** trang quản trị **chưa có** màn hình nhận lời mời / đặt lại mật khẩu (OPEN_ISSUES #56). Vì vậy:
   - **tạo tài khoản nhân viên** bằng Authentication → Users → **Add user → Create new user**, đặt mật khẩu tạm và chọn **Auto Confirm User**;
   - gửi mật khẩu cho nhân viên qua kênh riêng;
   - đổi mật khẩu do Admin dự án làm trong dashboard.
7. **Admin đầu tiên:** câu SQL ở DATABASE.md mục 7, bước 2. Tạo user theo bước 6 trên, thay cho "Invite user". Các nhân viên sau do Admin thêm ở `/admin/staff` (cần User UID).
8. **Backup:** mở Database → Backups và xác nhận **thực tế** gói của project có những gì (mục 7). Không giả định có backup hằng ngày hay PITR.

## 4. Biến môi trường

| Biến | Công khai? | local | staging | production | Ghi chú |
|---|---|---|---|---|---|
| `APP_ENV` | không | `local` | `staging` | `production` | |
| `APP_URL` | không | `http://localhost:3000` | `https://<domain staging>` | `https://<domain chính>` | canonical, Origin, sitemap |
| `NEXT_PUBLIC_SUPABASE_URL` | **có** | (trống) | URL project staging | URL project production | vào bundle trình duyệt |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **có** | (trống) | `sb_publishable_…` | `sb_publishable_…` | **không** dùng secret / service_role |
| `DATABASE_URL` | SECRET | preview cục bộ | `hwin_app.<ref staging>…:6543` | `hwin_app.<ref prod>…:6543` | |
| `DIRECT_URL` | SECRET | | chỉ ở máy / CI chạy migration | chỉ ở máy / CI chạy migration | **không** đặt trên Vercel |
| `VISITOR_TOKEN_PEPPER` | SECRET | ngẫu nhiên | ngẫu nhiên riêng | ngẫu nhiên riêng | ≥ 32 ký tự; đổi = mọi phiên chat hết hiệu lực |
| `CRON_SECRET` | SECRET | ngẫu nhiên | ngẫu nhiên riêng | ngẫu nhiên riêng | ≥ 32 ký tự |
| `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` | SECRET / không | tùy chọn | tùy chọn | tùy chọn | thiếu: chat "chưa khả dụng" |
| `CHAT_GLOBAL_DAILY_TOKENS` | không | | đặt nhỏ | theo ngân sách | trần token / ngày toàn hệ thống |
| `COMMERCE_MODE` | không | `mock` | `disabled` / `woocommerce` | `disabled` / `woocommerce` | `mock` bị chặn ngoài local / test |
| `WOOCOMMERCE_URL`, `_CONSUMER_KEY`, `_CONSUMER_SECRET` | SECRET | | khóa Read | khóa Read | |
| `CHAT_RETENTION_DAYS`, `LEAD_RETENTION_DAYS`, `ANALYTICS_RETENTION_DAYS` | không | | | theo chính sách lưu trữ | OPERATIONS.md mục 5 |
| `ADMIN_LOCAL_PREVIEW` | không | `1` (tùy chọn) | **không đặt** | **không đặt** | vô hiệu trong bản build production |

Tạo giá trị ngẫu nhiên trên máy (không dán vào chat): `node -e "console.log(require('crypto').randomBytes(36).toString('base64'))"`.

Kiểm tra trước khi deploy (không in giá trị):

```bash
vercel env pull .env.staging --environment=preview       # hoặc tự tạo file từ dashboard
npm run release:check-env -- --target staging --env-file .env.staging
npm run release:check-env -- --target production --env-file .env.production --compare .env.staging
```

## 5. Migration (bước release, không bao giờ trong request)

- **Chỉ dùng** `prisma migrate deploy` (`npm run db:migrate:deploy`).
- **Không bao giờ** dùng `prisma db push`, `migrate reset` hay `migrate dev` trên staging / production.
- Chạy từ máy người vận hành hoặc CI có `DIRECT_URL` của đúng môi trường.

```bash
# 1. Kiểm tra trước (không ghi gì)
DIRECT_URL=... npm run db:migrate:status
# 2. (production) Backup trước khi migrate: mục 7
# 3. Áp dụng
DIRECT_URL=... npm run db:migrate:deploy
# 4. Xác nhận
DIRECT_URL=... npm run db:migrate:status      # "Database schema is up to date"
```

Biến `DIRECT_URL` đặt trong file `.env.<môi trường>.migrate` trên máy (đã trong `.gitignore`), hoặc secret của CI. Không gõ thẳng vào lệnh để tránh lưu trong lịch sử shell.

**Thứ tự release:**
1. Migration staging.
2. Deploy staging.
3. Nghiệm thu staging (mục 8).
4. Backup production.
5. Migration production.
6. Deploy / promote production.
7. Smoke test production.

**Migration phải tương thích với bản ứng dụng đang chạy** (expand → deploy → contract):
- chỉ THÊM bảng / cột nullable / quyền ở bước expand;
- XÓA hoặc ĐỔI cột ở release sau, khi không còn bản cũ chạy.

| Migration | Tương thích ngược với bản app trước? |
|---|---|
| `20261116000000_init` … `20261117000000_prompt_version` | Bản đầu tiên |
| `20261118000000_admin_workflow` | **Không:** đổi enum `LeadStatus` (bỏ `IN_PROGRESS`, `SPAM`). App trước giai đoạn 9 không chạy được trên schema này. |
| `20261119000000_qa_fixes` | Có (cột nullable, bảng mới) |
| `20261120000000_ops_retention` | Có (cột nullable, trigger / quyền mới) |

Lần phát hành đầu tiên áp dụng tất cả migration cùng lúc, nên điều này không ảnh hưởng.

## 6. Rollback

- **Ứng dụng:**
  - Vercel → Deployments → chọn bản trước → **Instant Rollback / Promote to Production**. Kiểm tra quyền rollback theo gói.
  - Bản được rollback phải tương thích schema hiện tại (bảng mục 5). Database **không** tự quay lại.
- **Database:**
  - Migration chỉ đi tiến. Muốn hoàn tác thay đổi schema thì viết **migration mới** để sửa.
  - Không sửa tay bảng `_prisma_migrations`.
- **Dữ liệu hỏng hoặc bị xóa nhầm:** khôi phục từ backup (mục 7) vào database **tạm**, kiểm tra, rồi chép phần cần thiết. Chỉ khôi phục đè production khi có quyết định của chủ dự án và đã có bản backup hiện tại.
- **Nội dung sai trên website:** Admin **thu hồi** phiên bản trong trang quản trị. Website, chatbot và cache được gỡ ngay, không cần deploy.
- **Tắt nhanh một tính năng:**
  - xóa `OPENAI_API_KEY`: chat "chưa khả dụng";
  - `COMMERCE_MODE=disabled`: link "Xem giá tại HWIN";
  - đổi biến môi trường xong phải redeploy.

## 7. Backup và phục hồi

**Không giả định tính năng có sẵn.** Mở Supabase Dashboard → Database → Backups và ghi lại thực tế:
- có backup tự động không, giữ bao nhiêu ngày;
- có PITR không (thường là add-on trả phí);
- có tải bản backup xuống được không.

Gói miễn phí có thể không có backup tải xuống được, và project có thể bị tạm dừng khi không hoạt động. Kiểm tra trang giá Supabase tại thời điểm triển khai.

**Backup logic do dự án tự làm** (không phụ thuộc gói):

```bash
# Máy có pg_dump cùng phiên bản lớn với server. BACKUP_DATABASE_URL = role postgres, session mode 5432 (đặt trong env, không gõ vào lệnh).
npm run ops:backup -- --label production        # ra backups/hwin-production-<thời điểm>.dump (schema app + lịch sử migration)
```

File backup chứa dữ liệu cá nhân:
- lưu ở kho được mã hóa, giới hạn người truy cập;
- xóa theo thời hạn lưu;
- không gửi qua chat hay email.

**Kiểm tra phục hồi** (nên làm hằng tháng, và **bắt buộc** trước lần phát hành production đầu tiên):

```bash
# Database TẠM (project Supabase "restore-drill" hoặc PostgreSQL cục bộ cùng phiên bản). Script từ chối nếu trỏ vào database đang dùng.
RESTORE_DATABASE_URL=... SOURCE_DATABASE_URL=... npm run ops:restore-check -- --file backups/hwin-production-....dump
```

Kết quả gồm: thời gian khôi phục, số dòng từng bảng, lịch sử migration so với nguồn. Ghi kết quả vào OPERATIONS.md (nhật ký diễn tập).

**Trạng thái:** script đã viết nhưng **chưa chạy** (máy làm việc chưa có `pg_dump` / `pg_restore`, chưa có database Supabase).

## 8. Nghiệm thu staging

```bash
SMOKE_BYPASS_SECRET=... npm run release:smoke -- https://<domain staging> --expect-env staging --write-lead --report smoke-staging.md
```

Tự động (script):
- health không lộ cấu hình, không `down`;
- các trang và ảnh tải được, 1 H1, `noindex`;
- danh sách chỉ có nội dung đã xuất bản;
- link mua là `https://hwingroup.com/san-pham/…` khớp bản ghi;
- giá từ commerce hoặc fallback, **không có `mock`**;
- chat trả lời có nguồn, hoặc báo chưa khả dụng;
- cookie phiên `HttpOnly; Secure`, response không cache công khai;
- API quản trị không đăng nhập trả 401 / 503;
- đăng nhập preview không tồn tại;
- cron không có secret trả 401;
- analytics từ chối PII;
- có header bảo mật;
- `--write-lead`: lưu yêu cầu `SMOKE TEST` thật, gửi lại không tạo trùng.

Thủ công (người nghiệm thu đánh dấu):
- [ ] **Nội dung đúng phiên bản:** `/admin/products` cho thấy phiên bản đang xuất bản đúng bản đã duyệt; trang công khai hiển thị đúng bản đó.
- [ ] **Form:** lead `SMOKE TEST` xuất hiện trong `/admin/leads`; đóng với lý do "spam".
- [ ] **Quyền:** đăng nhập lần lượt Admin / Editor / Support.
  - Support chỉ thấy lead được giao.
  - Editor không có nút duyệt.
  - Gọi thẳng `/api/admin/staff` bằng tài khoản Support trả 403.
- [ ] **Chat** (nếu có khóa): hỏi 5 câu ở `docs/CHATBOT_EVAL_REPORT.md` mục 1; có nguồn hoặc fallback đúng. Chạy `npm run evals:live` với khóa staging.
- [ ] **Analytics:** `/api/admin/analytics` có sự kiện; trong Network của trình duyệt, request `/api/events` chỉ có `name` / `productKey` / `categoryKey` / `path`.
- [ ] **Cron:** Vercel → Cron Jobs → Run; log có `ops.cron.cleanup`.
- [ ] **Không lộ secret:** `npm run build && npm run qa:bundle` trên commit đã deploy.
- [ ] **Bảo vệ:** mở staging không đăng nhập Vercel thì bị chặn.

## 9. Phát hành production

**Điều kiện:**
- staging đạt mục 8;
- live evaluation đạt ngưỡng (CHATBOT_EVAL_REPORT mục 5), hoặc **tắt chat** (không đặt `OPENAI_API_KEY`);
- đã có backup và đã diễn tập phục hồi;
- rà `npm audit` (OPEN #18);
- đã đặt `LEAD_RETENTION_DAYS` theo chính sách lưu trữ.

**Chỉ xuất bản nội dung đã được duyệt:**
- database production được nhập lại bằng `npm run ingest -- --apply`; mọi thứ vào ở trạng thái **DRAFT**;
- Admin đóng cờ dữ liệu kèm ghi chú, duyệt và xuất bản trong `/admin`;
- **không** dùng `scripts/preview/local-db.ts`, vì script đó tự duyệt.

**Tính năng tùy chọn:**
- thiếu commerce: trang hiện link "Xem giá và mua tại HWIN";
- thiếu AI: chat "chưa khả dụng" và mời để lại yêu cầu;
- website, form và quản trị vẫn hoạt động.

Sau khi deploy:

```bash
npm run release:smoke -- https://<domain chính> --expect-env production        # KHÔNG dùng --write-lead trên production
```

Cập nhật bảng "Trạng thái hiện tại" ở đầu file này và ghi kết quả vào SMOKE_TEST_REPORT.md.
