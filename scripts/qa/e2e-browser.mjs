// E2E trên trình duyệt: trang sản phẩm -> chat -> nguồn -> mở form -> lưu yêu cầu -> quản trị xem và cập nhật, kèm analytics.
// Chạy với preview cục bộ (npm run preview:db; next dev với APP_ENV=local, ADMIN_LOCAL_PREVIEW=1, COMMERCE_MODE=mock),
// bằng bộ chạy Playwright: export default async (page) => kết quả.
//
// GIỚI HẠN (ghi rõ trong TEST_REPORT.md): chưa có khóa OpenAI nên phản hồi của POST /api/chat được DỰNG SẴN trong trình duyệt
// để kiểm tra giao diện hiển thị nguồn và nút mở form. Đường backend thật của chat -> nguồn -> lead -> quản trị
// được kiểm tra ở tests/db/qa.test.ts. Mọi request khác (phiên chat, giá, lead, analytics, quản trị) là thật.
const BASE = process.env.E2E_BASE ?? 'http://localhost:3000';
const KEY = 'muoi-xuyen-tieu';

export default async function run(page) {
  const out = {};
  const name = `Khách E2E ${Date.now() % 100000}`;
  const events = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/events')) events.push(r.postData());
  });
  // Không mở trang HWIN thật khi bấm mua: trả trang giả cho tab mới.
  await page.context().route('https://hwingroup.com/san-pham/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' }));
  // Phản hồi chat dựng sẵn (xem GIỚI HẠN ở đầu file).
  await page.route('**/api/chat', async (route) => {
    const req = JSON.parse(route.request().postData() ?? '{}');
    out.chatRequestKeys = Object.keys(req).sort();
    out.chatPageContext = req.pageContext;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        sessionId: req.sessionId,
        clientMessageId: req.clientMessageId,
        messageId: crypto.randomUUID(),
        kind: 'answer',
        answer: 'Muối Xuyên Tiêu gồm muối hạt sạch, bột ngọt, đường, hạt mắc khén, xuyên tiêu xanh và ớt bột khô.',
        sourceIds: ['pf:00000000-0000-4000-8000-000000000001:ingredients'],
        sources: [{ evidenceId: 'pf:00000000-0000-4000-8000-000000000001:ingredients', sourceId: `product:${KEY}`, label: 'Thành phần', url: `https://hwingroup.com/san-pham/${KEY}/` }],
        productCards: [],
        offerCards: [],
        suggestedActions: [{ type: 'open_lead_form', productKey: KEY }],
        requestId: 'e2e',
        createdAt: new Date().toISOString(),
      }),
    });
  });

  // 1. Trang sản phẩm.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE}/san-pham/${KEY}`);
  await page.getByText('Dữ liệu thử, không phải giá thật').waitFor({ timeout: 60000 });

  // 2. Chat (mở bằng nút, gửi câu hỏi).
  await page.getByRole('button', { name: 'Mở trợ lý tư vấn' }).click();
  await page.fill('#chat-input', 'Muối này thành phần gì?');
  await page.keyboard.press('Enter');
  // 3. Nguồn hiển thị gọn, mở rộng được, trỏ về HWIN.
  const sources = page.getByText('Nguồn (1)');
  await sources.waitFor({ timeout: 20000 });
  await sources.click();
  out.sourceLink = await page.getByRole('link', { name: 'Thành phần' }).getAttribute('href');

  // 4. Mở form từ hành động gợi ý của chat; 5. lưu yêu cầu (API thật).
  await page.locator('section[role="dialog"]').getByRole('button', { name: 'Yêu cầu tư vấn' }).click();
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor();
  out.formShowsProductName = (await dlg.getByText(/Sản phẩm:/).count()) > 0;
  await dlg.getByLabel('Họ và tên').fill(name);
  await dlg.getByLabel('Số điện thoại').fill('0912345678');
  await dlg.getByRole('checkbox').check();
  await dlg.getByRole('button', { name: 'Gửi yêu cầu' }).click();
  await dlg.getByText('HWIN đã nhận yêu cầu').waitFor({ timeout: 20000 });
  out.leadSaved = true;
  await page.keyboard.press('Escape');

  // Bấm mua (purchase_click), tab mới là trang giả.
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('section[aria-labelledby="offer-heading"] a').click()]);
  await popup.close();
  await page.waitForTimeout(800);

  // 6. Quản trị xem và cập nhật (preview cục bộ).
  await page.goto(`${BASE}/admin`);
  await page.getByLabel('Email').fill('preview-admin@example.invalid');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.getByRole('navigation', { name: 'Quản trị' }).waitFor({ timeout: 60000 });
  await page.goto(`${BASE}/admin/leads?source=chat`);
  await page.getByRole('link', { name }).click();
  await page.getByText('Thông tin khách').waitFor({ timeout: 60000 });
  out.adminLeadProduct = (await page.locator('main').innerText()).includes(KEY);
  await page.getByLabel('Phân công cho').selectOption({ label: 'Preview SUPPORT' });
  await page.getByRole('button', { name: 'Phân công' }).click();
  await page.getByText('Phụ trách: Preview SUPPORT').waitFor({ timeout: 20000 });
  out.adminAssigned = true;

  // Analytics: đúng 4 loại sự kiện, không có trường nào khác.
  out.analyticsRequests = events.map((e) => JSON.parse(e ?? '{}'));
  out.analyticsKeys = [...new Set(out.analyticsRequests.flatMap((e) => Object.keys(e)))].sort();
  out.analyticsHasPii = events.some((e) => /0912345678|Khách E2E|thành phần gì/.test(e ?? ''));
  out.analyticsSummary = await page.evaluate(async () => (await fetch('/api/admin/analytics?days=1')).json());
  return out;
}
