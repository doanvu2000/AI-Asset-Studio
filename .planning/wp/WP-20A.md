## WP-20A: RunDiff thumbnail cho hash trần + ui-icon-variants jitter có seed
- Mục tiêu:
  1. `app/src/renderer/src/components/RunDiff.vue` (cellOf ~dòng 99): input của run tạo qua API/MCP là chuỗi hash 64 hex (không phải BlobRef) → hiện thành ô ảnh như BlobRef. Lấy mime/kích thước bằng API có sẵn trong `api/client.ts` (tìm hàm blob info/head; nếu không có thì đoán `image/*` khi URL blob tải được, ô lỗi hiện hash rút gọn). So sánh `sig` vẫn theo hash. Không gọi API thừa (cache theo hash, chỉ cho chuỗi đúng dạng hash).
  2. `core/studio_core/ops/hue_variants.py` + `core/studio_core/recipes/ui-icon-variants.yaml`: thêm param `jitter` (độ, 0–45, mặc định 0 = hành vi cũ y hệt) + dùng seed của step (cơ chế seed có sẵn: `engine/seeds.py`, xem cách op khác nhận seed) để lệch hue mỗi biến thể; cùng seed → cùng ảnh, khác seed → khác. Bump `version` op nếu đổi hành vi (jitter=0 phải giữ cache key cũ nếu được).
- Phạm vi: RunDiff.vue; hue_variants.py; ui-icon-variants.yaml; test mới `core/tests/test_hue_variants_jitter.py` (hoặc thêm vào test có sẵn). Cấm: hot file (api/types.ts, client.ts, mock/server.ts, mcp/server.py), DashboardView, GalleryView, sendTo.ts, SendToMenu.vue.
- Model: sonnet. Không build. Lệnh: `node scripts/check.mjs --tests tests/<test liên quan>`, `cd app && npm run typecheck`. Regen docs nếu đổi recipe: `cd core && .venv/Scripts/python.exe ../scripts/gen_agent_docs.py`.
- Nhìn thấy được: có (RunDiff) → ảnh `docs/qa/r20/WP-20A/` qua vite mock (cổng riêng, tắt theo PID, không đụng PID 37324 / cổng 5173).
- Tiêu chí: hash trần hiện thumbnail; hash hỏng không vỡ layout; jitter=0 ra ảnh giống cũ (test); seed lặp lại được (test); khác seed khác ảnh (test); typecheck sạch.
- Báo cáo: `.planning/wp/WP-20A-report.md`
## Nhật ký
- WP-20A: core jitter+seed, recipe, kinds, test pass; RunDiff.vue hash resolve, typecheck OK
- WP-20A: chụp ảnh docs/qa/r20/WP-20A/01_rundiff_bare_hash_thumbs.png, dọn vite/scratch xong
