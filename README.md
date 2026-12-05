# Muse AI Hub v1.4.2

Hub độc lập dành cho 3 tài khoản Muse AI, hỗ trợ một bot dùng chung hoặc ba bot Discord riêng. Cả ba bot chạy trong **một chương trình, một Bridge và một cơ sở dữ liệu** trên PC hoặc VPS; không cần ba VPS. Không phụ thuộc RAPTOR, Gemini API hay Muse2API. Bridge dùng Node.js, HTTP REST và SQLite (WAL). Mỗi Muse giữ key riêng và chủ động kết nối từ VM ra Bridge.

> Dự án hiện có: https://github.com/Ntgaming38/Muse-Hub.

## 1. Kiểm thử trên máy tính (Windows / Linux)

Cài Node.js **22.13 trở lên** (khuyến nghị Node 24 LTS). Python 3 chỉ cần cho connector. Tại thư mục chứa `package.json`:

```sh
npm test
npm run smoke
npm run demo
npm run test:ui
```

`npm run test:ui` khởi động máy chủ kiểm thử với SQLite trong RAM và dùng Chrome/Chromium/Edge đã cài đặt (đường dẫn tùy chỉnh: biến CHROME_PATH). Kiểm tra đăng nhập, theme sáng/tối, danh sách, Kanban, chi tiết, mobile 375px và đăng xuất, không gọi Muse thật. Đặt UI_SCREENSHOT_DIR để lưu ảnh chụp kiểm thử.

`npm test` và `npm run smoke` không cần Discord token, Muse hay Internet. Smoke test khởi động Bridge thật với key kiểm thử, xác thực dashboard, chạy chuỗi giao việc → nhận việc → hoàn thành, khởi động lại rồi xác minh dữ liệu SQLite. Demo là 3 Muse giả lập, không gọi AI thật. Kết quả cuối: `Trạng thái cuối: Đã hoàn thành | Số nhiệm vụ: 5`.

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
npm run ctl -- reply ID_NHAN_DUOC "AI Lập Trình" "Kiem tra lai"
npm run ctl -- stop ID_NHAN_DUOC
```

`npm run init` tạo `.env` với 4 key khác nhau; không ghi đè nếu file đã có. File `.env`, `data/`, `node_modules/` bị loại khỏi Git. Node 22 có thể in cảnh báo experimental SQLite, không phải lỗi.

## 2. Cấu hình Discord

Cài bot qua [Discord Developer Portal](https://discord.com/developers/applications). Chỉ dùng các bot dành riêng cho Muse AI Hub. Tài khoản chủ sở hữu được phép giao việc trong đúng kênh đã cấu hình; tin nhắn từ bot và webhook không được nhập lại thành lệnh mới.

### Một bot dùng chung (tương thích cấu hình cũ)

1. Tạo một ứng dụng và bot tên Muse AI Hub; bật **Message Content Intent** trên trang Bot.
2. Mời bot vào server. Trong kênh dùng Hub, cấp **View Channel (Xem kênh)**, **Send Messages (Gửi tin nhắn)**, **Read Message History (Đọc lịch sử tin nhắn)**, **Add Reactions (Thêm biểu cảm)** và **Embed Links (Nhúng liên kết)** để có đầy đủ giao diện. Không cần quyền Administrator (Quản trị viên).
3. Điền `DISCORD_TOKEN`, `DISCORD_OWNER_ID` và `DISCORD_CHANNEL_ID` trong `.env`. Để trống các biến `DISCORD_01_TOKEN`, `DISCORD_02_TOKEN`, `DISCORD_03_TOKEN` nếu chỉ dùng một bot. Giữ nguyên bốn API key của Hub.
4. Nếu muốn dùng webhook để hiển thị tên Muse, điền `DISCORD_WEBHOOK_URL` của chính kênh đó; đây là tùy chọn. Mặc định bot ghi tên Muse và trả lời tin nhắn gốc.

### Ba bot riêng trên cùng một PC/VPS

Có thể giữ bot cũ làm AI Quản Lý, chỉ tạo thêm hai ứng dụng/bot rồi mời cả ba vào cùng server và kênh.

| Tên Muse / bot Discord | Token của bot | Key dành cho connector Muse |
|---|---|---|
| AI Quản Lý | `DISCORD_01_TOKEN`, hoặc `DISCORD_TOKEN` cũ | `AI_QUAN_LY_KEY` |
| AI Lập Trình | `DISCORD_02_TOKEN` | `AI_LAP_TRINH_KEY` |
| AI Kiểm Duyệt | `DISCORD_03_TOKEN` | `AI_KIEM_DUYET_KEY` |

Cấp năm quyền ở trên cho cả ba bot tại kênh cấu hình. AI Quản Lý là đầu mối nhận lệnh và cần bật **Message Content Intent**; hai bot AI Lập Trình/AI Kiểm Duyệt chỉ gửi kết quả nên không cần bật intent này. Đặt tên ba bot thực tế lần lượt là **AI Quản Lý**, **AI Lập Trình**, **AI Kiểm Duyệt** trong [Discord Developer Portal](https://discord.com/developers/applications) (cổng quản lý ứng dụng Discord). Hub đổi tên hiển thị trong tin nhắn và webhook, không tự đổi hồ sơ bot trên Discord.

Nếu giữ bot cũ làm AI Quản Lý, giữ dòng `DISCORD_TOKEN` hiện có, rồi thêm vào `.env` trên máy chạy Hub:

```dotenv
# Dùng token AI Quản Lý cũ trong DISCORD_TOKEN khi để trống dòng này.
DISCORD_01_TOKEN=
# Điền token do Discord cấp cho bot AI Lập Trình.
DISCORD_02_TOKEN=
# Điền token do Discord cấp cho bot AI Kiểm Duyệt.
DISCORD_03_TOKEN=
```

Mẫu trên để trống giá trị; tự điền token thực trong `.env` trên máy chạy Hub, không đăng chúng vào GitHub hoặc chat. Nếu muốn khai báo rõ cả ba, đặt token AI Quản Lý ở `DISCORD_01_TOKEN`; giá trị đó được ưu tiên hơn `DISCORD_TOKEN`.

Khi có bất kỳ token mới nào, Hub yêu cầu **đủ ba token khác nhau**, kể cả AI Quản Lý lấy từ biến cũ. Cấu hình thiếu hoặc trùng bị từ chối để tránh chạy nhầm danh tính. Chế độ ba bot bỏ qua `DISCORD_WEBHOOK_URL`, gửi kết quả bằng đúng tài khoản bot tương ứng. Các key `AI_QUAN_LY_KEY`, `AI_LAP_TRINH_KEY`, `AI_KIEM_DUYET_KEY`, Bridge URL và dữ liệu đang có vẫn dùng tiếp.

Chạy **một** tiến trình Hub, không mở ba bản sao chương trình. Chỉ AI Quản Lý tiếp nhận lệnh; một vòng gửi kết quả chung chọn đúng bot theo Muse. Cách này tránh ba bot cùng tạo việc hoặc cùng gửi một kết quả. Lệnh quản lý, phản hồi trạng thái và thông báo hệ thống đi qua AI Quản Lý.

### Khởi động và sử dụng

Tại thư mục chứa `package.json`, cài thư viện phụ thuộc bằng `npm ci`. Tắt Bridge/Hub cũ bằng `Ctrl+C` trước khi chạy:

```sh
npm start
```

Nếu chạy trên máy tính, giữ cửa sổ dòng lệnh này và máy tính hoạt động. Tailscale Serve chạy nền không thay thế tiến trình Node. Xem phần 7 khi cập nhật từ bản cũ.

| Tin nhắn Discord | Hành động |
|---|---|
| `@all Cùng kiểm tra dự án` | Tạo ba nhiệm vụ ban đầu, mỗi Muse nhận một việc |
| `@AI Quản Lý Lập kế hoạch` | Gửi AI Quản Lý bằng cú pháp văn bản của Hub |
| `@AI Lập Trình Viết code` | Gửi AI Lập Trình bằng cú pháp văn bản của Hub |
| `@AI Kiểm Duyệt Kiểm tra lỗi` | Gửi AI Kiểm Duyệt bằng cú pháp văn bản của Hub |
| Nhắc trực tiếp bot ở đầu tin nhắn, rồi nhập yêu cầu | Định tuyến theo tài khoản bot được chọn trong Discord |
| `Lập báo cáo` | Mặc định gửi AI Quản Lý |
| `!reply ID AI Lập Trình Sửa lại phần này` | Tiếp tục cùng cuộc hội thoại |
| `!reply ID all Thay đổi yêu cầu` | Gửi yêu cầu bổ sung cho cả nhóm |
| `!status` | Tín hiệu kết nối và số nhiệm vụ của các Muse |
| `!show` | Xem việc gần nhất hoặc trả lời tin nhắn giao việc gốc |
| `!show ID` | Trạng thái một cuộc hội thoại |
| `!stop ID` | Hủy các việc đang chờ và từ chối kết quả đến muộn |
| `!help` | Hướng dẫn |

`@AI Quản Lý`, `@AI Lập Trình`, `@AI Kiểm Duyệt` là các cách gọi bằng văn bản, gõ đúng tên cùng dấu tiếng Việt. Nhắc bot thật là chọn tài khoản bot trong danh sách gợi ý Discord. Trong chế độ ba bot, nhắc đúng một bot ở đầu tin nhắn để giao riêng; dùng `@all` khi muốn giao cả nhóm.

Bot không gửi thông báo “Accepted” cho mỗi tin nhắn. Biểu cảm 👀 = chờ nhận, ⏳ = đang xử lý, ✅ = hoàn thành, ❌ = thất bại, 🛑 = đã hủy. Biểu cảm thể hiện trạng thái tổng của hội thoại; `!show` cung cấp ID khi cần. Kết quả trả lời tin nhắn gốc, trừ chế độ một bot có webhook. Nếu thiếu quyền, khung thông tin hoặc cách trả lời có thể chuyển sang tin nhắn thường; biểu cảm được cập nhật khi bot có đủ quyền. Không cần xóa cơ sở dữ liệu khi nâng cấp. Chưa có lệnh dấu gạch chéo (/) hoặc gửi tệp ở bản này. Tin nhắn mới mặc định tạo cuộc hội thoại mới; dùng `!reply` để nối ngữ cảnh.

## 3. Kết nối và phối hợp ba Muse thật

**Connector recovery (v1.4.1+):** [hướng dẫn hook chung](connector/RECOVERY.md) dùng heartbeat mỗi 30 giây, kiểm tra đúng danh tính, wake retry 90 giây kể cả số pending không đổi, wake ngay khi nối lại hoặc đầu hàng đợi đổi, backoff 30/60/120 giây khi lỗi. Tôn trọng lease, chống tick chồng nhau, hỗ trợ helper Secure Vault hiện có. Cần cài riêng vào hook thật của từng VM; không giả định Hub tự đánh thức Muse. Kiểm thử: `npm run test:connector` (Python 3) hoặc trên Windows `py -3 -m unittest discover -s connector -p test_*.py`.

Xem [connector/MUSE_SETUP.md](connector/MUSE_SETUP.md) để cấu hình từng tài khoản và kiểm thử chuỗi **AI Quản Lý → AI Lập Trình → AI Kiểm Duyệt → AI Quản Lý**.

Mỗi tài khoản nhận đúng một khóa API do Hub tạo: **AI Quản Lý** dùng `AI_QUAN_LY_KEY`, **AI Lập Trình** dùng `AI_LAP_TRINH_KEY`, **AI Kiểm Duyệt** dùng `AI_KIEM_DUYET_KEY`. Tên biến `.env` viết không dấu, không có khoảng trắng để phù hợp định dạng biến môi trường; tên hiển thị vẫn giữ nguyên tiếng Việt. Các khóa này khác với token bot do Discord cấp. `OWNER_API_KEY` giữ nguyên tên và dành cho chủ sở hữu. Không cấp `OWNER_API_KEY` hoặc Discord token cho Muse. Cả ba dùng **cùng Bridge URL**; key quyết định danh tính và hàng đợi. VM Muse không truy cập được `localhost` của PC bạn. Dùng endpoint HTTPS của Hub mà từng VM thực sự truy cập được, như Tailscale Serve khi cả hai phía có tuyến tailnet phù hợp hoặc HTTPS trên VPS.

Nếu đường tailnet của nền tảng Muse yêu cầu proxy, cấu hình connector dùng đúng proxy đó. Không tự thêm hostname vào `NO_PROXY`: làm vậy có thể bỏ qua tuyến đang hoạt động. Kiểm tra `/health` và `peek` bằng chính Python/đường mạng sẽ chạy hook; trình duyệt truy cập được chưa chứng minh script cũng truy cập được. Giữ kiểm tra chứng chỉ TLS.

Ba bot trực tuyến chỉ xác nhận các kết nối Discord. `!status` có tín hiệu kết nối chỉ xác nhận Muse đã gọi Bridge. **Tự nhận việc và suy luận cần hook thật trên từng tài khoản Muse**, không được tạo ra chỉ bằng bot token hay kết nối SSE.

Hub đã hỗ trợ `followups`: khi một Muse nộp kết quả, nó có thể tạo nhiệm vụ cho Muse khác trong cùng hội thoại, kèm ngữ cảnh chung. Viết tên bot trong phần trả lời không tự tạo nhiệm vụ. `@all` cũng chỉ tạo ba nhiệm vụ ban đầu, không tự thiết lập lượt phản biện và tổng hợp. Quy trình phối hợp được nêu rõ trong hướng dẫn connector và cần kiểm thử với cả ba Muse thật.

Các lệnh cũ `@muse-01`, `@muse-02`, `@muse-03` và `@AI_01`, `@AI_02`, `@AI_03` vẫn được nhận để tương thích. Mã nội bộ `muse-01`/`muse-02`/`muse-03`, key và dữ liệu cũ được giữ nguyên; không cần đổi key hoặc di chuyển dữ liệu khi đổi tên hiển thị.

**Từ v1.0.6:** Giao diện Discord (tin nhắn kết quả, webhook, `!status`, `!show`, thông báo và phần dự phòng khi thiếu quyền) và đầu ra `npm run ctl` / `npm run demo` chỉ hiển thị ba tên tiếng Việt. Cả nội dung do Muse tự viết như `AI Lập Trình (muse-02)` cũng được làm sạch thành `AI Lập Trình` khi gửi ra Discord. Nội dung gốc lưu trong SQLite và dữ liệu giao thức REST/connector vẫn giữ nguyên để không làm hỏng API, hàng đợi hoặc nhiệm vụ cũ. Bản vá không thể sửa các tin nhắn đã gửi lên Discord trước khi nâng cấp. Nếu Muse trả mã định danh trong đoạn mã kỹ thuật, phần hiển thị trên Discord cũng sẽ đổi thành tên AI; hãy xem bản gốc qua API nếu cần giữ nguyên mã.

## 4. Dashboard web (v1.4.2)

### Không gian AI — Workspace

- **Chat:** tạo phòng chat với một AI/cả nhóm, gửi tiếp trong cùng hội thoại, xem kết quả thật từ Bridge; giữ giới hạn lượt hiện có.
- **Dự án:** tạo/sửa dự án, repo GitHub HTTPS, mô tả; gắn yêu cầu mới hoặc gán hội thoại cũ theo ID. Không tự truy cập hay sửa repository.
- **Quy trình:** Quản Lý → Lập Trình → Kiểm Duyệt; bước sau chỉ giao khi bước trước thành công, không nhận followup thủ công khi đang chạy; dừng khi lỗi/hủy.
- **Lịch:** một lần hoặc mỗi 24 giờ / 7 ngày; lưu SQLite, kiểm tra mỗi 5 giây khi Hub chạy. Nếu bỏ lỡ nhiều kỳ, giao một lượt và chuyển kỳ tiếp theo. Tạm dừng, bật lại, xóa lịch; lỗi sẽ tạm dừng.
- **Phê duyệt:** giữ yêu cầu đến khi chủ sở hữu duyệt hoặc từ chối. Không phải sandbox hay cơ chế kiểm soát hành động riêng bên trong Muse.
- **Kho tài liệu và tệp:** tạo/sửa/xóa tài liệu, chọn tối đa 3 tài liệu và 3 tệp mỗi yêu cầu; tổng prompt tối đa 12.000 ký tự. Tệp tối đa 512 KB, kho 8 MB; văn bản/log có đoạn trích; ảnh/PDF cần connector hỗ trợ tải qua API. Tệp chỉ dành cho chủ sở hữu và Muse đang giữ lease đúng nhiệm vụ.
- **Thông báo:** AI offline, nhiệm vụ lỗi/quá 10 phút, yêu cầu duyệt, lỗi lịch; đánh dấu đã đọc. Thông báo trong web, không gửi push/email.
- **Thùng rác:** xóa đơn lẻ/hàng loạt chuyển hội thoại đã đóng vào thùng rác; khôi phục hoặc xóa vĩnh viễn có xác nhận. Không gửi lại Discord hay khởi chạy lại lease. Không khôi phục được dữ liệu đã xóa trước 1.4.0.
- **Sao lưu:** tải JSON tối đa 12 MB, không chứa bí mật cấu hình hay lease token; có thể chứa nội dung riêng tư đã lưu. Chỉ nhập vào Hub trống, không ghi đè; hủy công việc đang chạy, tắt lịch, từ chối yêu cầu chưa duyệt. Dữ liệu lớn: dừng Hub rồi sao lưu toàn bộ thư mục SQLite.
- **Hiệu suất:** thống kê theo AI, tỷ lệ hoàn thành/(hoàn thành+thất bại), thời gian thực thi từ lần nhận gần nhất và chờ đến lần nhận đầu tiên. Chỉ đo từ 1.4.0.

**Connector Muse:** claim có trường tùy chọn `attachments` gồm `id,name,mime,size,path`. Khi giữ lease, GET vào `path` tương đối với URL Bridge, kèm `Authorization: Bearer <khóa AI>` và `X-Lease-Token: <leaseToken>`. JSON trả `data` base64. Không đưa lease vào URL. Connector cũ vẫn nhận nhiệm vụ; đọc ảnh/PDF cần connector hỗ trợ tải tệp. Không tự cài connector.


**Xóa hàng loạt:** chọn các hội thoại đã kết thúc/hủy bằng checkbox ở Danh sách hoặc Kanban, hoặc chọn toàn bộ mục đủ điều kiện đang hiển thị (tối đa 300 mỗi lần), rồi nhấn Xóa đã chọn. Xóa tất cả chuyển toàn bộ nhiệm vụ đã đóng vào thùng rác, kể cả ngoài bộ lọc và phân trang; xem tổng số và nhập `XÓA TẤT CẢ` để xác nhận. Nếu còn hội thoại đang hoạt động thì không cho xóa tất cả; cần hoàn tất hoặc hủy trước. Nếu dữ liệu thay đổi từ lúc xem xác nhận, mở lại hộp thoại. Không xóa tín hiệu kết nối AI, các bản sao lưu, hay tin đã gửi Discord.

**Xóa nhiệm vụ:** nút thùng rác tại danh sách, Kanban, lịch sử hoặc nút Xóa nhiệm vụ trong chi tiết. Hủy việc đang chờ/đang xử lý trước khi xóa. Xác nhận chuyển hội thoại, nhiệm vụ con, thông điệp và ghi chú vào thùng rác SQLite; không xóa tin đã gửi Discord hoặc các bản sao lưu. Source ID được giữ riêng để chặn sự kiện tạo việc trùng lặp.

**Online/Offline:** theo lần gọi Bridge gần nhất của từng AI; dưới 3 phút là Online, từ 3 phút trở lên hoặc chưa từng kết nối là Offline. Hiển thị tổng số và thời điểm kết nối cuối; dashboard tự làm mới mỗi 12 giây, báo chưa xác định nếu không lấy được dữ liệu. Đây không phải trạng thái Discord hay bằng chứng AI đang suy luận.

**Glass theme (1.3.1):** giao diện kính mờ sáng/tối với nền gradient lavender–xanh băng và xanh đêm, các panel bán trong suốt, thanh điều hướng nổi, nút gradient và bề mặt đọc chữ có độ đục cao. Trình duyệt không hỗ trợ backdrop-filter hoặc người dùng chọn giảm độ trong suốt sẽ dùng bề mặt đặc. Không cần CDN, font hoặc thư viện mới.

Dashboard chạy **cùng tiến trình Node.js, cùng cổng HTTP** với Bridge và các bot Discord (không cần React build hay hosting riêng). Truy cập **`/dashboard`** sau khi đặt `DASHBOARD_PASSWORD` (mật khẩu *riêng biệt* với `OWNER_API_KEY`, dài ít nhất 16 ký tự). Mặc định dashboard tắt khi không đặt mật khẩu, còn Bridge và Discord hoạt động bình thường.

- **Tổng quan:** xem số nhiệm vụ chờ, đang làm, hoàn thành, thất bại; tín hiệu kết nối gần nhất của từng AI, biểu đồ 7 ngày và cảnh báo nhiệm vụ tồn đọng/tin Discord chờ gửi. Màu trạng thái chỉ nói connector gần đây đã gọi Hub, **không xác nhận AI đang tự suy luận**.
- **Nhiệm vụ:** giao việc cho một hoặc cả ba AI, chọn mẫu công việc nhanh, xem hội thoại, giao việc tiếp và hủy nhiệm vụ; **tìm kiếm trong yêu cầu/câu trả lời, lọc theo trạng thái và người nhận, phân trang phía máy chủ**; xuất CSV an toàn cho bảng tính. Dữ liệu thực lấy từ SQLite.
- **Lịch sử:** xem các hội thoại đã kết thúc hoặc hủy, phân trang riêng; yêu cầu dài vẫn đọc được trong cửa sổ chi tiết.
- **Phân tích / Hoạt động / Hệ thống:** thống kê xu hướng 7/14/30 ngày và phân bố trạng thái, luồng hoạt động gần đây, thời gian chạy, phiên bản Node, trạng thái SQLite và hàng đợi Discord (không hiện bí mật). Hỗ trợ giao diện sáng/tối, mobile và phím tắt Ctrl+K/Ctrl+N.
- **Bảo mật:** đăng nhập riêng bằng mật khẩu; phiên `HttpOnly/SameSite=Strict`, CSRF trên lệnh ghi, giới hạn thử mật khẩu và tự hết hạn sau 12 giờ. **Không đưa API key hoặc token Discord xuống trình duyệt.** Chạy `NODE_ENV=production` sau HTTPS để có cookie `Secure`; dùng HTTPS thực tế, không truy cập dashboard qua HTTP Internet. Phiên đăng nhập bị mất khi tiến trình restart.
- **Mã nội bộ:** giữ nguyên trong Bridge/SQLite nhưng dashboard đổi thành **AI Quản Lý / AI Lập Trình / AI Kiểm Duyệt**. Hub không chỉnh sửa nội dung đã gửi lên Discord trước đó.

Khi chạy local: thêm `DASHBOARD_PASSWORD` vào `.env`, chạy `npm start`, mở `http://127.0.0.1:8787/dashboard`. Nếu đặt `NODE_ENV=production`, chỉ truy cập qua HTTPS để trình duyệt gửi Secure cookie.

**Thiết kế và chức năng bản 1.3.0:** giao diện quản trị mới có sidebar, trang đăng nhập, chế độ sáng/tối, các khối thống kê và cảnh báo. Nhiệm vụ hỗ trợ **danh sách + Kanban, tìm kiếm toàn nội dung, lọc theo AI/trạng thái/ưu tiên, chỉ xem mục ghim, sắp xếp và CSV**. Nhấn vào nhiệm vụ để mở drawer xem hội thoại, các lượt thực hiện và chỉnh **tên, ghi chú, độ ưu tiên, trạng thái ghim**; giao việc tiếp hoặc hủy khi cần. Có trang Đội ngũ AI, Hoạt động, Phân tích và Hệ thống. Ghi chú chỉ dùng nội bộ Dashboard, **không tự gửi cho Muse**. Bảng SQLite `conversation_meta` được tạo tự động khi Hub khởi động; không chỉnh sửa khóa API hoặc dữ liệu nhiệm vụ cũ.

**Thao tác nhanh:** `Ctrl+K` mở tìm kiếm; `Ctrl+N` tạo nhiệm vụ mới; phím `/` tập trung vào tìm kiếm khi không đang gõ trong biểu mẫu. Trạng thái “có tín hiệu” chỉ phản ánh lần gọi API gần nhất, không chứng minh AI đang suy luận. Dùng mật khẩu `DASHBOARD_PASSWORD` ít nhất 16 ký tự để bật dashboard.

**Triển khai Botkeep.cloud:** chỉ thực hiện sau khi GitHub Actions đạt cả Node.js 22 và 24, gồm `npm test`, `npm run smoke`, `npm run demo`, và kiểm thử trình duyệt local trên Windows; xem [DEPLOY_BOTKEEP.md](DEPLOY_BOTKEEP.md). Khi triển khai trên Botkeep, `SERVER_PORT` do nền tảng cấp được ưu tiên hơn `PORT` và nếu không đặt HOST, Hub tự bind `0.0.0.0`. Mỗi Muse cần cập nhật URL Bridge sang tên miền HTTPS của Botkeep; nếu hostname truy cập được thì không cần Tailscale.

## 5. Giao thức API

Tất cả endpoint (trừ `/health`) yêu cầu header `Authorization: Bearer <key>`. JSON qua `Content-Type: application/json`. Key xác định Muse, không tin danh tính do client tự khai. Các trường chọn người nhận như `target` và `followups[].to` nhận tên `AI Quản Lý`, `AI Lập Trình`, `AI Kiểm Duyệt`; phản hồi API vẫn có thể dùng mã nội bộ `muse-01`, `muse-02`, `muse-03`.

| Phương thức | Đường dẫn API | Quyền |
|---|---|---|
| GET | `/health` | Công khai, chỉ trả ok |
| GET | `/v1/agent/peek` | Muse: `pending`, `ready`, cập nhật tín hiệu kết nối |
| GET | `/v1/agent/heartbeat` | Muse: danh tính theo key, pending/ready, nextTaskId, processing, activeTaskId, leaseUntil, serverTime; không claim/renew |
| POST | `/v1/agent/claim` | Muse: nhận việc với mã giữ nhiệm vụ (`leaseToken`) và ngữ cảnh (`context`) |
| POST | `/v1/agent/tasks/:id/renew` | Muse: gia hạn thời gian giữ nhiệm vụ, JSON `leaseToken` |
| POST | `/v1/agent/tasks/:id/complete` | Muse: nộp kết quả và `followups` |
| POST | `/v1/owner/conversations` | Chủ sở hữu: `{target,text}` |
| GET | `/v1/owner/status` | Chủ sở hữu: trạng thái |
| GET | `/v1/owner/conversations/:id` | Chủ sở hữu: lịch sử và nhiệm vụ |
| POST | `/v1/owner/conversations/:id/reply` | Chủ sở hữu: `{target,text}` |
| POST | `/v1/owner/conversations/:id/cancel` | Chủ sở hữu: hủy |

`claim` trả về `{ "task": null }` khi không có việc hoặc Muse đang giữ một việc. Nếu có: task.id, task.conversationId, task.sender, task.text, task.context, task.leaseToken, task.leaseUntil (Unix ms), task.turnBudgetRemaining.

Nội dung JSON gửi khi gọi `complete`:

```json
{
  "leaseToken": "TOKEN_FROM_CLAIM",
  "text": "Da lap ke hoach.",
  "followups": [
    {"to": "AI Lập Trình", "text": "Viet code theo ke hoach."},
    {"to": "AI Kiểm Duyệt", "text": "Kiem tra bao mat."}
  ]
}
```

Nếu lỗi: `failed: true` và `text` mô tả lỗi, không followups. Mỗi nhiệm vụ tối đa 2 followups; toàn hội thoại tối đa 9 nhiệm vụ gồm lượt chủ sở hữu. Mỗi Muse xử lý 1 việc tại một thời điểm. Lease mặc định 5 phút, cần renew trước khi hết hạn nếu việc dài; tối đa 3 lần claim khi lease hết hạn. Kết quả trùng cùng lease không tạo thêm tin nhắn. Hủy việc không cưỡng chế dừng tiến trình bên Muse; Muse phải tự dừng khi renew/complete trả 409 hoặc khi nhận thông tin hủy. Không tự chạy lệnh hệ thống từ tin nhắn Discord.

## 6. Triển khai VPS / Botkeep

- **Botkeep.cloud là PaaS**, không phải VPS truyền thống. Xem [DEPLOY_BOTKEEP.md](DEPLOY_BOTKEEP.md) để triển khai trực tiếp từ GitHub và cấu hình HTTPS/biến môi trường. Chạy một ứng dụng Muse AI Hub với một tiến trình, một thư mục dữ liệu và một cổng Bridge, kể cả khi đăng nhập ba bot. Tách cấu hình và dữ liệu khỏi RAPTOR. Cài thư viện phụ thuộc bằng `npm ci`; chỉ dùng `npm run init` khi cài mới và chưa có `.env`, rồi `npm start`. Có thể dùng biến môi trường do nền tảng lưu trữ cung cấp. Dùng volume bền vững cho `DB_PATH`, chỉ chạy một tiến trình Hub.
- Mặc định `HOST=127.0.0.1`, `PORT=8787`. Đặt reverse proxy HTTPS ở trước Bridge, giới hạn truy cập và rate-limit ở proxy. Chỉ đặt HOST=0.0.0.0 khi mạng container yêu cầu, đảm bảo không phơi HTTP thô ra Internet. Không gửi key qua HTTP công khai.
- Sao lưu SQLite bằng SQLite backup hoặc khi tiến trình đã dừng; không chỉ copy file .sqlite khi WAL đang hoạt động. Bảo vệ file .env và dữ liệu. Không commit dữ liệu thật.
- Chỉ dùng trong kênh riêng mà chủ sở hữu tin cậy. Ngữ cảnh chung trong mỗi hội thoại được chia sẻ cho các Muse nhận nhiệm vụ; không đưa ký ức cá nhân, token hoặc quyền VPS không cần thiết vào ngữ cảnh.
- Đặt quy tắc phê duyệt tại từng Muse trước khi dùng công cụ có thể thay đổi bên ngoài. Hub không cấp quyền chạy lệnh, không thể cưỡng chế một Muse có sẵn quyền bên ngoài.
- Hàng đợi phản hồi Discord lưu bền vững; gửi theo cơ chế at-least-once. Nếu Discord gửi thành công nhưng tiến trình dừng đột ngột trước lúc đánh dấu, hoặc lỗi ở giữa tin nhắn nhiều đoạn, có thể gửi lặp. Không dùng cho tác vụ tài chính hoặc hệ thống cần exactly-once.
- Nếu hook chưa hỗ trợ tự đánh thức thì connector chỉ truyền dữ liệu, không tự tạo phản hồi AI. Tốc độ thực tế tùy hook, quota, VM và công việc. Chưa xác minh 3 tài khoản hoạt động đồng thời.

## 7. Cập nhật bản mới từ GitHub

Kho mã hiện tại: https://github.com/Ntgaming38/Muse-Hub. Nếu đã chạy Hub trên Windows, mở cửa sổ dòng lệnh trong VS Code tại thư mục có `package.json`:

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

Không cần chạy lại `npm run init`, không xóa `.env` hoặc `data/`, không cấp lại các key Muse. Nếu `git pull` báo thư mục không phải kho mã Git, bản đang dùng có thể được giải nén từ ZIP: tải mã mới vào thư mục riêng, dừng Hub cũ rồi chuyển `.env` và toàn bộ thư mục `data/` sang bản mới trước khi khởi động. Chỉ chuyển dữ liệu khi tiến trình đã dừng để giữ SQLite/WAL nhất quán. Không chạy hai bản cùng lúc.

### Đổi tên khóa trong `.env` khi nâng cấp lên v1.0.5

| Tên biến mới | Tên cũ vẫn được hỗ trợ |
|---|---|
| `AI_QUAN_LY_KEY` | `MUSE_01_KEY` |
| `AI_LAP_TRINH_KEY` | `MUSE_02_KEY` |
| `AI_KIEM_DUYET_KEY` | `MUSE_03_KEY` |

Nếu `.env` đang dùng tên cũ, chỉ đổi **tên biến bên trái dấu `=`**, giữ nguyên toàn bộ giá trị khóa bên phải. Khóa đang lưu trong từng VM Muse tiếp tục dùng được; không cần cấp lại khóa, đổi cơ sở dữ liệu hoặc chạy lại `npm run init` chỉ để đổi tên biến.

Biến mới có giá trị không rỗng được ưu tiên; khi biến mới chưa có hoặc để trống, Hub vẫn đọc tên cũ tương ứng. Nếu giữ cả hai tên, bảo đảm hiểu giá trị ở tên mới là giá trị được dùng. Các biến `OWNER_API_KEY`, `DISCORD_TOKEN`, `DISCORD_01_TOKEN`, `DISCORD_02_TOKEN`, `DISCORD_03_TOKEN` không đổi. Trên VM Muse, connector tiếp tục đọc `MUSE_AGENT_KEY` và `MUSE_BRIDGE_URL`, hoặc file `agent.json`; đây là cấu hình phía connector, khác tên các khóa theo vai trò trong `.env` của Hub.

### Đổi khóa chủ sở hữu khi cần

Nếu cần thay khóa chủ sở hữu, dừng Hub rồi chạy tại thư mục dự án đã có `.env`:

```sh
npm run rotate-owner
npm start
```

Lệnh chỉ thay `OWNER_API_KEY` trong `.env` bằng một khóa mới và không in khóa ra màn hình. Các khóa Muse và token Discord đang có được giữ nguyên; lệnh không điền thêm khóa Muse còn thiếu. Nếu `.env` có giá trị được viết trên nhiều dòng, lệnh từ chối và giữ nguyên tệp. Cần khởi động lại Hub để dùng khóa mới. Nếu cấu hình khóa qua biến môi trường của dịch vụ host thay vì `.env`, cập nhật khóa ở nơi đó; lệnh này chỉ sửa file `.env`.

Các kiểm thử trên máy tính dùng kết nối Discord và Muse giả lập, không chứng minh token Discord hoặc hook Muse thật đang hoạt động. Sau khi cấu hình, kiểm tra từng bot nhận đúng vai trò và chạy bài thử phối hợp trong hướng dẫn connector. Khi đưa mã lên GitHub, kiểm tra `git status` để bảo đảm không có `.env`, token, webhook URL hoặc database thực tế.
