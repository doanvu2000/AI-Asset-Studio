## WP-20B — DONE
Đã đổi: core/studio_core/export/audit_flutter.py (hằng DARK_* dòng 45-49, `_dark_findings` ~409, gọi trong `scan` sau vòng corpus), core/tests/test_audit_flutter.py (5 test `test_dark_*` cuối file).
Tiêu chí 5/5: có dark → báo đúng file thiếu; suffix `_dark`/`-dark` và thư mục `dark/` đều nhận; không dark → 0 finding; gom >5 file/thư mục thành 1 finding (count + files); test pass.
Hành vi: code `dark_missing`, severity info, không fix. Tín hiệu dark = có file `*_dark`/`*-dark`, thư mục `dark/`, hoặc `Brightness.dark`/`darkTheme` trong lib. Chỉ xét ảnh png/webp/svg đã khai báo trong pubspec (không khai assets → 0 finding); bỏ qua biến thể 2.0x/3.0x và chính file dark. Chỉ có tín hiệu code, chưa có quy ước → mặc định gợi ý `*_dark`.
Audit: diff chỉ 2 file được phép. Review: edge pubspec không assets, 2.0x/3.0x (cả trong dark/), svg, jpg bỏ qua: đã có test/đọc code.
Test: `node scripts/check.mjs --tests tests/test_audit_flutter.py,tests/test_audit_flutter_estimate.py` → OK 2/2 (lines + pytest).
Hot file cần thêm: app/src/renderer/src/views/AuditView.vue dòng 25 `FINDING_LABEL` thêm `dark_missing: 'Thiếu bản dark'`; app/src/renderer/src/api/auditTypes.ts dòng 22 union `code` thêm `'dark_missing'` (+ field tuỳ chọn `count?: number; files?: string[]`). Chưa kiểm UI hiển thị severity info.
Commit đề xuất: feat(audit): flutter info finding for UI images missing a dark variant
