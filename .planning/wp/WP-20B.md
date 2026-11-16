## WP-20B: Flutter lint ảnh thiếu biến thể dark
- Mục tiêu: `core/studio_core/export/audit_flutter.py` thêm rule: khi project Flutter có dấu hiệu dùng dark (asset nào đó có cặp `*_dark.*` / thư mục `dark/` hoặc code `Brightness.dark`/`darkTheme` trong `lib/`), liệt kê ảnh UI (png/webp/svg trong assets khai báo ở pubspec) chưa có bản dark tương ứng theo đúng quy ước mà project đang dùng. Không có dấu hiệu dark → không báo gì. Mức `info` (không chặn). Không có fix tự động (chỉ báo). Gom: >N file cùng thư mục thì 1 finding kèm danh sách/đếm, tránh spam.
- Phạm vi: audit_flutter.py, test `core/tests/test_audit_flutter.py` (thêm case). Cấm hot file. Nếu cần text tài liệu MCP (mcp/server.py) → ghi "Hot file cần thêm".
- Model: sonnet. Lệnh: `node scripts/check.mjs --tests tests/test_audit_flutter.py,tests/test_audit_flutter_estimate.py`.
- Nhìn thấy được: không (AuditView đã hiện finding chung; QA cuối đợt kiểm).
- Tiêu chí: có dark → báo đúng file thiếu; quy ước suffix và thư mục đều nhận; không dark → 0 finding; gom theo thư mục; test pass.
- Báo cáo: `.planning/wp/WP-20B-report.md`
## Nhật ký
- 2026-11-17: thêm rule dark_missing (info, gom >5 file/thư mục) vào audit_flutter.py + 5 test; check pass 2/2.
