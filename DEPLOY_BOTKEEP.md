# Triển khai Muse AI Hub v1.2.0 trên Botkeep.cloud

Muse AI Hub là **một ứng dụng Node.js**: cùng tiến trình chạy bot Discord, REST Bridge cho ba Muse và dashboard quản trị. Không cần thêm proxy/VPS riêng nếu Botkeep cấp HTTPS domain cho ứng dụng.

## 0. Điều kiện trước khi triển khai

1. Xác minh GitHub Actions trên `main` đã chạy xanh cả **Node.js 22 và Node.js 24**, bao gồm `npm test`, `npm run smoke`, `npm run demo`.
2. Đảm bảo đã có phương án **lưu SQLite bền vững** và sao lưu dữ liệu.
3. Chuẩn bị HTTPS domain, các biến Environment/Secrets, không chia sẻ khóa qua chat.
4. Dừng Hub trên Windows hoặc có kế hoạch chuyển đổi rõ ràng, không cho hai Hub đồng thời nhận cùng nhiệm vụ.

Không deploy nếu bài kiểm thử chưa đạt hoặc chưa xác nhận lưu trữ bền vững.

## 1. Đưa mã từ GitHub vào Botkeep

- Trên Botkeep tạo workload **Node.js**, chọn **GitHub** và liên kết repository **https://github.com/Ntgaming38/Muse-Hub** — nhánh **main**.
- Chọn Node.js **22.13+** (ưu tiên Node 24 nếu Botkeep cung cấp); thư mục gốc là nơi chứa package.json.
- Cài phụ thuộc theo cơ chế Botkeep hỗ trợ, tương đương `npm ci`. **Start command: `npm start`**. Không cần bước build frontend: giao diện HTML/CSS/JS đã nằm trong `public/dashboard/`.
- Botkeep gán **SERVER_PORT** cho ứng dụng HTTP. Hub ưu tiên SERVER_PORT thay vì PORT. Đặt `HOST=0.0.0.0` (hoặc để trống HOST nếu Botkeep cấp SERVER_PORT).
- Trong mục **Domains**, bật HTTPS routing cho workload. Chỉ dùng URL HTTPS để cấu hình các Muse và đăng nhập quản trị.

Tài liệu chính thức: https://botkeep.cloud/docs/github · https://botkeep.cloud/docs/hosting · https://botkeep.cloud/docs/nodejs

## 2. Biến môi trường: điền trong panel Botkeep (KHÔNG commit GitHub)

| Biến | Ý nghĩa |
|---|---|
| `NODE_ENV=production` | Bật Secure cookie cho dashboard |
| `HOST=0.0.0.0` | Nhận HTTP từ mạng ứng dụng Botkeep |
| `SERVER_PORT` | **Không tự đặt** nếu Botkeep đã cấp; được ưu tiên hơn PORT |
| `DB_PATH` | Đường dẫn file SQLite trên **persistent volume** thực, không đoán tên mount |
| `DASHBOARD_PASSWORD` | Mật khẩu riêng của dashboard, ít nhất 16 ký tự; nên dùng chuỗi ngẫu nhiên dài hơn |
| `OWNER_API_KEY` | Khóa quản trị API Hub, khác mật khẩu dashboard |
| `AI_QUAN_LY_KEY` | Khóa riêng của AI Quản Lý |
| `AI_LAP_TRINH_KEY` | Khóa riêng của AI Lập Trình |
| `AI_KIEM_DUYET_KEY` | Khóa riêng của AI Kiểm Duyệt |
| `DISCORD_TOKEN` | Token bot AI Quản Lý hiện có (hoặc dùng DISCORD_01_TOKEN) |
| `DISCORD_02_TOKEN`, `DISCORD_03_TOKEN` | Chỉ bắt buộc nếu chuyển sang ba bot Discord |
| `DISCORD_OWNER_ID`, `DISCORD_CHANNEL_ID` | ID chủ sở hữu và kênh Discord |

**Không nhập key/token vào dashboard hoặc gửi vào chat.** Nếu sao chép khóa cũ trên PC sang Botkeep, các connector Muse tiếp tục sử dụng giá trị khóa cũ. Nếu tạo khóa mới, từng Muse phải cập nhật đúng khóa mới tương ứng.

Nếu chưa có `DASHBOARD_PASSWORD`, Hub vẫn chạy Bridge và Discord, nhưng dashboard trả 503 để tránh có giao diện quản trị không mật khẩu.

**SQLite:** Botkeep có thể thay thế vùng file ứng dụng lúc redeploy. Hãy xác nhận đường dẫn persistent volume trong panel và đặt `DB_PATH` tới volume đó. Dùng chức năng backup của Botkeep hoặc cơ chế backup SQLite an toàn; không coi thư mục source Git là nơi lưu dữ liệu bền vững.

## 3. Chuyển từ Windows sang Botkeep, tránh chia đôi hàng đợi

1. Trên PC, **dừng Muse AI Hub** đang chạy (`Ctrl+C`). Không khởi động hai instance với cùng token Discord và hai SQLite độc lập.
2. Nếu muốn giữ **hàng đợi/lịch sử**, sao lưu/migrate file `data/hub.sqlite` khi tiến trình đã dừng; chọn file database thật theo `DB_PATH`. Không chỉ copy file .sqlite khi WAL đang hoạt động. Kiểm tra dữ liệu sau khi chuyển vào persistent volume của Botkeep.
3. Đặt lại **đúng bốn key** và các token Discord/ID từ `.env` cũ trong **Environment/Secrets** của Botkeep (không upload `.env` lên GitHub).
4. Deploy một tiến trình Node.js trên Botkeep. Xem Console có dòng `Cầu nối đang lắng nghe` và bot Discord đăng nhập thành công.
5. Mở `https://TEN-MIEN-CUA-BAN/health` → mong đợi `{"ok":true}`.
6. Mở `https://TEN-MIEN-CUA-BAN/dashboard` → đăng nhập bằng `DASHBOARD_PASSWORD`, thử xem ba AI và lịch sử.
7. Trên từng tài khoản Muse, đặt lại `MUSE_BRIDGE_URL=https://TEN-MIEN-CUA-BAN` (không kèm `/dashboard` hoặc `/health`). Dùng connector hiện tại thử `peek` trước khi nhận nhiệm vụ.
8. Khi `/health`, `peek`, phản hồi Discord và lịch sử đều ổn định, **có thể bỏ Tailscale**. Không còn phụ thuộc Windows luôn bật để Hub hoạt động.

Nếu bạn đang dùng bot Discord một tài khoản, Console chỉ in **AI Quản Lý** là đúng; hai Muse khác vẫn xử lý qua Bridge với API key. Nếu muốn cả ba Discord bot online, cấp ba token khác nhau như README mô tả.

## 4. Lưu ý bảo mật

- Không mở HTTP công khai không TLS; chỉ dùng HTTPS của Botkeep trong mục Domains.
- URL `/health` công khai chỉ trả `{"ok":true}`; endpoint Muse đòi đúng khóa API, còn dashboard đăng nhập bằng mật khẩu riêng và phiên web.
- Chỉ cấp cho từng Muse **khóa của chính Muse đó**; không cấp `OWNER_API_KEY`, `DASHBOARD_PASSWORD` hoặc token Discord cho Muse.
- Khuyến nghị giới hạn truy cập giao diện quản trị ở lớp nền tảng nếu Botkeep hỗ trợ.
- Session dashboard nằm trong RAM nên phải đăng nhập lại sau mỗi lần restart/deploy.
- **Link GitHub chỉ đủ lấy mã nguồn.** Tự triển khai vẫn cần kết nối GitHub trên Botkeep, quyền deploy, các biến Environment/Secrets và đường dẫn lưu dữ liệu an toàn.
