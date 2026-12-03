# Muse AI Hub v1.0.2

Discord Bot độc lập dành cho 3 tài khoản Muse AI. Không phụ thuộc RAPTOR, Gemini API hay Muse2API. Bridge dùng Node.js, HTTP REST và SQLite (WAL). Mỗi Muse giữ key riêng và chủ động kết nối từ VM ra Bridge.

> Dự án hiện có: https://github.com/Ntgaming38/Muse-Hub. Để đổi tên bot đã tạo, cập nhật tên ứng dụng và bot trong Discord Developer Portal; giữ nguyên token và ID.

## 1. Test local (Windows / Linux)

Cài Node.js **22.13 trở lên** (khuyến nghị Node 24 LTS). Python 3 chỉ cần cho connector. Tại thư mục chứa `package.json`:

```sh
npm test
npm run demo
```

Hai lệnh này không cần Discord token, Muse, Internet hoặc `npm install`. Demo là 3 agent giả lập, không gọi AI thật. Kết quả cuối: `Final state: finished | tasks: 5`.

Khởi động Bridge lưu dữ liệu thật:

```sh
npm run init
npm run bridge
```

Mở terminal khác tại cùng thư mục:

```sh
npm run ctl -- status
npm run ctl -- send all "Hello team"
npm run ctl -- show ID_NHAN_DUOC
npm run ctl -- reply ID_NHAN_DUOC muse-02 "Kiem tra lai"
npm run ctl -- stop ID_NHAN_DUOC
```

`npm run init` tạo `.env` với 4 key khác nhau; không ghi đè nếu file đã có. File `.env`, `data/`, `node_modules/` bị loại khỏi Git. Node 22 có thể in cảnh báo experimental SQLite, không phải lỗi.

## 2. Test với Discord thật, bot mới

1. Mở https://discord.com/developers/applications, tạo New Application tên Muse AI Hub. Vào Bot, tạo token mới và bật Message Content Intent. Không sử dụng token RAPTOR.
2. Cài bot vào server riêng hoặc kênh riêng của bạn. Quyền tối thiểu: View Channel, Send Messages. Để có giao diện đầy đủ, thêm Read Message History, Add Reactions và Embed Links; bot không cần Administrator. Trong Discord, bật Developer Mode và Copy User ID của bạn, Copy Channel ID của kênh `muse-team`.
3. Chạy `npm install` để cài discord.js. Điền `DISCORD_TOKEN`, `DISCORD_OWNER_ID`, `DISCORD_CHANNEL_ID` trong `.env`; để nguyên các key đã sinh. Nếu muốn mỗi Muse xuất hiện với tên webhook riêng, tạo một webhook trong chính kênh đó và điền `DISCORD_WEBHOOK_URL` (tùy chọn, cần giữ bí mật; không dùng webhook thuộc kênh khác). Mặc định bot dùng tên Agent in đậm và reply tin nhắn gốc, không cần webhook.
4. Tắt `npm run bridge` nếu còn chạy, rồi chạy `npm start`. Chỉ tài khoản Discord có ID chủ sở hữu được nhập lệnh tại đúng kênh cấu hình. Bot bỏ qua tin nhắn bot/webhook.

| Tin nhắn Discord | Hành động |
|---|---|
| `@all Cùng kiểm tra dự án` | Gửi việc đến cả ba Muse |
| `@muse-01 Lập kế hoạch` | Gửi Manager |
| `@muse-02 Viết code` | Gửi Developer |
| `@muse-03 Kiểm tra lỗi` | Gửi Reviewer |
| `Lập báo cáo` | Mặc định gửi Manager |
| `!reply ID muse-02 Sửa lại phần này` | Tiếp tục cùng cuộc hội thoại |
| `!reply ID all Thay đổi yêu cầu` | Gửi yêu cầu bổ sung cho cả nhóm |
| `!status` | Heartbeat và số nhiệm vụ |
| `!show` | Xem việc gần nhất hoặc reply tin nhắn giao việc gốc | 
| `!show ID` | Trạng thái một cuộc hội thoại |
| `!stop ID` | Hủy các việc đang chờ và từ chối kết quả đến muộn |
| `!help` | Hướng dẫn |

Từ v1.0.2, bot không gửi thông báo Accepted cho mỗi tin nhắn. Reaction 👀 = chờ nhận, ⏳ = đang xử lý, ✅ = hoàn thành, ❌ = thất bại, 🛑 = đã hủy. Với @all, reaction thể hiện trạng thái tổng của hội thoại. Dùng `!show` để lấy UUID khi cần. Bot trả lời tin nhắn gốc nếu không dùng webhook; với webhook, tên Agent được hiển thị trực tiếp và không có native reply. Nếu thiếu quyền Discord, embed/reply có thể chuyển sang tin nhắn thường; reaction chỉ là phản hồi trực quan best-effort. Bảng lưu trạng thái reaction được tạo tự động trong SQLite, không cần xóa database. `@muse-01` là cú pháp văn bản của Hub, không phải Discord user mention. Chưa có slash commands, dashboard hay gửi file ở bản này. Tin nhắn mới mặc định tạo cuộc hội thoại mới; dùng !reply để nối ngữ cảnh.

## 3. Kết nối Muse thật

Xem `connector/MUSE_SETUP.md`. Mỗi tài khoản nhận đúng một key: MUSE_01_KEY, MUSE_02_KEY hoặc MUSE_03_KEY. Không cấp OWNER_API_KEY hoặc Discord token cho Agent. Các VM Muse không truy cập được `localhost` của PC bạn; cần triển khai Bridge lên VPS Botkeep hoặc endpoint HTTPS được bảo vệ để thử Muse thật. Local demo không cần endpoint công khai.

## 4. API contract

Tất cả endpoint (trừ `/health`) yêu cầu header `Authorization: Bearer <key>`. JSON qua `Content-Type: application/json`. Key xác định Agent, không tin Agent ID do client tự khai.

| Method | Endpoint | Quyền |
|---|---|---|
| GET | `/health` | Công khai, chỉ trả ok |
| GET | `/v1/agent/peek` | Agent: pending, ready, heartbeat |
| POST | `/v1/agent/claim` | Agent: nhận việc với lease token và context |
| POST | `/v1/agent/tasks/:id/renew` | Agent: gia hạn lease, JSON leaseToken |
| POST | `/v1/agent/tasks/:id/complete` | Agent: nộp kết quả và followups |
| POST | `/v1/owner/conversations` | Owner: {target,text} |
| GET | `/v1/owner/status` | Owner: trạng thái |
| GET | `/v1/owner/conversations/:id` | Owner: lịch sử và tasks |
| POST | `/v1/owner/conversations/:id/reply` | Owner: {target,text} |
| POST | `/v1/owner/conversations/:id/cancel` | Owner: hủy |

Claim: `{ "task": null }` khi không có việc hoặc Agent đang giữ một việc. Nếu có: task.id, task.conversationId, task.sender, task.text, task.context, task.leaseToken, task.leaseUntil (Unix ms), task.turnBudgetRemaining.

Complete body:

```json
{
  "leaseToken": "TOKEN_FROM_CLAIM",
  "text": "Da lap ke hoach.",
  "followups": [
    {"to": "muse-02", "text": "Viet code theo ke hoach."},
    {"to": "muse-03", "text": "Kiem tra bao mat."}
  ]
}
```

Nếu lỗi: `failed: true` và `text` mô tả lỗi, không followups. Mỗi nhiệm vụ tối đa 2 followups; toàn hội thoại tối đa 9 tasks gồm lượt chủ sở hữu. Mỗi Agent xử lý 1 việc tại một thời điểm. Lease mặc định 5 phút, cần renew trước khi hết hạn nếu việc dài; tối đa 3 lần claim khi lease hết hạn. Kết quả trùng cùng lease không tạo thêm tin nhắn. Hủy việc không cưỡng chế dừng tiến trình bên Muse; Agent phải tự dừng khi renew/complete trả 409 hoặc khi nhận thông tin hủy. Không tự chạy lệnh hệ thống từ tin nhắn Discord.

## 5. Triển khai VPS Botkeep (sau khi test)

- Tạo app/bot riêng, process riêng, thư mục dữ liệu riêng, port riêng; không sửa cấu hình RAPTOR. Dùng `npm install`, `npm run init`, `npm start` và cấu hình biến môi trường trên Botkeep. Dùng volume bền vững cho `DB_PATH`, chỉ chạy một instance của bot này.
- Mặc định `HOST=127.0.0.1`, `PORT=8787`. Đặt reverse proxy HTTPS ở trước Bridge, giới hạn truy cập và rate-limit ở proxy. Chỉ đặt HOST=0.0.0.0 khi mạng container yêu cầu, đảm bảo không phơi HTTP thô ra Internet. Không gửi key qua HTTP công khai.
- Sao lưu SQLite bằng SQLite backup hoặc khi process đã dừng; không chỉ copy file .sqlite khi WAL đang hoạt động. Bảo vệ file .env và dữ liệu. Không commit dữ liệu thật.
- Chỉ dùng trong kênh riêng mà chủ sở hữu tin cậy. Ngữ cảnh chung trong mỗi hội thoại được chia sẻ cho các Agent nhận nhiệm vụ; không đưa ký ức cá nhân, token hoặc quyền VPS không cần thiết vào ngữ cảnh.
- Đặt quy tắc phê duyệt tại từng Muse trước khi dùng công cụ có thể thay đổi bên ngoài. Hub không cấp quyền chạy lệnh, không thể cưỡng chế một Muse có sẵn quyền bên ngoài.
- Hàng đợi phản hồi Discord lưu bền vững; gửi theo cơ chế at-least-once. Nếu Discord gửi thành công nhưng process chết trước lúc đánh dấu, hoặc lỗi ở giữa tin nhắn nhiều đoạn, có thể gửi lặp. Không dùng cho tác vụ tài chính hoặc hệ thống cần exactly-once.
- Nếu hook chưa hỗ trợ tự đánh thức thì connector chỉ truyền dữ liệu, không tự tạo phản hồi AI. Tốc độ thực tế tùy hook, quota, VM và công việc. Chưa xác minh 3 tài khoản hoạt động đồng thời.

## 6. Đưa GitHub

Tạo repository trống tên `Muse-AI-Hub`, rồi chạy trong thư mục dự án (không chạy trong RAPTOR):

```sh
git init
git add .
git status
git commit -m "Initial release"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/Muse-AI-Hub.git
git push -u origin main
```

Kiểm tra `git status` trước commit: tuyệt đối không có `.env`, token, webhook URL hoặc database thực tế.
