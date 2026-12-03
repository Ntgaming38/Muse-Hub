# Muse AI Hub v1.0.3

Hub độc lập dành cho 3 tài khoản Muse AI, hỗ trợ một bot dùng chung hoặc ba bot Discord riêng. Cả ba bot chạy trong **một chương trình, một Bridge và một cơ sở dữ liệu** trên PC hoặc VPS; không cần ba VPS. Không phụ thuộc RAPTOR, Gemini API hay Muse2API. Bridge dùng Node.js, HTTP REST và SQLite (WAL). Mỗi Muse giữ key riêng và chủ động kết nối từ VM ra Bridge.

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

## 2. Cấu hình Discord

Cài bot qua [Discord Developer Portal](https://discord.com/developers/applications). Chỉ dùng các bot dành riêng cho Muse AI Hub. Tài khoản chủ sở hữu được phép giao việc trong đúng kênh đã cấu hình; tin nhắn từ bot và webhook không được nhập lại thành lệnh mới.

### Một bot dùng chung (tương thích cấu hình cũ)

1. Tạo một ứng dụng và bot tên Muse AI Hub; bật **Message Content Intent** trên trang Bot.
2. Mời bot vào server. Trong kênh dùng Hub, cấp **View Channel (Xem kênh)**, **Send Messages (Gửi tin nhắn)**, **Read Message History (Đọc lịch sử tin nhắn)**, **Add Reactions (Thêm biểu cảm)** và **Embed Links (Nhúng liên kết)** để có đầy đủ giao diện. Không cần Administrator.
3. Điền `DISCORD_TOKEN`, `DISCORD_OWNER_ID` và `DISCORD_CHANNEL_ID` trong `.env`. Để trống các biến `DISCORD_01_TOKEN`, `DISCORD_02_TOKEN`, `DISCORD_03_TOKEN` nếu chỉ dùng một bot. Giữ nguyên bốn API key của Hub.
4. Nếu muốn dùng webhook để hiển thị tên Agent, điền `DISCORD_WEBHOOK_URL` của chính kênh đó; đây là tùy chọn. Mặc định bot ghi tên Agent và reply tin nhắn gốc.

### Ba bot riêng trên cùng một PC/VPS

Có thể giữ bot cũ làm Manager, chỉ tạo thêm hai ứng dụng/bot rồi mời cả ba vào cùng server và kênh.

| Bot Discord | Agent | Token của bot | Key dành cho connector Muse |
|---|---|---|---|
| Muse Manager | `muse-01` | `DISCORD_01_TOKEN`, hoặc `DISCORD_TOKEN` cũ | `MUSE_01_KEY` |
| Muse Developer | `muse-02` | `DISCORD_02_TOKEN` | `MUSE_02_KEY` |
| Muse Reviewer | `muse-03` | `DISCORD_03_TOKEN` | `MUSE_03_KEY` |

Cấp năm quyền ở trên cho cả ba bot tại kênh cấu hình. Manager là đầu mối nhận lệnh và cần bật **Message Content Intent**; hai bot Developer/Reviewer chỉ gửi kết quả nên không cần bật intent này. Tên và avatar hiển thị là hồ sơ bot thực tế trong Discord, cần đặt riêng trong Developer Portal.

Nếu giữ bot cũ làm Manager, giữ dòng `DISCORD_TOKEN` hiện có, rồi thêm vào `.env` trên máy chạy Hub:

```dotenv
# Dùng token Manager cũ trong DISCORD_TOKEN khi để trống dòng này.
DISCORD_01_TOKEN=
DISCORD_02_TOKEN=TOKEN_BOT_DEVELOPER
DISCORD_03_TOKEN=TOKEN_BOT_REVIEWER
```

Các giá trị `TOKEN_BOT_...` chỉ là chỗ giữ chỗ; thay bằng token thực trong `.env`, không đăng chúng vào GitHub hoặc chat. Nếu muốn khai báo rõ cả ba, đặt token Manager ở `DISCORD_01_TOKEN`; giá trị đó được ưu tiên hơn `DISCORD_TOKEN`.

Khi có bất kỳ token mới nào, Hub yêu cầu **đủ ba token khác nhau**, kể cả Manager lấy từ biến cũ. Cấu hình thiếu hoặc trùng bị từ chối để tránh chạy nhầm danh tính. Chế độ ba bot bỏ qua `DISCORD_WEBHOOK_URL`, gửi kết quả bằng đúng tài khoản bot tương ứng. Các key `MUSE_01_KEY`, `MUSE_02_KEY`, `MUSE_03_KEY`, Bridge URL và dữ liệu đang có vẫn dùng tiếp.

Chạy **một** instance Hub, không mở ba bản sao chương trình. Chỉ Manager tiếp nhận lệnh; một vòng gửi kết quả chung chọn đúng bot theo Agent. Cách này tránh ba bot cùng tạo việc hoặc cùng gửi một kết quả. Lệnh quản lý, phản hồi trạng thái và thông báo hệ thống đi qua Manager.

### Khởi động và sử dụng

Tại thư mục chứa `package.json`, cài dependency bằng `npm ci`. Tắt Bridge/Hub cũ bằng `Ctrl+C` trước khi chạy:

```sh
npm start
```

Nếu chạy local, giữ terminal này và máy tính hoạt động. Tailscale Serve chạy nền không thay thế tiến trình Node. Xem phần 6 khi cập nhật từ bản cũ.

| Tin nhắn Discord | Hành động |
|---|---|
| `@all Cùng kiểm tra dự án` | Tạo ba nhiệm vụ ban đầu, mỗi Muse nhận một việc |
| `@muse-01 Lập kế hoạch` | Gửi Manager bằng cú pháp văn bản của Hub |
| `@muse-02 Viết code` | Gửi Developer bằng cú pháp văn bản của Hub |
| `@muse-03 Kiểm tra lỗi` | Gửi Reviewer bằng cú pháp văn bản của Hub |
| Nhắc trực tiếp bot ở đầu tin nhắn, rồi nhập yêu cầu | Định tuyến theo tài khoản bot được chọn trong Discord |
| `Lập báo cáo` | Mặc định gửi Manager |
| `!reply ID muse-02 Sửa lại phần này` | Tiếp tục cùng cuộc hội thoại |
| `!reply ID all Thay đổi yêu cầu` | Gửi yêu cầu bổ sung cho cả nhóm |
| `!status` | Heartbeat và số nhiệm vụ của các Muse |
| `!show` | Xem việc gần nhất hoặc reply tin nhắn giao việc gốc |
| `!show ID` | Trạng thái một cuộc hội thoại |
| `!stop ID` | Hủy các việc đang chờ và từ chối kết quả đến muộn |
| `!help` | Hướng dẫn |

`@muse-01` là văn bản gõ nguyên dạng; nhắc bot thật là chọn tài khoản bot trong danh sách gợi ý Discord. Trong chế độ ba bot, nhắc đúng một bot ở đầu tin nhắn để giao riêng; dùng `@all` khi muốn giao cả nhóm.

Bot không gửi thông báo Accepted cho mỗi tin nhắn. Reaction 👀 = chờ nhận, ⏳ = đang xử lý, ✅ = hoàn thành, ❌ = thất bại, 🛑 = đã hủy. Reaction thể hiện trạng thái tổng của hội thoại; `!show` cung cấp ID khi cần. Kết quả trả lời tin nhắn gốc, trừ chế độ một bot có webhook. Nếu thiếu quyền, embed/reply có thể chuyển sang tin nhắn thường; reaction là phản hồi trực quan best-effort. Không cần xóa database khi nâng cấp. Chưa có slash commands, dashboard hay gửi file ở bản này. Tin nhắn mới mặc định tạo cuộc hội thoại mới; dùng `!reply` để nối ngữ cảnh.

## 3. Kết nối và phối hợp ba Muse thật

Xem [connector/MUSE_SETUP.md](connector/MUSE_SETUP.md) để cấu hình từng tài khoản và kiểm thử chuỗi **Manager → Developer → Reviewer → Manager**.

Mỗi tài khoản nhận đúng một key: `MUSE_01_KEY`, `MUSE_02_KEY` hoặc `MUSE_03_KEY`. Không cấp `OWNER_API_KEY` hoặc Discord token cho Muse. Cả ba dùng **cùng Bridge URL**; key quyết định danh tính và hàng đợi. VM Muse không truy cập được `localhost` của PC bạn. Dùng endpoint HTTPS của Hub mà từng VM thực sự truy cập được, như Tailscale Serve khi cả hai phía có tuyến tailnet phù hợp hoặc HTTPS trên VPS.

Nếu đường tailnet của nền tảng Muse yêu cầu proxy, cấu hình connector dùng đúng proxy đó. Không tự thêm hostname vào `NO_PROXY`: làm vậy có thể bỏ qua tuyến đang hoạt động. Kiểm tra `/health` và `peek` bằng chính Python/đường mạng sẽ chạy hook; trình duyệt truy cập được chưa chứng minh script cũng truy cập được. Giữ kiểm tra chứng chỉ TLS.

Ba bot online chỉ xác nhận các kết nối Discord. `!status` có heartbeat chỉ xác nhận Muse đã gọi Bridge. **Tự nhận việc và suy luận cần hook thật trên từng tài khoản Muse**, không được tạo ra chỉ bằng bot token hay kết nối SSE.

Hub đã hỗ trợ `followups`: khi một Muse nộp kết quả, nó có thể tạo nhiệm vụ cho Muse khác trong cùng hội thoại, kèm ngữ cảnh chung. Viết tên bot trong phần trả lời không tự tạo nhiệm vụ. `@all` cũng chỉ tạo ba nhiệm vụ ban đầu, không tự thiết lập lượt phản biện và tổng hợp. Quy trình phối hợp được nêu rõ trong hướng dẫn connector và cần kiểm thử với cả ba Muse thật.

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

- Chạy một app Muse AI Hub với một process, một thư mục dữ liệu và một Bridge port, kể cả khi đăng nhập ba bot. Tách cấu hình và dữ liệu khỏi RAPTOR. Cài dependency bằng `npm ci`; chỉ dùng `npm run init` khi cài mới và chưa có `.env`, rồi `npm start`. Có thể dùng biến môi trường do nền tảng host cung cấp. Dùng volume bền vững cho `DB_PATH`, chỉ chạy một instance Hub.
- Mặc định `HOST=127.0.0.1`, `PORT=8787`. Đặt reverse proxy HTTPS ở trước Bridge, giới hạn truy cập và rate-limit ở proxy. Chỉ đặt HOST=0.0.0.0 khi mạng container yêu cầu, đảm bảo không phơi HTTP thô ra Internet. Không gửi key qua HTTP công khai.
- Sao lưu SQLite bằng SQLite backup hoặc khi process đã dừng; không chỉ copy file .sqlite khi WAL đang hoạt động. Bảo vệ file .env và dữ liệu. Không commit dữ liệu thật.
- Chỉ dùng trong kênh riêng mà chủ sở hữu tin cậy. Ngữ cảnh chung trong mỗi hội thoại được chia sẻ cho các Agent nhận nhiệm vụ; không đưa ký ức cá nhân, token hoặc quyền VPS không cần thiết vào ngữ cảnh.
- Đặt quy tắc phê duyệt tại từng Muse trước khi dùng công cụ có thể thay đổi bên ngoài. Hub không cấp quyền chạy lệnh, không thể cưỡng chế một Muse có sẵn quyền bên ngoài.
- Hàng đợi phản hồi Discord lưu bền vững; gửi theo cơ chế at-least-once. Nếu Discord gửi thành công nhưng process chết trước lúc đánh dấu, hoặc lỗi ở giữa tin nhắn nhiều đoạn, có thể gửi lặp. Không dùng cho tác vụ tài chính hoặc hệ thống cần exactly-once.
- Nếu hook chưa hỗ trợ tự đánh thức thì connector chỉ truyền dữ liệu, không tự tạo phản hồi AI. Tốc độ thực tế tùy hook, quota, VM và công việc. Chưa xác minh 3 tài khoản hoạt động đồng thời.

## 6. Cập nhật bản mới từ GitHub

Repository hiện tại: https://github.com/Ntgaming38/Muse-Hub. Nếu đã chạy Hub trên Windows, mở terminal VS Code tại thư mục có `package.json`:

1. Dừng Hub đang chạy bằng `Ctrl+C`.
2. Cập nhật và kiểm thử:

```powershell
git pull --ff-only origin main
npm ci
npm test
```

3. Cập nhật các dòng token trong `.env` nếu chuyển sang ba bot, rồi chạy:

```powershell
npm start
```

Không cần chạy lại `npm run init`, không xóa `.env` hoặc `data/`, không cấp lại các key Muse. Nếu `git pull` báo thư mục không phải repository, bản đang dùng có thể được giải nén từ ZIP: tải mã mới vào thư mục riêng, dừng Hub cũ rồi chuyển `.env` và toàn bộ thư mục `data/` sang bản mới trước khi khởi động. Chỉ chuyển dữ liệu khi process đã dừng để giữ SQLite/WAL nhất quán. Không chạy hai bản cùng lúc.

Các kiểm thử local dùng client/agent giả lập, không chứng minh token Discord hoặc hook Muse thật đang hoạt động. Sau khi cấu hình, kiểm tra từng bot nhận đúng vai trò và chạy bài thử phối hợp trong hướng dẫn connector. Khi đưa mã lên GitHub, kiểm tra `git status` để bảo đảm không có `.env`, token, webhook URL hoặc database thực tế.
