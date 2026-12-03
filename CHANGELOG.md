# Changelog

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
