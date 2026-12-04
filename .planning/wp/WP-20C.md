## WP-20C: Tổng quan "Việc tiếp theo"
- Mục tiêu: `app/src/renderer/src/views/DashboardView.vue` thêm khối "Việc tiếp theo" ở đầu: tối đa ~6 dòng, ưu tiên theo mức gấp: (1) cổng duyệt đang chờ (số + run mới nhất) → /gates hoặc run đó; (2) run lỗi trong 24h → RunDetail; (3) asset đã duyệt mà chưa đóng gói theo project → mở PackDialog/ProjectDetail; (4) project có thư mục xuất mà chưa audit hoặc audit > 7 ngày → /audit?folder=…&scan=1; (5) flow batch dở. Mỗi dòng: icon, câu ngắn tiếng Việt, nút hành động; không có việc → 1 dòng "Không có việc gì đang chờ". Số liệu cập nhật theo store/WS có sẵn, không poll dày.
- Dữ liệu: ưu tiên store/API có sẵn. Thiếu dữ liệu (vd "đã đóng gói chưa", "audit lần cuối") → được thêm route core nhỏ (vd `GET /api/next-actions` trong file mới `core/studio_core/api/next_actions.py`, mount ở `api/__init__.py`) + test core. WP này giữ hot file: api/types.ts, api/client.ts, api/mock/server.ts (mock phải có dữ liệu mẫu đủ các loại dòng), mcp/server.py (nếu thêm tool MCP thì `next_actions`, regen docs).
- Phạm vi: DashboardView.vue, component mới `components/NextActions.vue`, hot file trên, core file mới + test. Cấm: RunDiff.vue, GalleryView.vue, sendTo.ts, SendToMenu.vue, audit_flutter.py, hue_variants.py.
- Model: sonnet. Lệnh: `cd app && npm run typecheck`; core: `node scripts/check.mjs --tests tests/test_next_actions.py`.
- Nhìn thấy được: có → ảnh `docs/qa/r20/WP-20C/` (vite mock, cổng riêng, tắt theo PID; không đụng PID 37324 / cổng 5173).
- Tiêu chí: đủ 5 loại dòng trong mock; bấm mỗi nút tới đúng màn; trống thì có dòng trống; không lỗi console; typecheck + test pass; UI theo style hiện có (token CSS, motion giảm khi reduced-motion).
- Báo cáo: `.planning/wp/WP-20C-report.md`
## Nhật ký
- 20C bước1: core route GET /api/next-actions (api/next_actions.py, mount) + tests/test_next_actions.py pass
- 20C bước2: types/client/mock nextActions, NextActions.vue, DashboardView gắn khối (AuditView đã hỗ trợ scan=1)
