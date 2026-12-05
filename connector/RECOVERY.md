# Connector và hook tự phục hồi (v1.4.2)

## 1. Phạm vi

Hub không có quyền điều khiển VM Muse hoặc API wake riêng của nền tảng. Bộ connector/hook này được dùng chung cho ba AI, nhưng phải cài và nối vào cơ chế hook thật của **từng tài khoản**. Không chạy vòng poll thứ hai song song với hook cũ. Không tự tạo bot, không đổi key, không tắt Tailscale, không xuất Secure Vault ra tệp.

| AI | --agent / MUSE_EXPECTED_AGENT | Key riêng trong Hub |
|---|---|---|
| AI Quản Lý | muse-01 | AI_QUAN_LY_KEY |
| AI Lập Trình | muse-02 | AI_LAP_TRINH_KEY |
| AI Kiểm Duyệt | muse-03 | AI_KIEM_DUYET_KEY |

Nâng Hub lên 1.4.2 trước (heartbeat có từ v1.4.1; v1.4.2 sửa transport HTTP loopback trên Windows/Python 3.14). Trên từng VM tải hai file **muse_connector.py** và **muse_hook.py** từ cùng commit GitHub. Giữ bản sao hook/helper cũ để rollback. Dùng Python 3, không cần pip dependency. Không chạy hook từ PC Windows thay cho VM Muse.

## 2. Secure Vault / transport

Nếu dùng Vault, tái sử dụng helper đang hoạt động (ví dụ run_connector.sh); không đổi connection. Helper là executable cục bộ đường dẫn tuyệt đối, nhận đúng lệnh dưới đây, xuất một JSON object ra stdout, trả nonzero khi lỗi. Không in key/token/lease vào log. Trên helper, bổ sung route mới bằng **cùng cơ chế request/Vault hiện có**, không bịa SDK, không hardcode key. Nếu helper cũ chỉ hỗ trợ peek/claim/complete/renew, cần thêm heartbeat; không dùng peek giả làm heartbeat.

| Command | HTTP | stdin |
|---|---|---|
| health | GET /health | không |
| heartbeat | GET /v1/agent/heartbeat | không |
| peek | GET /v1/agent/peek | không |
| claim | POST /v1/agent/claim | {} hoặc không |
| complete TASK_ID | POST /v1/agent/tasks/TASK_ID/complete | JSON leaseToken/text/followups |
| renew TASK_ID | POST /v1/agent/tasks/TASK_ID/renew | JSON leaseToken |
| file TASK_ID FILE_ID | GET /v1/agent/tasks/TASK_ID/files/FILE_ID | JSON leaseToken; gửi X-Lease-Token |

Mọi route trừ health dùng bearer riêng của AI. Không chuyển tiếp redirect kèm bearer. Không tắt TLS; dùng proxy/Tailscale đang hoạt động. Không tự retry POST claim/complete/renew khi không rõ kết quả; việc thử lại kết quả complete phải dùng đúng lease và xác minh tác dụng bên ngoài, không lặp lại thao tác thực tế.

Ví dụ cấu hình shell VM (đổi đường dẫn minh họa thành đường dẫn thực đã được xác minh; chọn ID tương ứng):

```sh
export MUSE_CONNECTOR_HELPER=/absolute/path/to/existing-vault-adapter.sh
export MUSE_EXPECTED_AGENT=muse-02
python3 /absolute/path/to/muse_connector.py heartbeat
python3 /absolute/path/to/muse_hook.py --agent muse-02 --dry-run
```

Hai biến trên không chứa bí mật. Đặt chúng trong môi trường thực của hook/skill, không chỉ shell tương tác. Connector kiểm tra heartbeat trước khi claim/renew/complete/file nếu MUSE_EXPECTED_AGENT được đặt. Không trỏ MUSE_CONNECTOR_HELPER về chính muse_connector.py; helper không được gọi ngược connector qua cùng adapter. Với VM không có Vault, connector cũ dùng MUSE_BRIDGE_URL + MUSE_AGENT_KEY hoặc agent.json riêng tư như MUSE_SETUP.md, không tạo thêm bản sao key.

Heartbeat mong đợi trả agent đúng (muse-01/02/03), pending, ready, nextTaskId, processing, activeTaskId, leaseUntil và serverTime. Không chứa leaseToken. 401 = key sai/thiếu; 404 = Hub/route chưa nâng cấp hoặc dùng owner key; sai agent = key của vai trò khác. Không tự thay key khi lỗi.

## 3. Gắn vào hook thật

Tắt logic cũ chỉ wake khi pending tăng/đổi. Cấu hình **một** hook định kỳ 30 giây chạy đúng một tick:

```sh
python3 /absolute/path/to/muse_hook.py --agent muse-02
```

Đổi ID trên hai VM còn lại. Nếu platform hook có khả năng đánh thức theo JSON, chỉ gọi wake thật khi output có **ok=true, wake=true, mode=decision**. Output wake=true chỉ là yêu cầu, không chứng minh suy luận đã bắt đầu. Nếu nền tảng yêu cầu adapter, có thể dùng thêm --wake-command /absolute/path/to/platform-wake-adapter; adapter đọc JSON từ stdin, yêu cầu wake bằng API chính thức của nền tảng, trả 0 khi được tiếp nhận, nonzero nếu lỗi. Adapter cần trả nhanh trong 12 giây, không đợi inference kết thúc. Khi dùng adapter, không wake lần nữa từ stdout (wake=false, wakeRequested/wakeAccepted báo kết quả adapter). Không có API wake thật thì báo giới hạn và dùng thủ công, không tự giả lập.

Mỗi tick gọi heartbeat kể cả không việc (trừ khi đang backoff sau lỗi hoặc tick khác đang chạy). Hook không claim/renew/complete, chỉ đánh thức khi ready=true. Khi ready=false, reset trạng thái wake, không wake nếu có lease hoạt động. Cùng một task ready nhưng chưa được nhận sẽ được thử wake lại sau 90 giây (cộng độ trễ nhịp hook); đầu hàng đợi đổi hoặc nối lại sau lỗi thì wake ngay. Lỗi poll backoff 30, 60, tối đa 120 giây; thành công reset backoff. Một lock OS cho từng AI ngăn tick song song. State riêng ở ~/.local/state/muse-ai-hub/muse-0x/hook.json (tùy chọn --state-dir), chỉ gồm ID nhiệm vụ đầu, timestamp, số lần lỗi; ghi nguyên tử và không chứa key hay lease. Không xóa state định kỳ; lỗi mất/corrupt state được xử lý bằng default state. --dry-run gọi heartbeat thật nhưng không thay đổi state hoặc gửi wake.

Sau khi được đánh thức, Muse phải tự kiểm tra và claim khi sẵn sàng, kiểm tra task.agent đúng danh tính, đọc context và attachment, xử lý, renew trước khi hết 5 phút (nên renew khoảng 2 phút nếu thực sự còn làm), complete đúng lease; nếu 409/404 thì dừng tác vụ cũ, không gửi lại kết quả không hợp lệ. Trong workflow tự động, Hub giao bước tiếp, không cần followup thủ công.

## 4. Nghiệm thu riêng từng Muse

1. Heartbeat bằng đúng helper/đường mạng hook, kiểm tra agent. Dashboard Online chỉ là connector liên lạc, không chứng minh model xử lý.
2. Gửi nhiệm vụ thử vô hại riêng cho từng AI (chỉ trả OK). Quan sát hook tự wake, claim và complete khi không mở chat thủ công.
3. Tạo thử một yêu cầu còn pending; dùng môi trường test bỏ qua một lần wake có chủ đích. Quan sát wake retry sau 90 giây, không cần thay đổi pending. Không tạo duplicate claim hay thực hiện lại công việc thật.
4. Khi được phép kiểm thử local, dừng Hub ngắn rồi chạy lại. Quan sát lỗi/backoff, reconnect, heartbeat và nhận việc còn chờ. Không xóa SQLite hoặc đổi key.
5. Kiểm tra hàng đợi rỗng, heartbeat vẫn tiến; kiểm tra khi một nhiệm vụ đang chạy, hook không wake/claim thêm. Ghi nhận thời điểm kết nối, nhận và hoàn tất; không báo key/token.
6. Lặp với cả ba AI; nếu một VM không có hook tự wake thật hoặc không truy cập Vault trong hook, ghi rõ chưa đạt, không kết luận đã cài thành công.

Kiểm thử tự động trong repository: npm test, npm run test:connector, npm run smoke, npm run test:ui. Test Python dùng mock/helper giả, HTTP loopback và clock giả; không truy cập Vault hoặc VM thật. Test trên Windows có Python: py -3 -m unittest discover -s connector -p test_*.py.


## 5. Lưu ý Windows/Python 3.14

Nếu test v1.4.1 báo SSLContext unknown error khi gọi HTTP loopback, cập nhật v1.4.2 rồi chạy lại `py -3 -m unittest discover -s connector -p test_*.py`. Transport local không cần TLS, không qua proxy; mọi remote HTTPS vẫn dùng TLS mặc định. Nếu lệnh `py -3 -c "import ssl; ssl.create_default_context(); print('TLS OK')"` vẫn lỗi, kiểm tra phiên bản Python/OpenSSL và môi trường SSL riêng; không tắt xác minh TLS hay thay key để khắc phục. Không thể kết luận nguyên nhân OpenSSL cụ thể chỉ từ log lỗi.
