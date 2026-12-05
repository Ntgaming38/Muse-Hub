# Changelog

## 1.4.2 — 2026-12-05
- Sửa lỗi test connector trên Windows/Python 3.14: urllib khởi tạo SSL không cần thiết khi gọi HTTP loopback; chỉ tạo HTTP handler cho địa chỉ local đã xác thực cấu hình. Remote HTTPS vẫn xác minh chứng chỉ và hostname, giữ proxy và chặn redirect; không fallback sang HTTP.
- Test connector chỉ cô lập biến cấu hình Muse, giữ biến hệ thống Windows/OpenSSL. Thêm hồi quy mô phỏng SSL init lỗi, kiểm tra HTTPS fail closed và xác minh TLS. Thêm CI riêng Windows Python 3.14.
- Không đổi schema, API key, hook recovery, lịch hoặc dữ liệu. Cần kiểm tra lại trên Windows thực tế; lỗi SSL khi gọi HTTPS thật vẫn cần chẩn đoán môi trường Python.


## 1.4.1 — 2026-12-05
- Chuẩn hóa connector: thêm heartbeat có danh tính xác thực, health, tải tệp theo lease, tùy chọn MUSE_EXPECTED_AGENT kiểm tra danh tính trước thao tác; giữ tương thích peek/claim/complete/renew.
- Hỗ trợ helper Secure Vault cục bộ qua MUSE_CONNECTOR_HELPER, không yêu cầu xuất key ra env/file; không theo redirect HTTP trong transport trực tiếp, không tự thử lại thao tác mutation hay in bí mật.
- Thêm muse_hook.py dùng chung ba Muse: heartbeat khi rảnh, wake retry 90 giây nếu vẫn ready, nhận biết đầu hàng đợi thay đổi và nối lại, backoff giới hạn 30/60/120 giây, khóa chống tick trùng và state không chứa bí mật.
- Hook chỉ phát quyết định wake hoặc gọi adapter chính thức do chủ sở hữu cấu hình; không claim/renew/complete thay AI. Cần tích hợp và kiểm thử riêng trên ba VM Muse.
- Bổ sung kiểm thử Node và Python về mất kết nối, wake mất, sai danh tính, lease hết hạn, tranh chấp lock, helper và TLS/redirect. Không đổi schema SQLite, key hay triển khai Botkeep.


## 1.4.0 — 2026-12-05
- Thêm Không gian AI: chat, dự án, quy trình tuần tự, lịch, phê duyệt, tài liệu/tệp, thông báo, thùng rác, sao lưu và hiệu suất.
- Migration SQLite bổ sung bảng workspace, giữ dữ liệu, API key và protocol nhận việc cũ. Quy trình chống giao trùng; lịch bền vững; phê duyệt trước khi dispatch.
- Tệp tối đa 512 KB/tệp, 8 MB kho; tải qua bearer và lease đúng nhiệm vụ; ảnh/PDF cần connector hỗ trợ tải.
- Xóa đơn lẻ/hàng loạt chuyển hội thoại đã đóng vào thùng rác; hỗ trợ khôi phục lịch sử hoặc xóa vĩnh viễn có xác nhận. Backup JSON tối đa 12 MB, khôi phục chỉ vào Hub trống và không phát lại tác vụ/Discord.
- Thêm chỉ số thực thi/chờ và thông báo thực tế, kiểm thử API/SQLite/Chromium. Giữ giao diện Glass và yêu cầu nghiệm thu Windows trước Botkeep.


## 1.3.3 — 2026-12-05
- Chọn nhiều nhiệm vụ trong danh sách hoặc Kanban; chọn các mục đã tải, bỏ chọn và xóa nhóm tối đa 300 hội thoại mỗi lần.
- Xóa tất cả hội thoại trong Hub (không giới hạn bởi bộ lọc hoặc phân trang) với tổng số thực tế, xác nhận bằng cụm từ XÓA TẤT CẢ và snapshot chống thay đổi giữa lúc xem và lúc xóa.
- Không tự hủy nhiệm vụ đang hoạt động; phải hoàn tất hoặc hủy chúng trước khi xóa. Xóa nhóm trong một transaction, giữ tín hiệu AI và source ID chống gửi lại sự kiện Discord.
- Bảo vệ API bằng session/CSRF; bổ sung kiểm thử hồi quy và trình duyệt. Giữ giao diện Glass, không tự triển khai Botkeep.


## 1.3.2 — 2026-12-05
- Thêm Online/Offline riêng cho từng AI, tổng số kết nối và lần liên lạc cuối tại Tổng quan/Đội ngũ AI; xác định theo tín hiệu Bridge 3 phút, làm mới mỗi 12 giây và báo chưa xác định khi dashboard không lấy được trạng thái.
- Thêm xóa nhiệm vụ/hội thoại từ danh sách, Kanban, lịch sử và chi tiết, kèm xác nhận xóa vĩnh viễn. Chỉ xóa hội thoại đã kết thúc hoặc hủy, kiểm tra session/CSRF và xóa dữ liệu liên quan trong một transaction SQLite.
- Không xóa tin nhắn đã gửi Discord; giữ source ID tối thiểu để tránh giao lại khi sự kiện gốc được gửi trùng. Làm mới danh sách, hoạt động và thống kê.
- Giữ giao diện Glass sáng/tối và API nhận việc của Muse; bổ sung kiểm thử tự động API, SQLite và Chromium. Kiểm thử Windows local trước khi triển khai Botkeep.


## 1.3.1 — 2026-12-05
- Đổi dashboard sang glassmorphism sáng/tối: nền gradient, thẻ kính mờ, sidebar và topbar nổi, nút gradient, biểu đồ và cửa sổ chi tiết đồng bộ màu.
- Giữ biểu mẫu và nội dung đọc có bề mặt đục; hỗ trợ fallback không có backdrop-filter, chế độ giảm độ trong suốt, reduced motion và forced colors; không thêm tài nguyên từ CDN.
- Thêm npm run test:ui dùng Chromium-family qua DevTools (không thêm npm dependency) để thử đăng nhập, theme sáng/tối, Kanban, chi tiết và màn hình 375px bằng dữ liệu mẫu.
- Giữ nút đăng xuất trên điện thoại; lấy phiên bản ở diagnostics từ package.json để tránh lệch giữa các bản vá.
- Không đổi API Bridge, khóa AI, quy trình xử lý nhiệm vụ hoặc schema SQLite. Kiểm thử Windows local trước khi triển khai Botkeep.


## 1.3.0 — 2026-12-05
- Thiết kế lại dashboard theo hệ thống giao diện mới: nền sáng premium, sidebar tối, typography rõ ràng, responsive và chế độ sáng/tối; thêm SVG icon tự chứa, không CDN hoặc framework frontend.
- Nâng cấp các trang Tổng quan, Nhiệm vụ, Lịch sử, Đội ngũ AI, Hoạt động, Phân tích và Hệ thống; hiển thị Kanban hoặc bảng danh sách, nhóm AI, biểu đồ công việc, cảnh báo, tiến độ và dòng hội thoại dạng ngăn kéo.
- Bổ sung bảng `conversation_meta` trong SQLite (migration tự động): tên nhiệm vụ, mức ưu tiên cao/vừa/thấp, ghim và ghi chú nội bộ. Dữ liệu giữ nguyên sau khởi động lại; không đổi mã Muse hoặc hợp đồng API hiện có.
- Mở rộng tìm kiếm cả tên/ghi chú/nội dung; lọc theo độ ưu tiên và ghim, sắp xếp mới/cũ/ưu tiên; xuất CSV theo bộ lọc. Bảo vệ thay đổi metadata bằng session và CSRF, kiểm tra độ dài/kiểu dữ liệu.
- Bổ sung mẫu nhiệm vụ nhanh, giao tiếp tiếp, hủy, chuẩn bị giao lại nhiệm vụ lỗi, phím tắt, trạng thái rỗng, bảng Kanban và thông báo lỗi rõ ràng.
- Bổ sung kiểm thử API, metadata migration, quyền cập nhật, tìm kiếm, sắp xếp, xuất CSV, cấu trúc giao diện và kiểm thử hồi quy.
- **Chưa triển khai Botkeep**: bắt buộc CI đạt cả Node 22/24 rồi chạy test trên Windows local trước khi chuyển máy chủ.


## 1.2.0 — 2026-12-05
- Nâng cấp giao diện dashboard chuyên nghiệp, responsive: trang Tổng quan, Nhiệm vụ, Lịch sử, Phân tích, Hoạt động và Hệ thống, các bảng, thẻ trạng thái, biểu đồ theo ngày, cảnh báo và giao diện sáng/tối.
- Bổ sung tìm kiếm toàn nội dung hội thoại, lọc trạng thái/AI, phân trang có tổng số chính xác, lịch sử đã đóng riêng, mẫu giao việc nhanh và xuất CSV có phòng ngừa CSV formula injection.
- Bổ sung API quản trị qua session: trends, activity, diagnostics và CSV export; tất cả yêu cầu đăng nhập dashboard. Không thay đổi giao thức/khóa API của các Muse.
- Bổ sung báo cáo số nhiệm vụ 24 giờ, các tin Discord chờ gửi, nhiệm vụ chờ lâu, dòng hoạt động mới nhất từ SQLite; không giả định AI thực sự đang suy luận chỉ từ tín hiệu kết nối.
- Bổ sung kiểm thử an toàn của dữ liệu CSV, thống kê, lọc nhiều điều kiện, quyền truy cập API và tính nhất quán của các thành phần UI.
- Giữ yêu cầu chạy đầy đủ kiểm thử CI và kiểm thử Windows local trước khi triển khai Botkeep.


## 1.1.1 — 2026-12-05
- Fix giao diện dashboard: các lệnh tạo/giao tiếp/hủy nhiệm vụ không bị bỏ qua khi tác vụ tự tải trạng thái đang chạy, tránh báo thành công sai.
- Giữ những trang lịch sử đã tải khi hệ thống làm mới dữ liệu sau mỗi 12 giây và cho phép tải thêm lịch sử hội thoại.
- Thêm kiểm thử tích hợp chạy ứng dụng thật qua HTTP, thực hiện đăng nhập, giao việc, Muse nhận/hoàn thành, khởi động lại và xác minh SQLite bền vững.
- Thêm GitHub Actions kiểm tra mã nguồn trên Node 22/24; đây là bước kiểm thử trước khi triển khai Botkeep.


## 1.1.0 — 2026-12-05
- Thêm dashboard web responsive tại `/dashboard`: đăng nhập quản trị riêng, tổng quan 3 AI, thống kê công việc, danh sách/lịch sử hội thoại, xem kết quả, tạo/giao tiếp và hủy nhiệm vụ.
- Tái sử dụng Bridge và SQLite hiện tại; thêm truy vấn tổng quan và phân trang lịch sử, không đổi schema dữ liệu cũ hay giao thức kết nối Muse. Tên hiển thị không dùng mã nội bộ.
- Bảo mật dashboard bằng mật khẩu riêng, cookie phiên HttpOnly/SameSite=Strict (Secure trên production), thời hạn phiên 12 giờ, kiểm tra CSRF cho hành động ghi, giới hạn thử mật khẩu và chính sách CSP; không đưa khóa API, Discord token, lease token ra giao diện.
- Hỗ trợ Botkeep.cloud: `SERVER_PORT` được ưu tiên khi nền tảng cấp, tự bind `0.0.0.0` nếu SERVER_PORT được cấp và HOST chưa đặt; vẫn giữ cài đặt local mặc định. Có hướng dẫn deploy từ GitHub, HTTPS, lưu SQLite bền vững và chuyển Muse khỏi Tailscale.
- Thêm kiểm thử đăng nhập/quyền, API giao việc/hủy, phân trang, bật/tắt dashboard và tương thích Bridge.


## 1.0.6 — 2026-12-05
- Loại bỏ mã định danh `muse-01/02/03` và bí danh cũ `AI_01/02/03` khỏi mọi kết quả do Hub hiển thị trong Discord (tin nhắn bot một/ba tài khoản, webhook, embed, `!status`, `!show` và thông báo dự phòng).
- Chuyển đổi ngay cả nội dung tự do do Muse tạo; gộp hiển thị lặp `AI Lập Trình (muse-02)` thành `AI Lập Trình`. Chuyển đổi trước khi chia tin nhắn dài; giữ nguyên nội dung gốc trong SQLite/REST để bảo toàn ngữ cảnh và tính tương thích.
- Làm sạch mã cũ ở đầu ra lệnh `npm run ctl` và bản `npm run demo`. Các tên mã nội bộ vẫn dùng cho giao thức/connector; giữ nguyên API, khóa, dữ liệu, quyền và cơ chế định tuyến.
- Bổ sung kiểm thử đổi tên, webhook, bot riêng/bot dùng chung, trạng thái và fallback khi thiếu quyền; cập nhật tài liệu hướng dẫn các Muse không tự giới thiệu bằng mã kỹ thuật.


## 1.0.5 — 2026-12-04
- Đổi tên ba biến khóa của Hub thành `AI_QUAN_LY_KEY`, `AI_LAP_TRINH_KEY`, `AI_KIEM_DUYET_KEY`, khớp tên vai trò và cú pháp biến môi trường của Node.js.
- Ưu tiên biến mới có giá trị; tiếp tục đọc từng biến `MUSE_01_KEY`, `MUSE_02_KEY`, `MUSE_03_KEY` tương ứng khi biến mới còn trống. Giữ nguyên giá trị khóa, danh tính API, dữ liệu và cấu hình Discord.
- Cập nhật `.env.example`, `npm run init` và tài liệu. Khởi tạo mới sinh bốn khóa riêng biệt; file `.env` đã tồn tại vẫn được giữ nguyên.
- Thêm `npm run rotate-owner` để thay riêng `OWNER_API_KEY` ngay trên máy chạy Hub, không in khóa ra màn hình. Ghi tệp bằng thay thế nguyên tử, giữ các cấu hình khác và cần khởi động lại để áp dụng.
- Bổ sung kiểm thử cấu hình mới/cũ, khởi tạo không ghi đè và đổi khóa quản trị không làm thay đổi khóa AI hoặc token Discord.

## 1.0.4 — 2026-12-04
- Đổi tên hiển thị thành **AI Quản Lý**, **AI Lập Trình**, **AI Kiểm Duyệt** trong bảng trạng thái, hướng dẫn, chi tiết nhiệm vụ, nhãn trả lời và tên webhook.
- Việt hóa thông báo do Hub tạo, lỗi cấu hình/API, nhật ký khởi động, hướng dẫn kết nối và bản chạy thử. Hiển thị trạng thái hội thoại bằng tiếng Việt.
- Nhận lệnh bằng tên như `@AI Lập Trình <nội dung>` và `!reply ID AI Kiểm Duyệt <nội dung>`. API nhận tên này trong `target` và `followups[].to`; vẫn nhận cách gọi cũ.
- Chuẩn hóa tên trước khi kiểm tra người nhận, gồm chữ hoa/thường, dấu Unicode và khoảng trắng, đồng thời giữ kiểm tra không tự giao việc cho chính mình.
- Giữ nguyên mã nội bộ, khóa xác thực, tên biến môi trường, đường dẫn API và dữ liệu đang có; không cần chuyển đổi hay xóa cơ sở dữ liệu.
- Tên hồ sơ của các tài khoản bot Discord được quản lý riêng trên Discord; bản cập nhật đổi nhãn của Hub và hướng dẫn đặt đúng ba tên mới.

## 1.0.3 — 2026-12-04
- Run three Discord bot identities in one Hub process, using the same Bridge, durable queue and Muse API keys. Preserve the existing single-bot configuration.
- Add per-agent Discord tokens; allow the old `DISCORD_TOKEN` to remain the Manager token. Reject incomplete or duplicate three-bot configurations without exposing secrets.
- Route real Discord mentions to the corresponding Muse. Keep a single Manager command listener and a single delivery loop to prevent duplicate intake and output.
- Post each Agent's results through its own bot. Preserve chronological delivery for available bots; retain failed deliveries for retry without blocking other bots behind an unavailable sender.
- Keep webhook identity support in single-bot mode. In three-bot mode, ignore the webhook and retain a separate label for system messages sent by Manager.
- Clean up all clients on partial startup failure, await asynchronous disconnects on shutdown, and prevent late callbacks from writing after shutdown.
- Document Windows migration, role-specific connector instructions, and a four-turn Manager → Developer → Reviewer → Manager test. Actual Muse wake-up hooks remain platform-specific and must be verified for each account.
- Add configuration, routing, delivery and lifecycle regression tests with simulated Discord clients. Live Discord credentials and Muse hooks still require user-side integration testing.

## 1.0.2
- Replace noisy acceptance messages and UUID prefixes with Discord reaction feedback and clean Agent responses.
- Add Vietnamese embeds for status, help, task detail and cancellation, with plain-text fallback for missing permissions.
- Add `!show` for the latest Discord conversation or a reply to the original request. Preserve existing commands and API contracts.
- Track reaction state in SQLite; group completion respects pending/failed tasks. Add native replies in bot mode and preserve webhook identities.
- Preserve existing environment variables and data. Add seven mock Discord UI regression tests alongside nine existing core tests.

## 1.0.1
- Rename project and npm package to Muse AI Hub. Update documentation, startup banner and Discord system label.
- Use the new connector config directory, with a fallback to the legacy directory to preserve existing credentials.
- Keep API routes, agent IDs, environment variables and database path unchanged.

## 1.0.0
- Independent Discord bot and REST bridge for three Muse accounts.
- SQLite durable task queues, shared per-conversation context, agent followups, lease renewal/retries, owner cancellation and bounded turns.
- Owner CLI, mock demo and automated core tests.
- Python transport connector and Muse hook setup instructions.
- Discord gateway and actual Muse hooks still require live integration testing.
