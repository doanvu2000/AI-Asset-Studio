## WP-20D: Gửi nhiều asset một lần từ Thư viện
- Hiện trạng: GalleryView `sendSource` (~dòng 426) chỉ đưa 1 blob (ảnh đầu) → recipe/flow chỉ nhận 1 ảnh; Pack đã nhận nhiều stepIds.
- Mục tiêu: khi chọn ≥2 asset ảnh, menu "Gửi tới…" có thêm mục "Chạy flow cho N ảnh: <flow>" và "Chạy recipe cho N ảnh: <recipe>" → mở màn batch có sẵn (FlowBatchView / BatchView, đọc cách chúng nhận đầu vào; nếu chưa nhận query prefill thì thêm đọc query một lần qua helper `useOneShotQuery`/tương tự trong sendTo.ts) đã điền sẵn N blob. Lọc chỉ flow/recipe có input ảnh hợp mọi blob được chọn. Hint ghi "N ảnh". Lưu "Gửi gần đây" cho mục batch như mục khác (query không được quá dài: N lớn > 50 → chỉ nhận 50 đầu + toast báo). 1 asset → hành vi cũ không đổi.
- Phạm vi: composables/sendTo.ts, components/SendToMenu.vue (nếu cần), views/GalleryView.vue (sendSource), views/FlowBatchView.vue, views/BatchView.vue (+ component con của chúng nếu cần). Cấm hot file (types.ts, client.ts, mock/server.ts, mcp/server.py) → ghi "Hot file cần thêm"; cấm DashboardView, RunDiff.vue.
- Model: sonnet. Lệnh: `cd app && npm run typecheck`.
- Nhìn thấy được: có → ảnh `docs/qa/r20/WP-20D/` (vite mock, cổng riêng, tắt theo PID; không đụng PID 37324 / cổng 5173).
- Tiêu chí: chọn 3 ảnh → menu có mục batch → màn batch có đủ 3 ảnh; chọn 1 ảnh → như cũ; asset không phải ảnh bị bỏ qua có báo; Ctrl+K Gửi gần đây chạy lại được; typecheck sạch.
- Báo cáo: `.planning/wp/WP-20D-report.md`
## Nhật ký
- audit+code xong: sendTo.ts, SendToMenu, GalleryView, NewRunView, FlowStartView; typecheck sạch
- chụp 6 ảnh docs/qa/r20/WP-20D, tắt vite (PID 21744) + chrome, xoá scratch của WP; typecheck sạch
