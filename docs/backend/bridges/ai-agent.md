# Bridge Docs — Trợ lý AI (`/v1/agent`)

> Đọc [api-response-envelope.md](./api-response-envelope.md) trước nếu chưa rõ cách response được bọc trong `{ success, data }`.
>
> Doc này mô tả **đúng hành vi hiện tại của server**, đọc trực tiếp từ `src/modules/ai-agent/nestjs/`.
> Thiết kế module & lý do kiến trúc: [`../ai-agent/README.md`](../ai-agent/README.md) · Danh mục tool: [`../ai-agent/tools.md`](../ai-agent/tools.md)

---

## Ba điều phải biết trước khi viết dòng code đầu tiên

1. **Module có thể bị TẮT.** `AGENT_ENABLED=false` → `AiAgentModule.forRoot()` không đăng ký
   controller nào, mọi route `/v1/agent/*` trả **404**. Client phải coi đây là *trạng thái bình
   thường* → ẩn UI trợ lý, **không** hiện toast đỏ.
2. **Endpoint stream là `POST`, không phải `GET`.** `EventSource` của browser **không dùng được**
   (chỉ GET, không gắn được header `Authorization`). Phải dùng `fetch` + `ReadableStream`, hoặc
   `http.Client().send()` trên Flutter.
3. **Trên endpoint stream, lỗi nghiệp vụ KHÔNG về dưới dạng HTTP status.** Header đã flush trước
   khi generator chạy → hết quota / hội thoại không tồn tại đều tới dưới dạng `event: error` với
   **HTTP 200**. Xem [§ Lỗi trên endpoint stream](#lỗi-trên-endpoint-stream--điểm-dễ-sai-nhất).

---

## Endpoints

| Method | Path | Ai được gọi | Ghi chú |
|--------|------|-------------|---------|
| POST | `/v1/agent/chat/stream` | Mọi user đã đăng nhập | Hỏi trợ lý, nhận SSE — **đường dùng chính cho UI chat** |
| POST | `/v1/agent/chat` | Mọi user đã đăng nhập | Trả một JSON. **Không trả form** — chỉ dùng cho read-only / health check |
| POST | `/v1/agent/actions/:id/confirm` | Chủ của form | **Nơi duy nhất** thực thi thao tác ghi |
| POST | `/v1/agent/actions/:id/cancel` | Chủ của form | Huỷ form đang chờ |
| GET | `/v1/agent/conversations` | Mọi user | Hội thoại của chính mình (phân trang, `ARCHIVED` bị ẩn) |
| GET | `/v1/agent/conversations/:id/messages` | Chủ hội thoại | Toàn bộ message, **không phân trang** |
| GET | `/v1/agent/conversations/:id/pending-actions` | Chủ hội thoại | Form còn hiệu lực — dựng lại sau khi reload |
| PATCH | `/v1/agent/conversations/:id` | Chủ hội thoại | Đổi tên |
| DELETE | `/v1/agent/conversations/:id` | Chủ hội thoại | Lưu trữ (soft delete → `ARCHIVED`) |
| POST | `/v1/agent/messages/:id/feedback` | Chủ hội thoại | Chấm điểm một câu trả lời (gọi lại = sửa điểm cũ) |
| GET | `/v1/agent/analytics/overview` | `ADMIN`, `HR`, `DIRECTOR` | Token/chi phí/chủ đề toàn hệ thống |
| GET | `/v1/agent/analytics/feedback` | `ADMIN`, `HR`, `DIRECTOR` | Bảng đánh giá: điểm theo chủ đề, theo tier, góp ý chữ |
| GET | `/v1/agent/analytics/conversations` | **chỉ `ADMIN`** | Danh sách hội thoại của nhân viên để xem lại |
| GET | `/v1/agent/analytics/conversations/:id/messages` | **chỉ `ADMIN`** | Toàn bộ một hội thoại. Mỗi lần gọi ghi một dòng nhật ký hệ thống |
| GET | `/v1/agent/analytics/me` | Mọi user | Token/chi phí của chính mình |

Trợ lý chỉ đọc được dữ liệu mà **chính người gọi** có quyền xem: mọi truy vấn bị giới hạn bởi
`actor` lấy từ JWT, **không bao giờ** từ tham số client gửi lên.

> ⚠️ Luồng `text/event-stream` được ghi thẳng qua `@Res()` nên **bỏ qua `ResponseInterceptor`**.
> Đừng đi tìm `{ success, data }` trong payload của SSE event.

---

## POST /v1/agent/chat/stream — đường dùng chính

### Request

```jsonc
{
  "message": "Tôi còn mấy ngày phép",   // bắt buộc, 1–2000 ký tự
  "conversationId": 12                  // tuỳ chọn; bỏ trống = mở hội thoại mới
}
```

Response headers server đặt sẵn:

```http
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache, no-transform
Connection: keep-alive
X-Accel-Buffering: no
```

### Các loại event

Khung SSE chuẩn: `event: <tên>\ndata: <json>\n\n`.

**Quy tắc quan trọng về shape:** mọi event **trừ `done`** đều mang thêm `type` (trùng tên event)
và `conversationId`. Riêng `done` mang **đúng** `ChatResponse` — **không có** `type`. Vì vậy parser
phải switch theo **tên event** ở dòng `event:`, **không** theo field `type`.

#### `status` — tiến độ, để vẽ trạng thái "đang…"

```jsonc
{ "type": "status", "stage": "routing", "conversationId": 12 }
{ "type": "status", "stage": "playbook", "playbookId": "leave-balance", "tier": "RULE", "conversationId": 12 }
{ "type": "status", "stage": "tool", "tool": "leave_getMyBalance", "conversationId": 12 }
```

| Field | Ghi chú |
|---|---|
| `stage` | `routing` \| `playbook` \| `tool` |
| `playbookId` | `null` = router không khớp chủ đề nào → câu trả lời sẽ là fallback |
| `tier` | `RULE` \| `EMBEDDING` \| `LLM` \| `FALLBACK` — tier nào đã quyết định |
| `tool` | Tên tool đang chạy, dùng để hiện "Đang tra quỹ phép…" |

`stage: "tool"` có thể xuất hiện **nhiều lần** trong một lượt.

#### `delta` — từng mảnh câu trả lời

```jsonc
{ "type": "delta", "text": "Bạn còn ", "conversationId": 12 }
```

Nối `text` theo thứ tự nhận được. **Không** tự thêm khoảng trắng hay newline.

#### `form` — cần người dùng xác nhận

```jsonc
{ "type": "form", "pendingActionId": 17, "form": { /* AgentForm */ }, "conversationId": 12 }
```

#### `chart` — biểu đồ do SERVER dựng

```jsonc
{
  "type": "chart",
  "tool": "report_getAttendance",
  "chart": {
    "type": "bar",
    "title": "Đi muộn và vắng theo nhân viên",
    "labels": ["Lương Chánh Sơn", "Ngô Gia Tự", "Đỗ Hồng Hạnh"],
    "series": [
      { "name": "Đi muộn", "data": [0, 0, 2] },
      { "name": "Vắng",    "data": [21, 21, 2] }
    ],
    "unit": "ngày",
    "source": "4 người có phát sinh"
  },
  "conversationId": 12
}
```

**Số liệu KHÔNG do LLM sinh ra.** Tool đọc tự dựng `chart` từ đúng dữ liệu nó vừa truy vấn,
rồi đi ra bằng event riêng — model không đọc, không sửa, không làm tròn, và cũng không tốn
token cho nó. Đây là cùng một nguyên tắc với form xác nhận: *LLM chỉ quyết CÁI GÌ, server
quyết BAO NHIÊU.*

| Field | Ghi chú |
|---|---|
| `tool` | Tool nào sinh ra biểu đồ này — dùng để gắn nhãn hoặc debug |
| `chart.type` | `bar` \| `line` \| `donut` |
| `chart.labels` | Nhãn trục hoành (hoặc nhãn từng lát với `donut`) |
| `chart.series` | Mỗi phần tử là một chuỗi; `data` khớp 1-1 **theo chỉ số** với `labels` |
| `chart.unit` | Đơn vị hiện sau con số trong tooltip: `ngày`, `giờ`, `%` |
| `chart.source` | Một dòng nói số liệu lấy từ đâu, ví dụ *"12 người nhiều nhất trong 30 người có phát sinh"* |

Một lượt có thể phát **nhiều** `chart` (model gọi nhiều tool). Không có `chart` là bình thường:
tool trả `null` khi không có gì đáng vẽ — mảng rỗng, toàn số 0, hoặc các phần không cộng đúng tổng.

**Quy tắc render — đừng bỏ qua:**

- Vẽ **đúng** những gì server gửi. Không cộng, không làm tròn, không suy thêm số nào. FE tự
  tính là con số trên hình khác con số trong câu trả lời, mà người xem không biết bên nào đúng.
- `labels` dài (tên người Việt 3–4 chữ) thì rút gọn **chỉ ở phần hiển thị trục**, giữ nguyên
  `labels` gốc cho tooltip. Web đang lấy hai chữ cuối: `Lê Thị Hằng Phương` → `Hằng Phương`.
- Khung biểu đồ phải `width: 100%` và `min-width: 0`. Để nó co theo nội dung thì canvas giữ
  kích thước lần vẽ trước → vòng lặp tự nuôi, tràn mép phải trên điện thoại.

#### `table` — bảng chi tiết do SERVER dựng

```jsonc
{
  "type": "table",
  "tool": "attendance_listMyIrregularDays",
  "table": {
    "title": "Ngày cần lưu ý — tháng 9/2026",
    "columns": [
      { "key": "date",     "label": "Ngày" },
      { "key": "status",   "label": "Trạng thái" },
      { "key": "checkIn",  "label": "Giờ vào" },
      { "key": "checkOut", "label": "Giờ ra" },
      { "key": "issue",    "label": "Ghi nhận" }
    ],
    "rows": [
      { "date": "03/09/2026 (T5)", "status": "Đi muộn", "checkIn": "08:17", "checkOut": "17:35", "issue": "Muộn 17 phút" },
      { "date": "11/09/2026 (T6)", "status": "Có mặt",  "checkIn": "08:05", "checkOut": "—",     "issue": "Thiếu giờ ra" }
    ],
    "source": "7 ngày có phát sinh"
  },
  "conversationId": 12
}
```

**Cùng một bất biến với `chart`: LLM KHÔNG viết ô nào.** Tool tự dựng bảng từ dữ liệu nó
vừa truy vấn, đi kênh riêng, không tốn token. Model được dặn rõ là KHÔNG tự gõ bảng
markdown — chép tay là sai, mà bảng sai thì người đọc vẫn tin vì nó trông rất thật.

| Field | Ghi chú |
|---|---|
| `tool` | Tool nào sinh ra bảng này |
| `table.columns[].key` | Khớp với khoá trong mỗi phần tử `rows` |
| `table.columns[].align` | `text` (mặc định) hoặc `number` — canh phải khi render |
| `table.rows` | Mảng object; **mọi giá trị là chuỗi ĐÃ FORMAT sẵn** (`'08:17'`, `'17 phút'`, `'—'`) |
| `table.source` | Một dòng nói số liệu lấy từ đâu |

**Quy tắc render:**

- Ô trống được server gửi là `'—'`, không phải chuỗi rỗng hay `null`. Đừng tự thay bằng
  chữ khác — cùng một ý mà hai màn hình hiện hai kiểu là người dùng tưởng dữ liệu khác nhau.
- Không tự sắp xếp lại, không tự cộng dòng tổng. Thứ tự dòng là thứ tự server đã chốt.
> 🐞 **Sửa 12/10/2026 — trước ngày này event `table` CHƯA BAO GIỜ được phát.** Lớp bọc
> dịch nhãn enum (`withEnumLabels`) chuyển tiếp `buildChart` nhưng quên `buildTable`, nên
> `tool.buildTable` ở engine luôn `undefined`. Hệ quả im lặng: danh sách `tableTools` trong
> system prompt luôn rỗng → model tưởng phải tự gõ bảng markdown và chép lại từng ngày
> bằng tay. Client đã viết phần render `table` thì nay nó mới thực sự nhận được dữ liệu.

- Không có `table` là bình thường: tool trả 0 dòng thì KHÔNG phát event, và model sẽ nói
  thẳng bằng lời là không có ngày nào.
- Bảng có thể dài (~30 dòng/tháng) — cuộn ngang trên mobile, đừng cắt bớt dòng.

Một lượt có thể phát **nhiều** `table`, và `table` đi song song với `chart` (một tool có
thể có cả hai).

**Bảng cũng được LƯU cùng tin nhắn**, như `chart`. Mở lại hội thoại cũ qua
`GET /v1/agent/conversations/:id/messages` thì mỗi tin nhắn có thể kèm:

```jsonc
{ "id": 7, "role": "assistant", "text": "…", "charts": [ /* … */ ], "tables": [ /* … */ ], "suggestions": [ /* … */ ] }
```

Hai khoá này **vắng mặt** khi lượt đó không có gì đính kèm — không phải mảng rỗng. Client
kiểm `message.tables?.length` chứ đừng kiểm `'tables' in message`.

#### `suggestions` — nút gợi ý, thêm 09/12/2026

```jsonc
{
  "type": "suggestions",
  "tool": "violation_getMyMonthlyStatus",
  "suggestions": [
    { "label": "Tạo phiếu giải trình ngày 18/11", "message": "Tạo phiếu giải trình quên chấm công vào ngày 18/11/2026" },
    { "label": "Tạo phiếu giải trình ngày 21/11", "message": "Tạo phiếu giải trình quên chấm công ra ngày 21/11/2026" }
  ],
  "conversationId": 12
}
```

Nút hiện dưới câu trả lời. **Bấm nút = gửi `message` như một câu chat bình thường** (cùng
`/chat/stream`, cùng `conversationId`): câu đó hiện trong khung chat như người dùng tự gõ, trợ lý
đọc và mở form. Không có endpoint riêng cho nút, nên nút không thêm quyền gì và không bỏ qua form
xác nhận. Lý do chọn cách này (user chốt): nhiều người chưa biết tạo đơn được trong chat, nhìn câu
mẫu là học được cách tự gõ.

| Field | Ghi chú |
|---|---|
| `label` | Chữ trên nút, ngắn. Hai nút cùng ngày thì có thêm loại: `Tạo phiếu giải trình ngày 18/11 (về sớm)` |
| `message` | Câu gửi đi khi bấm. Gửi NGUYÊN VĂN, không sửa: câu được dựng để router và model hiểu ngay |
| `tool` | Tool sinh ra nút |

Cùng bất biến với `table`: **nút do server dựng từ dữ liệu thật, model không viết nút.**
Hiện có ở `violation_getMyMonthlyStatus` và `attendance_listMyIrregularDays`: tối đa 4 nút, chỉ
ngày chưa có phiếu đang chờ hoặc đã duyệt và còn hạn nộp. Một lượt có thể có nhiều event
`suggestions` (hai tool cùng gợi ý); gộp lại và bỏ trùng theo `message`.

**Quy tắc render:**

- Hàng nút đặt dưới bảng, trước form. Tràn thì xuống dòng (`flex-wrap`), không cuộn ngang.
- Đang gửi một câu (đang stream) thì khoá mọi nút, tránh bấm hai lần ra hai form.
- Bấm xong thì ẩn hàng nút của tin nhắn đó, hoặc chỉ hiện nút ở tin nhắn trợ lý **mới nhất**:
  nút ở tin cũ vẫn dùng được nhưng dễ làm người dùng tạo trùng phiếu.

**Lưu cùng tin nhắn** như `tables`: `GET /v1/agent/conversations/:id/messages` trả thêm
`suggestions` (cùng hình dạng, đã gộp và bỏ trùng). **Vắng mặt** khi lượt đó không có nút.

> Flutter: parser mẫu ở mục "Flutter — SSE client" yield mọi event theo tên, nên app cũ chỉ cần
> bỏ qua tên lạ trong `switch`. Chưa làm nút thì không vỡ gì; trợ lý vẫn nhắc câu mẫu bằng chữ.

#### `done` — kết thúc, kèm số liệu

```jsonc
{
  "conversationId": 12,
  "messageId": 89,                    // id tin nhắn trả lời — cần để chấm điểm
  "answer": "Bạn còn 8 ngày phép năm.",
  "playbookId": "leave-balance",
  "routerTier": "RULE",
  "toolsCalled": ["leave_getMyBalance"],
  "usage": { "promptTokens": 1820, "completionTokens": 143, "cachedPromptTokens": 0, "costUsd": 0.00021 },
  "feedbackPrompt": null              // thường là null — xem mục "Đánh giá câu trả lời"
}
```

`answer` là **toàn văn** — dùng để tự kiểm tra chuỗi `delta` đã ghép đúng, hoặc bỏ qua nếu đã
render theo delta. `usage.costUsd` có thể `null` khi provider không báo giá.

`messageId` là `null` trong trường hợp hiếm: server không lưu được tin nhắn (lỗi ghi DB). Lúc đó
không có gì để chấm điểm — ẩn phần đánh giá đi, đừng gửi `feedback` với id đoán.

> ⚠️ `done` giờ được phát **sau khi** server đã lưu tin nhắn trả lời (trước đây lưu sau).
> Đổi lại event cuối chậm thêm một lần ghi DB (vài ms) để `messageId` đi cùng nó — không thì
> client phải gọi thêm một vòng API chỉ để biết id. Thứ tự event **không đổi**.

#### `error` — luồng chết giữa đường

```jsonc
{ "message": "Đã dùng hết hạn mức token trong ngày" }
```

Chỉ có `message` — **không** `code`, **không** `type`.

**Từ 19/11/2026 câu báo lỗi được LƯU vào hội thoại** khi lỗi xảy ra sau lúc server đã lưu câu hỏi
(nhà cung cấp AI từ chối, hết giờ, đứt mạng). Mở lại hội thoại qua
`GET /v1/agent/conversations/:id/messages` thì lượt đó là một tin `assistant` có trường `error` mang
đúng chuỗi `message` vừa nhận, nên F5 không còn làm mất bong bóng lỗi. Lỗi xảy ra trước khi lưu câu
hỏi (trợ lý bị tắt, hết hạn mức, `conversationId` không tồn tại) thì không lưu gì, kể cả câu hỏi.

### Thứ tự event được bảo đảm

```
status(routing)
  → status(playbook)
  → [status(tool) → [chart]? → [table]? → [suggestions]?]*   ← 0..n lần; đi NGAY SAU tool sinh ra chúng
  → [form]?                      ← 0..1 lần, chỉ khi model gọi tool ghi
  → delta*                       ← 0..n lần
  → done                         ← đúng 1 lần, luôn là event cuối
```

- `form` **luôn** đi trước `delta` + `done` của cùng lượt. Nhận `form` rồi thì vẫn còn `done` phía
  sau — **đừng đóng luồng sớm**.
- `chart` cũng đi **trước** `delta`. Gom lại rồi render dưới phần chữ; đừng chen vào giữa luồng
  chữ đang stream.
- Khi có `form`, server tự sinh một `delta` mặc định nếu model không nói gì:
  *"Mình đã chuẩn bị sẵn thông tin bên dưới. Bạn kiểm tra rồi xác nhận giúp nhé."*
- `error` **thay thế** `done`. Sau `error` luồng đóng ngay.
- **Hội thoại mới:** `conversationId` chỉ biết được từ event đầu tiên. Lưu lại ngay (mọi event
  non-`done` đều có) để lượt hỏi kế tiếp gửi kèm.

### Lỗi trên endpoint stream — điểm dễ sai nhất

Server `flushHeaders()` **trước** khi generator chạy. Từ mốc đó không đổi được HTTP status nữa.

| Xảy ra ở | Ví dụ | Client nhận được |
|---|---|---|
| **Trước** handler (guard, ValidationPipe) | Token sai/hết hạn · `message` rỗng hoặc > 2000 ký tự | **HTTP JSON thật**: `401` / `400` + envelope `{ success: false, ... }` |
| **Trong** generator | Hết hạn mức token · trợ lý bị tắt cho tài khoản · `conversationId` không tồn tại · provider LLM lỗi | **HTTP 200** + `event: error` với `{ "message": "..." }` |

> Swagger của endpoint này khai `403` cho trường hợp hết hạn mức. Đó là **mô tả ý nghĩa**, không
> phải status thực tế trên đường stream. Muốn status thật, gọi `POST /v1/agent/chat`.

Ba message lỗi nghiệp vụ hiện có (nguyên văn):

- `Trợ lý AI đang bị tắt cho tài khoản này`
- `Đã dùng hết hạn mức token trong ngày`
- `Đã dùng hết hạn mức chi phí trong ngày`

### Hạ tầng client phải tự lo

| Vấn đề | Thực tế | Việc của client |
|---|---|---|
| **Không có heartbeat** | Server không gửi comment `:` giữ nhịp. Tier `LLM` + tool chậm có thể im lặng vài giây | Timeout theo **khoảng lặng giữa hai event** (khuyến nghị 60s, khớp `AGENT_LLM_TIMEOUT_MS`), không phải timeout tổng |
| **Client ngắt giữa chừng** | Server phát hiện qua `res.writableEnded`, **vẫn lưu** phần đã sinh với `stopReason: ABANDONED` | `AbortController` (web) / `client.close()` (Dart). Mở lại hội thoại sẽ thấy câu trả lời dở — hiển thị bình thường, không coi là lỗi |
| **Proxy đệm luồng** | Server đã gửi `X-Accel-Buffering: no` | Nếu vẫn thấy cả luồng về một cục → kiểm tra proxy/CDN phía client (ngrok, Cloudflare) |
| **Ngrok (dev)** | — | Giữ `NGROK_HEADERS` như các request khác |
| **Không resume được** | Không có `id:` / `Last-Event-ID` | Lỗi giữa luồng → hỏi lại từ đầu. **Đừng auto-retry**: mỗi lần hỏi là một lần tốn token |

---

## POST /v1/agent/chat — bản không stream

Cùng request body. Trả **201** + envelope:

```jsonc
{
  "success": true,
  "data": {
    "conversationId": 12,
    "answer": "Bạn còn 8 ngày phép năm.",
    "playbookId": "leave-balance",
    "routerTier": "RULE",
    "toolsCalled": ["leave_getMyBalance"],
    "usage": { "promptTokens": 1820, "completionTokens": 143, "cachedPromptTokens": 0, "costUsd": 0.00021 }
  }
}
```

| Status | Khi nào |
|---|---|
| `201` | Thành công |
| `400` | `message` rỗng / quá 2000 ký tự |
| `401` | Token sai hoặc hết hạn |
| `403` | Hết hạn mức token/chi phí, hoặc trợ lý bị tắt cho tài khoản |
| `404` | `conversationId` không tồn tại (hoặc không thuộc người gọi) |

> ⚠️ **Hạn chế thật:** endpoint này **không trả về form**. Nếu model gọi tool ghi, bản ghi
> `AgentPendingAction` vẫn được tạo nhưng response chỉ có `answer` bằng lời — không có
> `pendingActionId` lẫn `form`. Muốn lấy phải gọi thêm `GET /agent/conversations/:id/pending-actions`.
>
> → **UI chat phải dùng `/chat/stream`.** Dùng `/chat` chỉ cho read-only, health check, integration test.

---

## Form-in-chat — luồng human-in-the-loop

### Nguyên tắc bất biến (đừng tìm cách đi đường tắt)

1. **LLM không bao giờ ghi dữ liệu.** Model gọi tool ghi → engine chỉ *dựng form* rồi dừng lượt.
2. **Chỉ `POST /agent/actions/:id/confirm` thực thi ghi.** Không có đường nào khác.
3. **Dữ liệu thực thi là payload client gửi lên** — giá trị người dùng đã soát trong form,
   **không** phải `draftPayload` mà model đoán.
4. **Không có mức "tự chạy không hỏi".** Mọi tool ghi đều có `confirmLevel`.

### Shape `AgentForm`

```jsonc
{
  "title": "Xác nhận đơn nghỉ phép",
  "confirmLevel": "L1_CREATE",          // "L1_CREATE" | "L2_DECIDE" | "L2_CHANGE"
  "fields": [
    { "name": "_employee", "label": "Người xin nghỉ", "type": "readonly", "required": false,
      "value": "Nguyễn Văn A", "source": "system" },
    { "name": "leaveTypeId", "label": "Loại phép", "type": "select", "required": true,
      "value": 1, "source": "system",
      "options": [ { "value": 1, "label": "Phép năm" }, { "value": 4, "label": "Nghỉ không lương" } ],
      "helpText": "Đang để mặc định — danh sách chỉ gồm loại phép bạn được xin." },
    { "name": "startDate", "label": "Từ ngày",  "type": "date",     "required": true, "value": "2026-09-25", "source": "llm" },
    { "name": "endDate",   "label": "Đến ngày", "type": "date",     "required": true, "value": "2026-09-25", "source": "llm" },
    { "name": "reason",    "label": "Lý do",    "type": "textarea", "required": true, "value": "Việc gia đình", "source": "llm",
      "helpText": "Nghỉ từ 3 ngày trở lên nên ghi lý do chi tiết." }
  ],
  "context": [
    { "label": "Số ngày nghỉ",     "value": "2 ngày" },
    { "label": "Quỹ phép còn lại", "value": "8 ngày" }
  ],
  "warnings": ["Số ngày xin nghỉ (3) vượt quá quỹ phép còn lại (1 ngày)."],
  "submitLabel": "Gửi đơn",
  "successMessage": "Đã gửi đơn nghỉ phép. Đơn đang chờ quản lý duyệt."
}
```

### ⛔ `source` và `type` là HAI chuyện khác nhau — render sai là sai nghiệp vụ

| Field | Nghĩa | Client phải làm gì |
|---|---|---|
| `source` | **Nguồn** của giá trị | `"llm"` = model đoán từ câu nói → **BẮT BUỘC đánh dấu trực quan** (badge "AI đoán", viền màu…) để người dùng biết chỗ nào cần soát. `"system"` = server điền từ DB/mặc định |
| `type` | **Quyền sửa** + kiểu widget | Chỉ `"readonly"` là khoá. Mọi type khác đều cho sửa |

Một field `source: "system"` **vẫn sửa được**. Ví dụ "Loại phép" mặc định là *Phép năm* khi model
không nói gì — người dùng đổi thoải mái. **Đừng disable field chỉ vì `source: "system"`.**

`type` khả dụng: `text` · `textarea` · `number` · `date` · `select` · `readonly`.
`options` chỉ xuất hiện khi `type: "select"`.

### Ô bắt buộc, ô ẩn hiện theo ô khác

| Thuộc tính | Nghĩa | Client làm gì |
|---|---|---|
| `required: true` | Bắt buộc **cố định** | Chặn gửi khi trống, bất kể ô khác chọn gì |
| `requiredWhen: { field, equals: string[] }` | Bắt buộc **khi** ô `field` đang có giá trị nằm trong `equals` (so dạng chuỗi) | Đánh giá lại mỗi lần ô `field` đổi; không khớp thì ô này không bắt buộc |
| `visibleWhen: { field, equals: string[] }` | Chỉ hiện khi ô `field` khớp `equals` | Ẩn thì **không gửi** ô này khi xác nhận |
| `minLength` | Độ dài tối thiểu sau khi bỏ khoảng trắng hai đầu | Ô đã có chữ mà ngắn hơn thì chặn gửi (ô trống do `required`/`requiredWhen` quyết) |

Server luôn gửi ô bắt buộc-theo-lựa-chọn là `required: false` **kèm** `requiredWhen`; không bao giờ `required: true`
kèm `requiredWhen` (từng có ở `kpi_giveFeedback`, `task_transition` bản nháp 26/11/2026, đã sửa). Ví dụ: phản hồi KPI
bắt buộc khi `agreed = "false"`; lý do bắt buộc và chỉ hiện khi `action` là `return`, `reopen`, `cancel`. Server vẫn
kiểm lại mọi thứ lúc xác nhận nên không ghi sai dữ liệu, nhưng gửi rồi bị từ chối là **mất lượt xác nhận** (form
khoá, phải hỏi lại): client phải chặn trước theo đúng bảng trên.

### Quy tắc render khác

- **`context` là dữ liệu do SERVER đọc từ DB**, không phải lời văn của model → render như panel số
  liệu tin cậy, với **mọi** `confirmLevel`. Với `L2_DECIDE` đây là nội dung thật của đơn đang được duyệt; với
  `L2_CHANGE` (từ 19/11/2026: dời, huỷ lượt họp; từ 26/11/2026: chuyển trạng thái, đổi hạn việc, phản hồi phiếu
  KPI) là dữ liệu HIỆN TẠI của bản ghi sắp bị sửa hay huỷ (phòng, giờ, chủ trì, tiêu đề nếu người xem được thấy;
  trạng thái, người làm, hạn, phiên bản của việc; điểm, xếp loại, nhận xét của phiếu). Đừng chỉ hiện panel khi `confirmLevel === 'L2_DECIDE'`.
- **`confirmLevel` lạ thì vẫn render form như thường** (dùng `fields`, `context`, `warnings`, `submitLabel`):
  server có thể thêm mức mới. Muốn đổi màu nút theo mức thì `L2_CHANGE` nên trông như thao tác sửa, huỷ (ví dụ
  màu cảnh báo), khác nút "Gửi đơn".
- **`warnings` phải hiện nổi bật** và **không được chặn submit**. Server cố tình cho phép gửi kèm
  cảnh báo (ví dụ vượt quỹ phép) — quyết định là của người dùng, không phải của client.
- `successMessage` là câu hiện sau khi commit xong. Server **cũng tự lưu** nó thành message `SYSTEM`
  trong hội thoại → client **không cần** tự chèn; nó sẽ có ở lần load messages kế tiếp.
- `_employee` (prefix `_`) là field trang trí readonly. **Không cần** gửi lại khi confirm.

### Form sống 15 phút — và reload trang là mất

Form đẩy qua SSE nên **refresh trang là mất khỏi UI**, trong khi bản ghi phía server vẫn `PENDING`
tới **15 phút** (`FORM_TTL_MS`).

→ Khi mở lại một hội thoại, **luôn** gọi `GET /v1/agent/conversations/:id/pending-actions`:

```jsonc
{
  "success": true,
  "data": [
    {
      "id": 17,                        // ← chính là pendingActionId
      "toolName": "leave_createRequest",
      "form": { /* AgentForm như trên */ },
      "expiresAt": "2026-09-24T09:31:00.000Z"
    }
  ]
}
```

> 🔁 **Lưu ý tên field:** event SSE gọi là `pendingActionId`, endpoint này gọi là `id`. Cùng một giá
> trị — chuẩn hoá về một tên trong model của client.

Dùng `expiresAt` để đếm ngược / tự ẩn form. Mảng rỗng = không có gì đang chờ.

### POST /v1/agent/actions/:id/confirm

```jsonc
{
  "payload": {
    "leaveTypeId": 1,
    "startDate": "2026-09-25",
    "endDate": "2026-09-25",
    "reason": "Việc gia đình"
  }
}
```

**Quy tắc dựng `payload`:** lấy `name` → giá trị hiện tại của mọi field người dùng thấy, bỏ field
`readonly`/trang trí. Gửi **giá trị sau khi người dùng đã sửa**, không phải `value` gốc.

Với `leave_createRequest` (tool ghi duy nhất hiện có), server đọc đúng các key sau:

| Key | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| `leaveTypeId` | `number ≥ 1` | ✅ | Thiếu → 400 `Thiếu loại phép` |
| `startDate` | `YYYY-MM-DD` | ✅ | Thiếu → 400 `Thiếu ngày bắt đầu` |
| `endDate` | `YYYY-MM-DD` | ➖ | Bỏ trống → server lấy `= startDate` |
| `reason` | `string` không rỗng | ✅ | Thiếu → 400 `Thiếu lý do nghỉ` |
| `halfDayPeriod` | `"MORNING"` \| `"AFTERNOON"` | ➖ | Chỉ gửi khi form có field này |

Key ngoài danh sách bị bỏ qua. Server tự đóng dấu nhận diện AI vào `reason` trước khi ghi
(`withAiProvenance`) — client **không** cần thêm gì.

Response **201**:

```jsonc
{
  "success": true,
  "data": {
    "pendingActionId": 17,
    "toolName": "leave_createRequest",
    "result": { /* nguyên văn object Service nghiệp vụ trả về — ở đây là đơn nghỉ vừa tạo */ },
    "message": "Đã gửi đơn nghỉ phép. Đơn đang chờ quản lý duyệt."
  }
}
```

`result` là **kiểu mở** (`unknown`). **Đừng bind chặt vào shape của nó** — hiện `message` cho người
dùng, cần chi tiết đơn thì gọi [leave-requests.md](./leave-requests.md) như bình thường.

`message` thường bằng `form.successMessage`. Từ 19/11/2026, tool nào cho người dùng đổi trong form chính thứ mà
câu báo nêu (`office_bookRoom`, `office_changeBooking`, `office_cancelBooking`, `office_setSupplyLine`) thì server
dựng `message` từ KẾT QUẢ thật, ví dụ "Đã đặt Phòng B (Văn phòng Hữu Nghị) 14:00–15:00 ngày 20/11/2026. …" dù form
mở với Phòng A. Luôn hiện `message` của response.

Key `payload` của bốn tool Hành chính văn phòng (đúng `name` của field trong form):

| Tool | Key |
|---|---|
| `office_bookRoom` | `roomId`, `date`, `startTime` (`HH:mm`), `endTime` (`HH:mm`), `title`, `isPrivate` (`"true"`/`"false"`), `note` |
| `office_changeBooking` | `bookingId`, `date`, `startTime`, `endTime`, `roomId` (server chỉ gửi phòng và giờ xuống service, key khác bị bỏ) |
| `office_cancelBooking` | `bookingId`, `reason` (bắt buộc khi lượt không phải của mình; field có `requiredWhen` theo `bookingId`) |
| `office_setSupplyLine` | `requestId`, `itemId`, `quantity` (số nguyên ≥ 1), `overQuotaReason`, `note` |

Key `payload` của bốn tool Công việc và KPI (từ 26/11/2026; `message` của cả bốn cũng dựng từ kết quả thật):

| Tool | Key |
|---|---|
| `task_create` | `title` (1–300 ký tự), `assigneeId`, `dueDate` (`YYYY-MM-DD`), `points` (1, 2, 3, 5 hoặc 8), `priority` (`LOW` \| `NORMAL` \| `HIGH` \| `URGENT`), `projectId` (`""` = việc lẻ), `description` (≤2000); từ 27/11/2026 thêm `watcher1`..`watcher3`, `reviewerId`, `groupId`, `sprintId` (ô `select`, `""` = bỏ trống), `check1`..`check10` (mục kiểm tra, chữ) |
| `task_transition` | `taskRef` (giá trị option, dạng `"<id>:<phiên bản>"`, gửi nguyên), `action` (`start` \| `submit` \| `accept` \| `return` \| `self_close` \| `reopen` \| `cancel` \| `back_to_todo`), `reason` (bắt buộc với `return`, `reopen`, `cancel`: field có `requiredWhen`, `visibleWhen` theo `action`), `qualityScore` (`""` hoặc 1–5, chỉ khi `accept`: `visibleWhen`) |
| `task_changeDue` | `taskRef` (như trên), `dueDate`, `reason` (bắt buộc, trừ đặt hạn lần đầu cho việc chưa có hạn) |
| `task_requestDue` | `taskRef` (như trên), `dueDate`, `reason` (bắt buộc) |
| `kpi_giveFeedback` | `reviewId`, `agreed` (`"true"`/`"false"`), `feedback` (bắt buộc khi `agreed = "false"`: `requiredWhen`) |

### Các trạng thái lỗi của confirm

| HTTP | `error.code` | `error.message` (nguyên văn) | Ý nghĩa & việc của client |
|---|---|---|---|
| `404` | `NOT_FOUND` | `Không tìm thấy thao tác cần xác nhận` | ID sai, hoặc form của người khác → ẩn form |
| `409` | `CONFLICT` | `Thao tác này đã được thực hiện rồi` | Đã commit. **Không** hiện lỗi đỏ — hiện "đã gửi rồi" và ẩn form |
| `409` | `CONFLICT` | `Thao tác này không còn hiệu lực` | Đã cancel/expire/superseded → ẩn form |
| `409` | `CONFLICT` | `Form đã hết hạn. Bạn hỏi lại giúp mình nhé.` | Quá 15 phút → ẩn form, mời hỏi lại |
| `409` | `CONFLICT` | `Dữ liệu đã thay đổi kể từ lúc form được tạo. Bạn hỏi lại để mình dựng form mới nhé.` | Dữ liệu gốc đổi giữa lúc dựng form và lúc bấm (đơn bị người khác duyệt, quỹ phép đổi) → ẩn form, mời hỏi lại |
| `409` | `CONFLICT` | `Thao tác này đang được xử lý` | Hai request đồng thời, chỉ một cái thắng → **không retry** |
| `400` | `BAD_REQUEST` | `Thao tác không còn được hỗ trợ` | Tool bị bỏ khỏi registry sau khi form được tạo |
| `400` | `BAD_REQUEST` | *(message từ Service nghiệp vụ)* | Payload thiếu field, hoặc `LeaveService` từ chối (trùng đơn, hết quỹ…) → **hiện nguyên văn message**, giữ form để người dùng sửa |

**Idempotency:** server chiếm quyền thực thi (`settlePendingAction → CONFIRMED`) **trước khi** gọi
commit → bấm hai lần chỉ chạy một lần. Client vẫn nên disable nút sau cú bấm đầu.

**Khi commit fail (400):** bản ghi **giữ nguyên `CONFIRMED`** kèm lý do lỗi — server không mở lại
cho lần bấm thứ hai vì không biết Service đã ghi tới đâu. Nghĩa là **cùng một `pendingActionId`
không confirm lại được**. Phải mời người dùng hỏi lại để dựng form mới; **đừng cho bấm lại nút cũ**.

### POST /v1/agent/actions/:id/cancel

```jsonc
{ "success": true, "data": { "cancelled": true } }
```

`cancelled: false` = bản ghi đã ở trạng thái khác (đã confirm/expire) → coi như form không còn hiệu
lực, ẩn đi. `404` nếu không tìm thấy.

---

## GET /v1/agent/conversations — Danh sách hội thoại

`page ≥ 1` (mặc định 1) · `limit` 1–**50** (mặc định 20). Mới nhất trước. `ARCHIVED` **không** hiện.

```jsonc
{
  "success": true,
  "data": [
    {
      "id": 12,
      "title": "Quỹ phép tháng 9",                  // null nếu chưa đặt được tên
      "lastMessageAt": "2026-09-24T09:16:00.000Z",  // null nếu chưa có message
      "createdAt": "2026-09-24T09:10:00.000Z",
      "messageCount": 4
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 37, "totalPages": 2 }
}
```

> 💡 **Tiêu đề tự đổi sau lượt đầu.** Mở hội thoại mới → server đặt tiêu đề tạm = câu hỏi cắt 120 ký
> tự, rồi **sau khi trả lời xong** mới nhờ model đặt tên gọn hơn (fire-and-forget). Muốn thấy tên đẹp
> thì refresh danh sách sau `done`, hoặc chấp nhận tên tạm tới lần load kế tiếp.

---

## GET /v1/agent/conversations/:id/messages

Trả **toàn bộ** message, cũ → mới, **không phân trang**.

```jsonc
{
  "success": true,
  "data": [
    { "id": 88, "role": "user",      "text": "Tôi còn mấy ngày phép?", "createdAt": "2026-09-24T09:10:00.000Z" },
    { "id": 89, "role": "assistant", "text": "Bạn còn 8 ngày phép năm.", "createdAt": "2026-09-24T09:10:04.000Z" },
    { "id": 92, "role": "system",    "text": "Đã gửi đơn nghỉ phép. Đơn đang chờ quản lý duyệt.", "createdAt": "2026-09-24T09:15:00.000Z" },
    {
      "id": 95, "role": "assistant", "text": "Báo cáo chuyên cần tháng 8/2026…",
      "charts": [ { "type": "bar", "title": "Đi muộn và vắng theo nhân viên", "labels": ["…"], "series": [] } ],
      "feedback": {
        "messageId": 95, "rating": "GREAT", "ratingLabel": "Rất hay", "comment": null,
        "createdAt": "2026-09-24T09:21:00.000Z", "updatedAt": "2026-09-24T09:21:00.000Z"
      },
      "createdAt": "2026-09-24T09:20:00.000Z"
    }
  ]
}
```

**`feedback` chỉ xuất hiện khi CHÍNH NGƯỜI GỌI đã chấm câu trả lời đó** — không bao giờ là điểm của
người khác, và tin nhắn chưa chấm thì không có trường này. Xem mục "Đánh giá câu trả lời".

**`error` chỉ xuất hiện ở lượt trả lời hỏng giữa chừng**, mang đúng câu báo lỗi người dùng đã thấy
qua `event: error`:

```jsonc
{ "id": 97, "role": "assistant",
  "text": "Trợ lý đã dùng hết hạn mức của dịch vụ AI. Vui lòng báo quản trị viên.",
  "error": "Trợ lý đã dùng hết hạn mức của dịch vụ AI. Vui lòng báo quản trị viên.",
  "createdAt": "2026-11-19T03:27:26.000Z" }
```

- Hỏng trước khi sinh chữ nào thì `text` bằng chính câu lỗi, để client chưa biết trường `error` vẫn
  hiện được một bong bóng có nội dung.
- Hỏng sau khi đã stream được vài chữ thì `text` là phần chữ dở, còn `error` là câu lỗi.
- Client mới: thấy `error` thì vẽ bong bóng lỗi với nội dung `error`, giống lúc nhận `event: error`,
  và không hiện nút sao chép hay chấm điểm cho tin đó.
- Câu lỗi không bao giờ được gửi ngược lên model ở lượt sau.
- `GET /v1/agent/analytics/conversations/:id/messages` (ADMIN) trả cùng trường này, để tra lại sự cố.
- Thống kê `answers` của `GET /v1/agent/analytics/overview` không đếm các tin lỗi.

**`charts` chỉ xuất hiện khi lượt đó CÓ biểu đồ** — tin nhắn cũ và mọi lượt không vẽ đều
không có trường này, nên client cũ không vỡ. Biểu đồ được lưu ngay trong nội dung tin nhắn,
vì vậy mở lại hội thoại vẫn còn hình; nếu chỉ dựa vào SSE thì reload trang là mất sạch.
Shape của mỗi phần tử giống hệt `chart` trong event `chart`.

| `role` | Render |
|---|---|
| `user` | Bong bóng người dùng |
| `assistant` | Bong bóng trợ lý |
| `system` | Dòng thông báo giữa luồng — đây là kết quả của một lần confirm thành công |

`role` đã hạ về **chữ thường** (DB lưu `USER`/`ASSISTANT`/`SYSTEM`). `text` đã được rút từ cấu trúc
khối nội bộ — client **không** cần biết cấu trúc đó.

Message có thể là câu trả lời dở nếu người dùng đã ngắt luồng giữa chừng. `404` nếu hội thoại không
tồn tại hoặc không thuộc người gọi.

---

## PATCH /v1/agent/conversations/:id — Đổi tên

```jsonc
// request
{ "title": "Quỹ phép tháng 9" }          // 1–200 ký tự
// response
{ "success": true, "data": { "renamed": true } }
```

---

## DELETE /v1/agent/conversations/:id — Lưu trữ

Soft delete → `ARCHIVED`. **Không xoá dữ liệu.**

```jsonc
{ "success": true, "data": { "archived": true } }
```

`404` nếu không tồn tại hoặc **đã** lưu trữ → client nên xoá khỏi danh sách ngay (optimistic) và coi
`404` là "vốn đã archived rồi".

---

## Đánh giá câu trả lời — "thi thoảng hỏi ý kiến"

Người dùng chấm điểm **từng câu trả lời**, không chấm cả hội thoại: một hội thoại có lượt tốt lượt
tệ, chấm cả cụm thì không ai biết phải sửa chỗ nào.

### Ai quyết định khi nào hiện — SERVER, không phải client

Event `done` (và response của `POST /chat`) có trường `feedbackPrompt`:

```jsonc
"feedbackPrompt": {
  "messageId": 89,
  "question": "Câu trả lời này có giúp được bạn không?",
  "options": [                                  // thứ tự = thứ tự hiển thị, tệ → tốt
    { "value": "BAD",     "label": "Tệ" },
    { "value": "AVERAGE", "label": "Trung bình" },
    { "value": "USEFUL",  "label": "Hữu dụng với tôi" },
    { "value": "GREAT",   "label": "Rất hay" }
  ],
  "commentPlaceholder": "Muốn nói thêm gì không? (không bắt buộc)"
}
```

- **`null` (phần lớn các lượt) → không hiện gì.** Đây là trạng thái bình thường.
- Có giá trị → hiện thanh đánh giá dưới câu trả lời đó.

**Đừng tự đặt nhịp hỏi ở client, và đừng hỏi mọi lượt.** Nhịp do server tính để web và mobile hỏi
giống nhau — không thì số liệu hai nền tảng không so được với nhau. Luật hiện tại (đổi được bằng
biến môi trường, client không cần biết): hỏi ở câu trả lời **thứ 2, 7, 12…** của mỗi hội thoại, cộng
thêm **mọi lượt agent không giúp được gì** (fallback / lỗi tool / lỗi model); chấm một lần rồi thì
**im 12 giờ**, kể cả ở hội thoại khác.

**Đừng hardcode 4 nhãn tiếng Việt ở client.** Chúng nằm ở một chỗ duy nhất trên server
(`src/common/constants/vi-labels.ts`) và đi kèm trong `options` — hardcode thì sửa chữ ở server xong
app vẫn hiện chữ cũ. Mã (`BAD`/`AVERAGE`/`USEFUL`/`GREAT`) mới là thứ ổn định để so sánh.

### Hai hệ quả của luật nhịp mà client hay tưởng là bug

**Bỏ qua lời mời KHÔNG kích hoạt quãng nghỉ 12 giờ.** Quãng nghỉ đếm từ lần người dùng thật sự
**chấm**, không phải từ lần server **hỏi**. Nên người bỏ qua thanh đánh giá ở câu trả lời thứ 2 vẫn
gặp lại nó ở câu thứ 7 trong cùng hội thoại. Đây là chủ ý: người bỏ qua thường là người đang dở
việc, không phải người từ chối trả lời.

**Đừng tự chặn lần mời thứ hai ở client.** Làm vậy là lặng lẽ sửa luật nhịp của server, và số liệu
web với mobile hết so được với nhau — đúng thứ mà việc đặt quyết định ở server sinh ra để tránh.

Phân biệt cho rõ: **cùng một câu trả lời** thì không bao giờ bị mời hai lần — server chặn sẵn bằng
`alreadyRated`. Thứ lặp lại là lời mời ở **một câu trả lời khác**.

**`feedbackPrompt` luôn `null` có thể là cấu hình, không phải hỏng.** Server tắt được hẳn việc mời
chấm bằng `AGENT_FEEDBACK_ENABLED=false`. Khi đó **không lượt nào** có `feedbackPrompt`, nhưng
`POST /v1/agent/messages/:id/feedback` vẫn sống và vẫn ghi bình thường. Hai hệ quả cho client:

- Đừng coi "mãi không thấy thanh đánh giá" là lỗi phía mình rồi dựng nhịp hỏi riêng để bù.
- Nếu app có đường cho người dùng chủ động chấm (ví dụ nút `⋯` trên mỗi câu trả lời) thì nó vẫn
  chạy được khi tính năng mời đã tắt. **Mời chấm** và **nhận điểm** là hai thứ tách rời.

### POST /v1/agent/messages/:id/feedback

`:id` là `messageId` — lấy từ `done.messageId`, `feedbackPrompt.messageId`, hoặc `id` trong danh sách
tin nhắn.

```jsonc
// request
{ "rating": "USEFUL", "comment": "Đúng số nhưng thiếu ngày hết hạn phép" }   // comment không bắt buộc, ≤ 1000 ký tự

// response 201
{
  "success": true,
  "data": {
    "messageId": 89,
    "rating": "USEFUL",
    "ratingLabel": "Hữu dụng với tôi",
    "comment": "Đúng số nhưng thiếu ngày hết hạn phép",
    "createdAt": "2026-09-29T09:16:00.000Z",
    "updatedAt": "2026-09-29T09:16:00.000Z"
  }
}
```

| Tình huống | Kết quả |
|---|---|
| Gọi lại cho cùng `messageId` | **Sửa** điểm cũ (upsert theo `messageId` + người gọi) — không sinh bản ghi thứ hai, không cần DELETE trước |
| Gửi `rating` mới, **không** gửi `comment` | Góp ý cũ bị **xoá** (về `null`). Muốn giữ thì gửi lại `comment` cũ kèm theo |
| `comment` là chuỗi rỗng / chỉ có khoảng trắng | Lưu thành `null` — đây là cách xoá góp ý |
| `:id` là tin nhắn của người dùng, không phải câu trả lời | **404** |
| `:id` thuộc hội thoại của người khác | **404** (cố ý không phải 403 — 403 là hé ra id đó có thật) |
| `rating` không thuộc 4 mức | **400** |

### Hiện lại điểm đã chấm khi mở hội thoại cũ

`GET /v1/agent/conversations/:id/messages` gắn thêm `feedback` vào những câu trả lời mà **chính người
gọi** đã chấm (xem mục endpoint đó). Không nạp lại thì người dùng quay về tưởng mình chưa đánh giá,
hoặc tưởng góp ý đã bị bỏ đi.

Lưu ý: bản ghi cũ **không** kèm `feedbackPrompt` (server chỉ gửi prompt lúc mời). Khuyến nghị render:
đã chấm + không có prompt → hiện một chip tĩnh đúng mức đã chọn, không mời chấm lại.

### Ba việc KHÔNG nên làm

- **Hiện thanh đánh giá ở mọi câu trả lời** vì "cho chắc" — người dùng sẽ bỏ qua toàn bộ, và số liệu
  còn tệ hơn là không có.
- **Chặn luồng chat để chờ chấm điểm.** Đây là việc làm thêm cho hệ thống, không phải một bước của
  nghiệp vụ.
- **Toast "đã gửi đánh giá" sau mỗi cú bấm.** Đổi ngay chính thanh đó sang trạng thái đã chấm là đủ;
  toast làm to chuyện một cú bấm nhỏ.

---

## Analytics — dashboard token & chủ đề

| Endpoint | Quyền | Phạm vi dữ liệu |
|---|---|---|
| `GET /v1/agent/analytics/overview` | `ADMIN` `HR` `DIRECTOR` | Toàn hệ thống; `employeeId` trong query **có** tác dụng lọc |
| `GET /v1/agent/analytics/me` | Mọi role | Chỉ người gọi; `employeeId` trong query **bị bỏ qua hoàn toàn** |

Query params (dùng chung):

| Param | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| `from` | ISO 8601 (`2026-09-01`) | 30 ngày gần nhất | |
| `to` | ISO 8601 | hôm nay | Khoảng tối đa **366 ngày**/truy vấn |
| `employeeId` | `number ≥ 1` | — | Chỉ có tác dụng ở `/overview` |
| `topLimit` | `number` 1–50 | 10 | Số dòng của `topics` / `topUsers` |

Response (cùng shape cho cả hai endpoint):

```jsonc
{
  "success": true,
  "data": {
    "summary": {
      "from": "2026-08-25", "to": "2026-09-24",
      "conversations": 58, "messages": 214, "requests": 196, "activeUsers": 23,
      "promptTokens": 384210, "completionTokens": 41230, "totalTokens": 425440,
      "cachedPromptTokens": 0,
      "cacheHitRate": 0,              // % token nạp từ cache của provider
      "costUsd": 0.094,
      "costPerRequestUsd": 0.00048    // để ước tính ngân sách
    },
    "daily":     [ { "bucket": "2026-09-23", "promptTokens": 12430, "completionTokens": 2180, "cachedPromptTokens": 0, "costUsd": 0.0031, "requests": 42 } ],
    "byModel":   [ { "bucket": "deepseek/deepseek-v4-flash", "promptTokens": 380000, "completionTokens": 40000, "cachedPromptTokens": 0, "costUsd": 0.09, "requests": 190 } ],
    "byPurpose": [ { "bucket": "CHAT", "promptTokens": 380000, "completionTokens": 40000, "cachedPromptTokens": 0, "costUsd": 0.09, "requests": 190 } ],
    "topics": [
      { "playbookId": "leave-balance", "runs": 128, "share": 31.2, "successRate": 96.1,
        "fallback": 2, "toolError": 0, "modelError": 1,
        "byTier": { "RULE": 80, "EMBEDDING": 30, "LLM": 16, "FALLBACK": 2 } }
    ],
    "topUsers": [ { "employeeId": 14, "fullName": "Lê Thị Thùy Linh", "requests": 87, "totalTokens": 152400, "costUsd": 0.042 } ],
    "feedback": {
      "total": 42,                    // số lượt người dùng đã chấm điểm
      "byRating": { "BAD": 3, "AVERAGE": 9, "USEFUL": 21, "GREAT": 9 },
      "satisfactionRate": 71.4,       // % USEFUL + GREAT
      "negativeRate": 7.1,            // % BAD
      "score": 2.86,                  // trung bình thang 1–4; 0 = CHƯA AI CHẤM, không phải "toàn tệ"
      "withComment": 11,
      "responseRate": 19.5            // % câu trả lời được chấm — thấp là bình thường
    }
  }
}
```

`summary` có thêm `answers` (riêng số câu trả lời của trợ lý, `messages` vẫn là tổng mọi vai) —
đây là nền để tính `responseRate`.

`UsagePoint` dùng chung cho `daily` / `byModel` / `byPurpose` — chỉ khác nghĩa của `bucket` (ngày ·
tên model · mục đích). `share` và `successRate` là **phần trăm** đã làm tròn 1 chữ số thập phân,
**không** phải tỉ lệ 0–1.

`403` nếu role không đủ cho `/overview`. `400` nếu khoảng thời gian không hợp lệ.

### GET /v1/agent/analytics/feedback — bảng đánh giá chi tiết

Cùng query params như trên; `topLimit` ở đây là **số góp ý chữ** trả về.

```jsonc
{
  "success": true,
  "data": {
    "from": "2026-08-30", "to": "2026-09-29",
    "summary": { /* giống khối `feedback` của overview */ },
    "byPlaybook": [
      { "bucket": "leave-balance", "total": 18,
        "byRating": { "BAD": 1, "AVERAGE": 3, "USEFUL": 10, "GREAT": 4 },
        "satisfactionRate": 77.8, "score": 3.06 }
    ],
    "byTier": [ { "bucket": "RULE", "total": 25, "byRating": { }, "satisfactionRate": 80, "score": 3.1 } ],
    "comments": [
      { "id": 7, "rating": "BAD", "ratingLabel": "Tệ",
        "comment": "Số ngày phép không khớp bảng của kế toán",
        "playbookId": "leave-balance", "routerTier": "RULE",
        "employeeId": 14, "fullName": "Lê Thị Thùy Linh",
        "conversationId": 31, "messageId": 88,
        "createdAt": "2026-09-28T10:02:00.000Z" }
    ]
  }
}
```

`bucket` là `playbookId` (hoặc tier). Lượt không tra được playbook lúc chấm gom vào bucket
`KHÔNG_RÕ` — giữ lại để tổng các nhóm khớp tổng chung, đừng lọc bỏ.

> **Ranh giới quyền riêng tư — đọc kỹ trước khi dựng UI:** endpoint này **KHÔNG** trả nội dung câu
> hỏi / câu trả lời của lượt bị chấm, vì `HR` và `DIRECTOR` cũng gọi được nó. Với hai role đó, thứ
> duy nhất đọc được vẫn là `comment` do người dùng **tự gõ và tự gửi**. Nội dung chat chỉ `ADMIN`
> đọc được, qua hai endpoint ở mục ngay dưới, và mỗi lần mở đều có log. Chủ dự án chốt việc đổi
> ranh giới này ngày 09/11/2026 để tìm xem người dùng đang phàn nàn gì.

`conversationId` và `messageId` là `null` khi người dùng đã xoá hội thoại đó. Khi đó không hiện
nút mở hội thoại. Hai field này chỉ là mã số, `HR` và `DIRECTOR` có nhận được cũng không đọc thêm
được gì.

Nhóm có ít lượt chấm (dưới ~5) thì `satisfactionRate` gần như vô nghĩa — nên đánh dấu "ít mẫu"
trên UI thay vì tô đỏ một chủ đề chỉ vì đúng một người bấm "Tệ".

### Xem lại hội thoại của nhân viên — chỉ ADMIN

Dùng để biết người dùng đang hỏi gì và phàn nàn gì, từ đó cải thiện trợ lý. Hội thoại người dùng đã
xoá không hiện ở đây.

**`GET /v1/agent/analytics/conversations`**

| Query | Kiểu | Ghi chú |
|---|---|---|
| `from`, `to` | ISO 8601 | Mặc định 30 ngày gần nhất, tối đa 366 ngày. Hội thoại có **tin nhắn** trong khoảng thì hiện |
| `employeeId` | số | Bỏ trống là toàn bộ nhân viên |
| `onlyIssues` | `true`/`false` | Chỉ hội thoại có lượt bị chấm Tệ hoặc Trung bình, rơi về fallback, hoặc lỗi |
| `page`, `limit` | số | Mặc định 1 và 20, `limit` tối đa 50 |

```jsonc
{
  "success": true,
  "data": [
    {
      "id": 31,
      "title": "Hỏi số ngày phép còn lại",
      "employeeId": 14,
      "fullName": "Lê Thị Thùy Linh",
      "employeeCode": "EMP014",
      "department": "Phòng Nhân sự",
      "lastMessageAt": "2026-09-24T09:16:00.000Z",
      "createdAt": "2026-09-24T09:10:00.000Z",
      "messageCount": 6,
      "badRatings": 1,      // số câu trả lời bị chấm Tệ
      "averageRatings": 0,  // số câu trả lời bị chấm Trung bình
      "comments": 1,        // số lượt chấm có kèm góp ý chữ
      "fallbacks": 0,       // số lượt trợ lý không hiểu câu hỏi
      "errors": 0           // số lượt lỗi tool hoặc lỗi model
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 27, "totalPages": 2 }
}
```

**`GET /v1/agent/analytics/conversations/:id/messages`**

```jsonc
{
  "success": true,
  "data": {
    "conversation": { /* đúng hình dạng một dòng ở danh sách trên */ },
    "messages": [
      { "id": 87, "role": "user", "text": "Tôi còn mấy ngày phép?", "feedback": null,
        "createdAt": "2026-09-24T09:10:00.000Z" },
      { "id": 88, "role": "assistant", "text": "Bạn còn **5** ngày phép.",
        "charts": [ /* AgentChart, vắng mặt khi lượt đó không vẽ */ ],
        "tables": [ /* AgentTable, vắng mặt khi lượt đó không có bảng */ ],
        "feedback": {
          "messageId": 88, "rating": "BAD", "ratingLabel": "Tệ",
          "comment": "Số ngày phép không khớp bảng của kế toán",
          "playbookId": "leave-balance",
          "createdAt": "2026-09-24T09:12:00.000Z",
          "updatedAt": "2026-09-24T09:12:00.000Z"
        },
        "createdAt": "2026-09-24T09:10:04.000Z" }
    ]
  }
}
```

`role` là `user`, `assistant` hoặc `system`. `feedback` là điểm của **chủ hội thoại**, `null` khi
chưa chấm. Chủ đề (`playbookId`) chỉ có ở lượt đã được chấm.

| Lỗi | Khi nào |
|---|---|
| 400 | Khoảng ngày sai hoặc quá 366 ngày, `id` không phải số, `limit` quá 50, `onlyIssues` sai |
| 401 | Không có token hoặc phiên hết hạn |
| 403 | Không phải `ADMIN`, kể cả chính chủ hội thoại. Hoặc công ty đã tắt module (`MODULE_*`) |
| 404 | Hội thoại không tồn tại hoặc người dùng đã xoá |

**Ba điều client phải giữ:**

- Ẩn toàn bộ phần này khi `role !== 'ADMIN'`. `HR` và `DIRECTOR` vào được trang mức dùng nhưng gọi
  hai endpoint này sẽ nhận 403.
- Chỉ gọi `/messages` khi ADMIN **bấm mở** một hội thoại. Mỗi lần gọi là một dòng nhật ký
  `agent.conversation_view` ghi tên người xem, nên tải trước hay tự tải lại sẽ làm sai dấu vết.
- Đây là màn chỉ đọc: không có nút chấm điểm, không có form xác nhận, không gọi API ghi nào.

---

## Playbook & tool — để hiển thị cho đúng

`playbookId` (trong event `status`/`done`, và `topics` của analytics) là một trong:

| `playbookId` | Chủ đề | Quyền |
|---|---|---|
| `leave-balance` | Quỹ phép của tôi | mọi role |
| `leave-request` | Xin nghỉ phép (**có tool ghi**) | mọi role |
| `leave-team-overview` | Nghỉ phép của nhóm | `MANAGER` `HR` `ADMIN` |
| `attendance-my-summary` | Chấm công của tôi | mọi role |
| `attendance-explain` | Giải thích bản ghi chấm công | mọi role |
| `attendance-team-summary` | Chấm công của nhóm | `MANAGER` `HR` `ADMIN` |
| `overtime-request` | Xin tăng ca (**có tool ghi**) | mọi role |
| `makeup-request` | Xin bù công (**có tool ghi**) | mọi role |
| `violation-explain` | Phiếu giải trình chuyên cần (**có tool ghi**) | mọi role |
| `online-work-request` | Đăng ký làm việc online (**có tool ghi**) | mọi role |
| `business-trip-request` | Đăng ký đi công tác (**có tool ghi**) | mọi role |
| `business-trip-overview` | XEM đơn/chuyến công tác — chỉ đọc, thêm 12/10/2026 | mọi role (phần "ai đang đi công tác" chỉ `MANAGER` trở lên) |
| `approval-queue` | Hàng chờ duyệt đơn (**có tool ghi**, `L2_DECIDE`) | `MANAGER` `HR` `ADMIN` `DIRECTOR` `CHIEF` |
| `hr-directory` | Danh bạ, phòng ban; "liên hệ ai ở phòng X" (trưởng phòng), thêm 20/11/2026 | mọi role |
| `hr-org-overview` | Dashboard tổ chức | `MANAGER` `HR` `ADMIN` `DIRECTOR` |
| `company-info` | Nghỉ lễ, thông báo, hợp đồng, ca làm; giới thiệu chung về công ty (lĩnh vực, giờ làm việc, quy định chung) từ mô tả người vận hành viết, thêm 17/11/2026 | mọi role |
| `request-history` | Tra đơn từ đã tạo (của mình; ADMIN, HR xem được của người khác) — chỉ đọc | mọi role |
| `request-history-denied` | Hỏi đơn của người khác mà không có thẩm quyền — server trả câu từ chối cố định | mọi role trừ `ADMIN` `HR` |
| `request-pending` | Đơn chưa duyệt khi câu hỏi không nói rõ của ai: trả cả đơn mình gửi đang chờ lẫn đơn chờ mình duyệt — chỉ đọc, thêm 09/12/2026 | mọi role |
| `navigation` | Chỉ đường tới màn hình web làm được một việc | mọi role |
| `asset-my` | Tài sản tôi đang giữ, dịch vụ tôi phụ trách; chỉ nút Báo hỏng, Đã nhận trên web — chỉ đọc, thêm 16/11/2026 | mọi role |
| `asset-lookup` | Tra tài sản: ai giữ gì, chi tiết, lịch sử sửa, sắp hết hạn, số ghế — chỉ đọc | `ADMIN` `HR` `DIRECTOR` `MANAGER` `CHIEF` |
| `asset-value` | Giá trị còn lại, khấu hao, chi phí dịch vụ — chỉ đọc, cần quyền xem giá | `ADMIN` `HR` `DIRECTOR` `MANAGER` `CHIEF` |
| `recruit-my` | Lịch phỏng vấn, phiếu đánh giá của tôi — chỉ đọc, thêm 16/11/2026 | mọi role |
| `recruit-overview` | Tin đang tuyển, hồ sơ theo vòng, định biên, ứng viên, offer chờ duyệt, nguồn — chỉ đọc | `ADMIN` `HR` `DIRECTOR` `MANAGER` `CHIEF` |
| `office-room-booking` | Phòng họp: phòng trống, lịch họp của tôi, đặt (**có tool ghi** `L1_CREATE`), dời và huỷ (**có tool ghi** `L2_CHANGE`) — thêm 19/11/2026 | mọi role |
| `office-supply-my` | Văn phòng phẩm của phòng tôi: phiếu kỳ đang mở, hạn chót, định mức; ghi thêm, sửa số một mặt hàng (**có tool ghi** `L1_CREATE`) | mọi role |
| `office-overview` | Tiến độ kỳ văn phòng phẩm, chi phí văn phòng phẩm theo phòng — chỉ đọc | `ADMIN` `HR` `DIRECTOR` `MANAGER` `CHIEF` (cần `office:supply:report`) |
| `task-my` | Việc của tôi: lịch việc theo hạn, việc chờ tôi nghiệm thu, chi tiết một việc, tìm việc; chuyển trạng thái, đổi hạn (**có tool ghi** `L2_CHANGE`) — thêm 26/11/2026 | mọi role |
| `task-assign` | Giao việc mới (**có tool ghi** `L1_CREATE`) | mọi role |
| `task-team` | Việc của phòng, việc của một người, báo cáo tiến độ theo người — chỉ đọc, server quyết phạm vi (từ 23/12/2026 câu về dự án sang hai playbook dưới) | mọi role |
| `task-portfolio` | Danh mục dự án cho giám đốc: đang chạy, sắp chạy (30 ngày), tạm dừng, đã xong; tiến độ, rủi ro, dự án cần chú ý, bước tiếp đề xuất — chỉ đọc, thêm 23/12/2026 | mọi role (người không phải giám đốc, quản trị chỉ thấy dự án mình tham gia) |
| `task-project-manage` | Sức khoẻ một dự án cho quản lý dự án: mốc, tốc độ theo tuần, dự báo ngày xong, khâu đang dồn, ai quá tải, giải pháp — chỉ đọc, thêm 23/12/2026 | mọi role (server quyết ai xem được dự án) |
| `kpi-my` | KPI của tôi: phiếu, điểm, xếp loại; phản hồi phiếu (**có tool ghi** `L2_CHANGE`) | mọi role |
| `kpi-review` | Phiếu KPI chờ tôi chấm (chấm trên web), kết quả KPI theo kỳ, cả năm — chỉ đọc | mọi role (server quyết phạm vi) |
| `capabilities` | "Trợ lý làm được gì?" — trả lời về chính năng lực hệ thống, không gọi tool | mọi role |
| `unsupported` | Việc có trên web nhưng trợ lý không làm trong chat (lương, BHXH, đổi mật khẩu, CCCD, **báo cáo/chi phí công tác**; từ 26/11/2026 cả tạo dự án, việc định kỳ, bình luận, đổi người làm của phân hệ Công việc) | mọi role |
| `fallback` | Không khớp chủ đề nào | mọi role |

> Năm playbook `asset-*`, `recruit-*` thuộc hai module bán riêng (`ASSET`, `RECRUIT`), ba playbook `office-*`
> thuộc module `OFFICE`, năm playbook `task-*`, `kpi-*` thuộc module `TASKS`. Công ty chưa bật module thì router
> vẫn có thể vào playbook đó, nhưng không có tool `asset_*`/`recruit_*`/`office_*`/`task_*`/`kpi_*` nào, và trợ
> lý trả lời rằng công ty chưa dùng module. Module `OFFICE`, `TASKS` ở chế độ chỉ xem thì còn tool đọc, mất bốn
> tool ghi. Client không cần xử lý gì riêng; chỉ cần nhãn chủ đề cho các `playbookId` mới ở màn thống kê, đánh giá.

> ⚠️ `unsupported` **không còn** bao gồm việc ĐĂNG KÝ đi công tác — việc đó chuyển sang
> `business-trip-request` ngày 29/09/2026. Client nào đang hiện chữ "vào /business-trips/create"
> theo `playbookId=unsupported` thì bỏ đi, nếu không người dùng bị chỉ sai đường.
>
> ⚠️ Từ 12/10/2026, `unsupported` cũng **không còn** bao gồm việc XEM đơn công tác của
> mình — chuyển sang `business-trip-overview`. Vẫn thuộc `unsupported`: nộp báo cáo sau
> chuyến đi và kê chi phí công tác.

Tên tool trong `toolsCalled` và `status.tool` dùng **dấu gạch dưới**: `leave_getMyBalance`,
`attendance_getMyStats`, `report_getLeave`, `leave_createRequest`… ([`../ai-agent/tools.md`](../ai-agent/tools.md)
có bảng đầy đủ; lưu ý bảng đó viết tên theo dấu chấm ở một số dòng — **trên đường dây là gạch dưới**).
Muốn hiện "Đang tra quỹ phép…" thì map tên tool → nhãn tiếng Việt ở phía client, hoặc bỏ qua và chỉ
hiện "Đang tra dữ liệu…".

### Tool ghi — 16 cái, tất cả đều qua form xác nhận

| Tool | Mức | Việc |
|---|---|---|
| `task_create` | `L1_CREATE` | Giao một việc mới (người hỏi là người giao, người nghiệm thu). Ô người làm là `select` dựng từ tên người dùng nói: một người thì chọn sẵn, nhiều người trùng tên thì để trống cho người dùng chọn |
| `task_transition` | `L2_CHANGE` | Bắt đầu làm, báo xong, nghiệm thu (kèm sao 1–5), trả lại, đóng việc, mở lại, huỷ, về Chưa làm. Ô thao tác chỉ có thao tác người hỏi làm được. Panel `context` là việc hiện tại (có `Phiên bản`). Từ 23/12/2026 có thêm dạng **chuyển theo bước** của quy trình dự án ("chuyển CMS-71 sang Chờ test"): form có ô `select` tên `transitionId`, nhãn "Bước", giá trị là SỐ (id bước), thay cho ô `action`; ô Lý do, Chất lượng hiện theo `visibleWhen` trên `transitionId`. Render tổng quát như mọi form, gửi nguyên giá trị option |
| `task_changeDue` | `L2_CHANGE` | Đổi hạn có lý do (người giao, quản lý dự án, trưởng phòng của người giao). Panel: hạn hiện tại, hạn ban đầu, số lần đã đổi |
| `task_requestDue` | `L2_CHANGE` | Thêm 27/11/2026. Người làm xin dời hạn, người giao duyệt trên chuông hoặc trang việc. Panel: việc, hạn hiện tại, người duyệt |
| `kpi_giveFeedback` | `L2_CHANGE` | Đồng ý hay chưa đồng ý với phiếu KPI của chính mình, kèm phản hồi. Panel: kỳ, bước, điểm, xếp loại, người chấm, nhận xét |
| `office_bookRoom` | `L1_CREATE` | Đặt phòng họp, người hỏi là người đặt và chủ trì, không mời người dự (mời tiếp trên web) |
| `office_changeBooking` | `L2_CHANGE` | Dời lượt họp: đổi ngày, giờ, phòng. Panel `context` là lượt hiện tại |
| `office_cancelBooking` | `L2_CHANGE` | Huỷ lượt họp; lượt của người khác bắt lý do (`requiredWhen` theo ô chọn lượt) |
| `office_setSupplyLine` | `L1_CREATE` | Ghi thêm hoặc sửa số một mặt hàng trong phiếu văn phòng phẩm kỳ đang mở của phòng |
| `leave_createRequest` | `L1_CREATE` | Đơn nghỉ phép (gồm cả đi muộn / về sớm tính theo phút) |
| `overtime_createRequest` | `L1_CREATE` | Đơn tăng ca |
| `makeup_createRequest` | `L1_CREATE` | Đơn bù công |
| `violation_createExplanation` | `L1_CREATE` | Phiếu giải trình chuyên cần |
| `onlineWork_createRequest` | `L1_CREATE` | Đơn làm việc online |
| `businessTrip_createRequest` | `L1_CREATE` | Đơn đi công tác — form dài hơn các đơn khác: bắt buộc có ít nhất một chặng di chuyển và người duyệt |
| `approval_decide` | `L2_DECIDE` | Duyệt / từ chối một đơn đang chờ chính người hỏi — phủ **7 loại**: 6 loại đơn và phiếu đề xuất (`requestKind: GENERAL`, từ lô 4a, chỉ người đang giữ lượt ở bước hiện tại). `approval_listPending` cũng trả phiếu đề xuất, `afterApprove` nói phiếu sẽ sang bước nào |

Render form **tổng quát theo `AgentForm`**, đừng hardcode riêng cho từng loại đơn.

### Tool đọc thêm ngày 12/10/2026 — trả lời các câu trước đây bị từ chối

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `violation_getMyMonthlyStatus` | `makeup-request`, `violation-explain` | Số lượt giải trình đã dùng trong tháng, hạn nộp, quy định tính lượt | mọi role (chỉ của CHÍNH mình) |
| `businessTrip_listMine` | `business-trip-overview` | Đơn công tác của chính mình | mọi role |
| `businessTrip_listOnTrip` | `business-trip-overview` | Ai đang đi công tác vào một ngày | `MANAGER` `CHIEF` `HR` `ADMIN` `DIRECTOR` |
| `attendance_getTodayInfo` | thêm vào `attendance-my-summary` | Ca được phân + **vị trí chấm công hợp lệ** hôm nay | mọi role |
| `employee_searchDirectory` | thêm vào `leave-team-overview` | Tra tên → id để lọc đơn nghỉ theo một người | `MANAGER` trở lên |

Ngoài ra `leave_listTeam` có thêm tham số **`employeeId`** — xem
[`../ai-agent/tools.md`](../ai-agent/tools.md).

### Tool đọc thêm ngày 09/11/2026 — tra lịch sử đơn từ

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `request_listMine` | `request-history` | Đơn từ của chính mình, đủ 7 loại đơn | mọi role |
| `request_listByEmployee` | `request-history` | Đơn từ của một nhân viên khác | `ADMIN` `HR` |

Client **không phải sửa gì**: không có endpoint hay loại sự kiện SSE mới, bảng kết quả đi qua sự kiện
`table` như các tool khác. Từ ngày này `leave_listTeam` chỉ nhận `employeeId` của người khác từ `ADMIN`
và `HR`. Vai trò khác hỏi về đơn của một người cụ thể sẽ nhận câu trả lời từ chối dạng văn bản bình
thường, không phải mã lỗi HTTP.

### Tool đọc thêm ngày 09/12/2026 — đơn chưa duyệt, cả hai phía

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `request_listPending` | `request-pending` | Đơn mình gửi còn chờ duyệt và đơn người khác gửi đang chờ mình duyệt, trong một lần gọi | mọi role |

Câu như "tôi thấy còn 2 đơn chưa duyệt là đơn gì" trước đây chỉ tra đơn người hỏi gửi đi, nên người duyệt
nhận câu "không có đơn nào" trong khi số trên menu đang báo 2. Giờ trợ lý trả cả hai phía. Bảng đi qua sự
kiện `table` như cũ, có thêm cột "Nhóm" (`Chờ bạn duyệt` hoặc `Bạn gửi`) và "Số đơn". Client **không phải
sửa gì**: không có endpoint, loại sự kiện SSE hay field mới.

### Sửa ngày 09/12/2026 — hỏi những ngày cần giải trình

`violation_getMyMonthlyStatus` nay trả thêm những ngày bị ghi thiếu giờ vào, thiếu giờ ra, đi muộn, về
sớm mà chưa có phiếu giải trình. Trước đó câu "tháng 11 tôi có những ngày nào cần giải trình quên chấm
công" nhận được "0 phiếu đã nộp" và trợ lý trả lời "không có ngày nào", trong khi người hỏi có hai ngày
thiếu giờ vào chưa nộp phiếu. Câu "tôi quên chấm công những ngày nào" cũng không còn mở form tạo đơn bù
công. Bảng tiêu đề "Giải trình chuyên cần — tháng M/YYYY" có thêm cột "Ghi nhận" và gồm cả dòng "Chưa
nộp". Client **không phải sửa gì**.

### Sửa ngày 09/12/2026 — thống kê đơn của chính mình

Câu như "tháng 11 tôi xin đi muộn mấy lần", "tăng ca bao nhiêu giờ", "làm online mấy ngày", "nghỉ phép
những ngày nào", "đi công tác những ngày nào" trước đây vào luồng TẠO đơn và nhận câu "không liệt kê
được". Giờ chúng vào `request-history`. `request_listMine` trả thêm tổng do server tính (số đơn theo
trạng thái, tổng ngày, phút đi muộn, giờ tăng ca), chỉ đi vào model, không đổi bảng. Cột "Nội dung" của
bảng "Đơn từ của tôi" ghi số phút với đơn xin đi muộn, về sớm và số giờ với đơn tăng ca. Client **không
phải sửa gì**.

### Tool đọc thêm ngày 09/12/2026 — phép toàn công ty

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `leave_getCompanySummary` | `leave-team-overview` | Quỹ phép toàn công ty theo loại phép, phép năm theo phòng ban, số ngày đã nghỉ trong năm hoặc tháng, người còn nhiều phép nhất | `ADMIN` `HR` |

Câu "thống kê số ngày phép của công ty" trước đây nhận lời hỏi lại tên phòng ban. Giờ Quản trị hệ thống,
Nhân sự nhận số liệu cả công ty, kèm bảng mới "Phép năm theo phòng ban — YYYY" qua sự kiện `table` (cột Phòng
ban, Số người, Đã tích luỹ, Đã dùng, Còn lại, dòng cuối "Toàn công ty"). Vai trò khác hỏi số liệu toàn công ty
nhận câu từ chối cố định như khi hỏi đơn của người khác.

Cùng ngày, mọi số liệu tập thể trong chat (phép, đơn nghỉ cả phòng, báo cáo chấm công, tăng ca, báo cáo tháng của
một nhân viên) chỉ còn mở cho phòng người hỏi quản lý, trừ Quản trị hệ thống và Nhân sự. Chỉ số tổng hợp toàn
công ty chỉ hai vai trò này xem. Giám đốc cũng theo quy tắc này (user chốt). Trước đó Giám đốc và Quản lý chưa
được gán phòng nhận được số liệu toàn công ty. Bị chặn thì trợ lý trả lời bằng câu chữ thường, không phải mã lỗi
HTTP. API web không đổi quyền. Client **không phải sửa gì**.

### Tool đọc thêm ngày 20/11/2026 — gợi ý người liên hệ ở phòng ban khác

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `department_findHead` | `hr-directory`, `office-room-booking`, `office-supply-my` | Trưởng phòng của phòng ban người dùng nhắc tới ("tôi cần liên hệ ai ở bộ phận hành chính"): họ tên, mã nhân viên, chức vụ | mọi role |

Trợ lý trả lời kiểu "Bạn có thể liên hệ Nguyễn Mai B (mã NV-0012), Trưởng phòng Hành chính nhân sự, để được hướng
dẫn và giải quyết", không kèm email hay số điện thoại. Client **không phải sửa gì**: không có endpoint, sự kiện SSE
hay `playbookId` mới. Client nào có bảng nhãn tên tool thì thêm `department_findHead` → "Đang tìm người liên hệ…".

### Tool đọc thêm ngày 16/11/2026 — module Quản lý tài sản và Tuyển dụng

Mười bốn tool chỉ đọc, tên bắt đầu bằng `asset_` hoặc `recruit_`. Công ty chưa bật module thì tool đó không tồn
tại với trợ lý (không xuất hiện trong `toolsCalled`).

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `asset_listMine` | `asset-my` | Tài sản đang giữ, đã trả, dịch vụ mình phụ trách | mọi role |
| `asset_listServices` | `asset-my`, `asset-lookup` | Dịch vụ thuê bao: số ghế, ngày gia hạn, người phụ trách | mọi role (EMPLOYEE, hoặc thiếu `asset:read`, thì chỉ dịch vụ mình phụ trách) |
| `asset_listByEmployee` | `asset-lookup` | Tài sản một nhân viên đang giữ | vai trò quản lý + `asset:read`, theo phạm vi |
| `asset_getDetail` | `asset-lookup` | Chi tiết một tài sản: người giữ, người dùng trước, lịch sử sửa | như trên |
| `asset_listExpiring` | `asset-lookup` | Dịch vụ sắp gia hạn, thiết bị sắp hết bảo hành | như trên |
| `asset_getBookValue` | `asset-value` | Nguyên giá, khấu hao, giá trị còn lại tại một ngày | vai trò quản lý + `asset:value:read` |
| `asset_getServiceCosts` | `asset-value` | Chi phí dịch vụ theo tháng | như trên |
| `recruit_myInterviews` | `recruit-my` | Lịch phỏng vấn mình tham gia | mọi role |
| `recruit_myPendingScorecards` | `recruit-my` | Phiếu đánh giá mình chưa nộp | mọi role |
| `recruit_jobPipeline` | `recruit-my`, `recruit-overview` | Tin tuyển dụng và số hồ sơ đang xét theo vòng | mọi role (EMPLOYEE, hoặc thiếu `recruitment:read`, thì chỉ tin mình ngồi hội đồng) |
| `recruit_headcountAvailable` | `recruit-overview` | Định biên còn trống theo phòng ban, vị trí | vai trò quản lý + `recruitment:read` |
| `recruit_candidateHistory` | `recruit-overview` | Các lần ứng tuyển của một ứng viên (không có liên hệ, lương mong muốn) | như trên |
| `recruit_pendingApprovals` | `recruit-overview` | Yêu cầu tuyển, offer, định biên chờ chính mình duyệt (chỉ liệt kê) | như trên |
| `recruit_sourceReport` | `recruit-overview` | Hiệu quả nguồn ứng viên | vai trò quản lý + `recruitment:report:read` |

Client **không phải sửa gì** ngoài nhãn chủ đề cho năm `playbookId` mới: bảng kết quả đi qua sự kiện `table`
như các tool khác, không có endpoint hay sự kiện SSE mới.

### Tool đọc, ghi Hành chính văn phòng — thêm 19/11/2026

Chín tool tên bắt đầu bằng `office_` (module `OFFICE`): năm tool đọc, bốn tool ghi (bảng "Tool ghi" ở trên). Công
ty chưa dùng module thì không tool nào tồn tại với trợ lý; module chỉ xem thì chỉ còn năm tool đọc.

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `office_findFreeRooms` | `office-room-booking` | Phòng trống theo ngày, giờ, số người, thiết bị; lượt đã đặt (giờ, người đặt). Lượt riêng tư người hỏi không liên quan chỉ hiện "Cuộc họp riêng tư" | mọi role |
| `office_myBookings` | `office-room-booking` | Lịch họp của tôi (đặt, chủ trì, được mời), nhãn Đã đặt / Đang họp / Đã kết thúc / Đã huỷ, `bookingId` | mọi role |
| `office_mySupplyRequest` | `office-supply-my` | Phiếu văn phòng phẩm kỳ đang mở của phòng tôi: hạn chót, còn sửa được không, dòng, định mức, ai sửa cuối. Đơn giá chỉ khi được xem chi phí | mọi role |
| `office_periodProgress` | `office-overview` | Tiến độ kỳ: phòng chưa nhập, phiếu chờ chốt, chờ cấp, chờ nhận, nhận thiếu | vai trò quản lý + `office:supply:report`; trưởng phòng chỉ phòng mình |
| `office_supplyCosts` | `office-overview` | Chi phí văn phòng phẩm theo tháng, phòng (số thực nhận × đơn giá kỳ, chưa gồm dự trù) | như trên |

Phía client cần làm (bàn giao chi tiết: [`_fe-prompt-agent-office.md`](./_fe-prompt-agent-office.md)):

1. Nhãn cho ba `playbookId` mới và chín tên tool mới (`status.tool`, `toolsCalled`).
2. `confirmLevel` có thêm `L2_CHANGE`: render form như mọi mức, **hiện panel `context`** (lượt hiện tại).
3. Câu báo sau khi xác nhận (`message` của `POST /agent/actions/:id/confirm`) với ba tool phòng họp, tool văn
   phòng phẩm được dựng từ KẾT QUẢ thật (phòng, giờ người dùng đã chọn trong form), có thể khác `form.successMessage`.
   Client hiện `message` của response, đừng hiện lại `form.successMessage`.

### Tool đọc, ghi Công việc và KPI — thêm 26/11/2026

Mười bốn tool tên bắt đầu bằng `task_` hoặc `kpi_` (module `TASKS`): mười tool đọc, bốn tool ghi (bảng "Tool ghi" ở
trên). Công ty chưa dùng module thì không tool nào tồn tại với trợ lý; module chỉ xem thì chỉ còn mười tool đọc. Server
(service của module) quyết mọi phạm vi: người không có quyền nhận câu từ chối dạng văn bản bình thường, không phải mã lỗi
HTTP.

| Tool | Playbook | Việc | Quyền |
|---|---|---|---|
| `task_myAgenda` | `task-my` (lấy sẵn) | Việc tôi làm còn mở theo hạn (Quá hạn, Hôm nay, Tuần này, Sau đó), việc chờ tôi nghiệm thu, số việc tôi giao quá hạn | mọi role |
| `task_search` | `task-my`, `task-team` | Tìm việc theo thẻ (tôi làm, tôi giao, tôi theo dõi, chờ tôi nghiệm thu), trạng thái, hạn, chữ, dự án | mọi role, trong phạm vi xem việc |
| `task_getDetail` | `task-my`, `task-team` | Chi tiết một việc theo số hiệu; việc không xem được thì chỉ có câu từ chối kèm tên người giao | như trên |
| `task_departmentOverview` | `task-team` | Việc của phòng theo người, việc quá hạn | trưởng phòng (phòng mình), giám đốc, ADMIN |
| `task_projectOverview` | `task-assign`, `task-team` | Dự án của tôi; tiến độ một dự án | thành viên dự án, giám đốc, ADMIN |
| `task_progressReport` | `task-team` | Báo cáo tiến độ theo người trong khoảng ngày | trưởng phòng, quản lý dự án (dự án mình), `task:report`, ADMIN |
| `kpi_myReviews` | `kpi-my` (lấy sẵn) | Phiếu KPI của tôi: kỳ đang mở, các kỳ đã công bố | mọi role |
| `kpi_getReview` | `kpi-my`, `kpi-review` | Một phiếu: từng chỉ tiêu, tổng, xếp loại, nhận xét, phản hồi | chính nhân viên, người chấm, `kpi:manage`, giám đốc, ADMIN |
| `kpi_toReview` | `kpi-review` | Phiếu chờ tôi chấm kèm đường dẫn `/kpi/danh-gia?reviewId=` | mọi role (người chấm có thể là nhân viên) |
| `kpi_periodResults` | `kpi-review` | Kết quả kỳ, cả năm: phân bố xếp loại, từng người | `kpi:manage`, giám đốc, ADMIN (mọi phòng), trưởng phòng (phòng mình) |

Câu trả lời có thể kèm đường dẫn web dạng chữ trong dấu `…`: `/cong-viec?task=HQ-2` (khung chi tiết việc),
`/kpi?reviewId=12` (phiếu của tôi), `/kpi/danh-gia?reviewId=12` (phiếu tôi chấm). Bộ dựng markdown của web chưa biến
chúng thành link bấm được (tuỳ chọn, xem bàn giao web).

**Thay đổi 27/11/2026 (sửa sau thử nghiệm người dùng):**

- Thêm tool ghi `task_requestDue` (xin dời hạn) và tham số mới cho `task_create`, `task_search`, `kpi_getReview` (xem
  `docs/ai-agent/tools.md`). Mười lăm tool `task_`, `kpi_`: mười đọc, năm ghi.
- `message` của confirm và câu trả lời dùng link markdown có chữ, ví dụ `[Mở việc HQ-2](/cong-viec?task=HQ-2)`, không còn
  "Mở trên web: /cong-viec?task=HQ-2". Client dựng markdown cho cả `message` của confirm, link nội bộ mở bằng router.
- Câu trả lời không còn emoji. Panel `context` có thể ít dòng hơn: dòng `Phiên bản` vẫn vào `contextHash` nhưng không gửi
  xuống client (`hidden` ở server), client không phải làm gì.
- Lượt không có tool ghi: server giữ khoảng 240 ký tự đầu rồi mới phát `delta` (để bỏ câu dẫn trước khi tra), nên `delta`
  đầu tiên đến chậm hơn chưa tới một giây. Lượt có tool ghi vẫn phát một lần sau khi kiểm câu "đã làm" như trước.
- Nội dung trợ lý soạn trong việc, bình luận, lý do có đuôi `⟦Trợ lý AI⟧ …`: web hiện nhãn thay cho ký hiệu
  (`docs/bridges/tasks.md` mục 32).

Phía client cần làm (bàn giao chi tiết: [`_fe-prompt-agent-tasks.md`](./_fe-prompt-agent-tasks.md)):

1. Nhãn cho năm `playbookId` mới (và ba `playbookId` văn phòng còn thiếu ở web) cùng mười bốn tên tool mới.
2. `confirmLevel` có `L2_CHANGE` (đã có từ văn phòng): ba trong bốn tool ghi mới dùng mức này, panel `context` phải hiện.
3. `message` của `POST /agent/actions/:id/confirm` dựng từ kết quả thật (số hiệu việc mới, trạng thái sau khi chuyển,
   hạn mới): hiện `message`, đừng hiện lại `form.successMessage`.
4. Ô `select` có thể mang giá trị chuỗi dạng `"12:3"` (`taskRef`): gửi nguyên giá trị option, đừng ép sang số.

**Thay đổi 23/12/2026 — Công việc theo ba vai (giám đốc, quản lý dự án, người làm):**

| Tool (đọc) | Playbook | Việc | Quyền |
|---|---|---|---|
| `task_portfolioOverview` | `task-portfolio` | Danh mục dự án: tiến độ, hạn, rủi ro, ngày xong dự kiến, tín hiệu cần chú ý; bảng "Dự án đang chạy" (mỗi dự án một dòng) | ADMIN, DIRECTOR mọi dự án; người khác dự án mình xem được |
| `task_projectHealth` | `task-project-manage`, `task-portfolio` | Sức khoẻ một dự án; bảng "Việc theo trạng thái, dự án …" | thành viên dự án, trưởng phòng của thành viên, giám đốc, ADMIN |
| `task_myCollaboration` | `task-my` | Tôi đang chờ ai, ai đang chờ việc của tôi, ai giao, ai nghiệm thu, người cùng dự án; bảng "Việc chờ nhau" | mọi role |
| `task_workflowGuide` | `task-my` | Quy trình của dự án hoặc của một việc, bước người hỏi bấm được ngay; bảng "Bước bạn bấm được với …" hoặc "Quy trình …" | người xem được việc, dự án đó |

Client **không phải sửa gì** về giao thức: không endpoint, không sự kiện SSE mới, bảng đi qua sự kiện `table` như cũ. Cần:
(1) nhãn cho hai `playbookId` mới (`task-portfolio`: "Danh mục dự án", `task-project-manage`: "Sức khoẻ dự án") và bốn tên tool
mới; (2) form `task_transition` có thể mang ô `transitionId` (giá trị số) thay cho `action`, render tổng quát đã đủ.

⚠️ **Về số lượt giải trình — đừng hiển thị như hạn mức.** Ngưỡng 5 KHÔNG chặn nộp phiếu;
nó chỉ quyết phiếu tiếp theo cần 1 hay 2 cấp duyệt. Response có `hasHardLimit: false` và
`remainingBeforeMultiLevel` (cố ý KHÔNG tên là `remainingQuota`). Client đừng vẽ thanh
tiến trình kiểu "đã dùng 4/5, hết lượt" — nhân viên sẽ bỏ không nộp phiếu họ có quyền nộp.

### Tool có biểu đồ — 3 cái

| Tool | Loại biểu đồ | Nội dung |
|---|---|---|
| `attendance_getMyStats` | `donut` | Đúng giờ / đi muộn / chưa làm trong tháng |
| `report_getAttendance` | `bar` | Đi muộn và vắng theo từng nhân viên |
| `report_getOvertime` | `bar` | Giờ tăng ca đã duyệt theo từng nhân viên |

Danh sách này **không cố định** — tool mới có thể khai thêm `buildChart`. Client đừng hardcode
theo tên tool: cứ nhận event `chart` thì vẽ. Ngược lại, có tool trong bảng mà lượt đó **không**
ra biểu đồ cũng là bình thường (dữ liệu rỗng hoặc toàn số 0 thì server cố ý không vẽ).

Người dùng xin *"vẽ thành biểu đồ"* ở lượt sau → model **gọi lại đúng tool đó**, và biểu đồ ra
lần nữa. Client không cần làm gì thêm.

---

## TypeScript Types

```typescript
// types/ai-agent.types.ts

export type RouterTier = 'RULE' | 'EMBEDDING' | 'LLM' | 'FALLBACK';
export type ConfirmLevel = 'L1_CREATE' | 'L2_DECIDE' | 'L2_CHANGE';
export type AgentFieldType = 'text' | 'textarea' | 'number' | 'date' | 'select' | 'readonly';
/** NGUỒN của giá trị, KHÔNG phải quyền sửa. Xem mục "source và type là HAI chuyện khác nhau". */
export type AgentFieldSource = 'llm' | 'system';
export type AgentMessageRole = 'user' | 'assistant' | 'system';

// ─── Chat ───

export interface ChatDto {
  message: string;            // 1–2000 ký tự
  conversationId?: number;    // bỏ trống = mở hội thoại mới
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  costUsd: number | null;     // null nếu provider không báo giá
}

export interface ChatResponse {
  conversationId: number;
  messageId: number | null;   // null = server không lưu được tin nhắn → không chấm điểm được
  answer: string;             // toàn văn câu trả lời
  playbookId: string | null;  // null = router không khớp chủ đề nào
  routerTier: RouterTier;
  toolsCalled: string[];      // tên tool dùng dấu gạch dưới: leave_getMyBalance
  usage: ChatUsage;
  feedbackPrompt: FeedbackPrompt | null;   // thường null — server quyết định khi nào mời chấm
}

// ─── Đánh giá câu trả lời ───

export type FeedbackRating = 'BAD' | 'AVERAGE' | 'USEFUL' | 'GREAT';

export interface FeedbackOption {
  value: FeedbackRating;
  /** Nhãn tiếng Việt do SERVER gửi. Đừng hardcode ở client. */
  label: string;
}

export interface FeedbackPrompt {
  messageId: number;
  question: string;
  options: FeedbackOption[];  // thứ tự = thứ tự hiển thị, tệ → tốt
  commentPlaceholder: string;
}

export interface SubmitFeedbackDto {
  rating: FeedbackRating;
  comment?: string;           // ≤ 1000 ký tự; bỏ trống = XOÁ góp ý cũ
}

export interface Feedback {
  messageId: number;
  rating: FeedbackRating;
  ratingLabel: string;
  comment: string | null;
  createdAt: string;
  updatedAt: string;          // khác createdAt khi người dùng đổi điểm / thêm góp ý sau
}

// ─── SSE events ───
// Lưu ý: mọi event TRỪ `done` mang thêm `type` + `conversationId`.
// `done` mang đúng ChatResponse, KHÔNG có `type`.
// → switch theo TÊN EVENT ở dòng `event:`, không theo field `type`.

export type AgentStatusEvent =
  | { type: 'status'; stage: 'routing'; conversationId: number }
  | { type: 'status'; stage: 'playbook'; playbookId: string | null; tier: RouterTier; conversationId: number }
  | { type: 'status'; stage: 'tool'; tool: string; conversationId: number };

export interface AgentDeltaEvent { type: 'delta'; text: string; conversationId: number }
export interface AgentFormEvent { type: 'form'; pendingActionId: number; form: AgentForm; conversationId: number }
export interface AgentChartEvent { type: 'chart'; tool: string; chart: AgentChart; conversationId: number }
export interface AgentErrorEvent { message: string }   // KHÔNG có code, KHÔNG có type

export type AgentSseEvent =
  | { event: 'status'; data: AgentStatusEvent }
  | { event: 'delta';  data: AgentDeltaEvent }
  | { event: 'form';   data: AgentFormEvent }
  | { event: 'chart';  data: AgentChartEvent }
  | { event: 'done';   data: ChatResponse }
  | { event: 'error';  data: AgentErrorEvent };

// ─── Biểu đồ ───
// Số liệu do SERVER dựng từ dữ liệu thật, KHÔNG phải do LLM sinh. Client vẽ y nguyên:
// không cộng, không làm tròn, không suy thêm số nào.

export type AgentChartType = 'bar' | 'line' | 'donut';

export interface AgentChartSeries {
  name: string;
  data: number[];             // khớp 1-1 THEO CHỈ SỐ với AgentChart.labels
}

export interface AgentChart {
  type: AgentChartType;
  title: string;
  labels: string[];
  series: AgentChartSeries[];
  unit?: string;              // hiện sau con số trong tooltip: "ngày", "giờ", "%"
  source?: string;            // "12 người nhiều nhất trong 30 người có phát sinh"
}

// ─── Form xác nhận ───

export interface AgentFormOption {
  value: string | number;
  label: string;
}

export interface AgentFormField {
  name: string;
  label: string;
  /** Quyền sửa nằm ở ĐÂY: chỉ 'readonly' là khoá. */
  type: AgentFieldType;
  required: boolean;
  value: string | number | null;
  /** 'llm' = model đoán → PHẢI đánh dấu trực quan. Không liên quan tới quyền sửa. */
  source: AgentFieldSource;
  options?: AgentFormOption[];   // chỉ có khi type === 'select'
  helpText?: string;
  /** Bắt buộc khi ô `field` có giá trị trong `equals` (so chuỗi). Đi cùng `required: false`. */
  requiredWhen?: { field: string; equals: string[] };
  /** Chỉ hiện (và chỉ gửi) khi ô `field` có giá trị trong `equals`. */
  visibleWhen?: { field: string; equals: string[] };
  /** Độ dài tối thiểu sau trim. */
  minLength?: number;
}

export interface AgentFormPanel {
  label: string;
  value: string;
}

export interface AgentForm {
  title: string;
  confirmLevel: ConfirmLevel;
  fields: AgentFormField[];
  /** Dữ liệu gốc do SERVER đọc từ DB — không phải lời văn của model. */
  context: AgentFormPanel[];
  /** Hiện nổi bật nhưng KHÔNG chặn submit. */
  warnings: string[];
  submitLabel: string;
  /** Server tự lưu thành message SYSTEM — client không cần tự chèn. */
  successMessage?: string;
}

/** GET /agent/conversations/:id/pending-actions — `id` ở đây = `pendingActionId` của SSE event. */
export interface PendingAction {
  id: number;
  toolName: string;
  form: AgentForm;
  expiresAt: string;          // ISO 8601 — TTL 15 phút
}

export interface ConfirmActionDto {
  /** name → giá trị người dùng đã soát. Bỏ field readonly/trang trí (`_employee`). */
  payload: Record<string, unknown>;
}

export interface ConfirmActionResponse {
  pendingActionId: number;
  toolName: string;
  /** Kiểu mở — ĐỪNG bind chặt vào shape. */
  result: unknown;
  message: string;
}

/** Payload hợp lệ cho `leave_createRequest` — tool ghi duy nhất hiện có. */
export interface LeaveCreateRequestPayload {
  leaveTypeId: number;
  startDate: string;                                // "YYYY-MM-DD"
  endDate?: string;                                 // bỏ trống → server lấy = startDate
  reason: string;
  halfDayPeriod?: 'MORNING' | 'AFTERNOON';
}

// ─── Hội thoại ───

export interface ConversationSummary {
  id: number;
  title: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  messageCount: number;
}

export interface ConversationMessage {
  id: number;
  role: AgentMessageRole;     // đã hạ về chữ thường
  text: string;
  /** Chỉ có ở lượt trả lời hỏng giữa chừng: câu báo lỗi người dùng đã thấy qua `event: error`. */
  error?: string;
  /** Chỉ có khi lượt đó CÓ biểu đồ. Tin nhắn cũ không có trường này. */
  charts?: AgentChart[];
  /** Chỉ có khi CHÍNH NGƯỜI GỌI đã chấm câu trả lời này. Không bao giờ là điểm của người khác. */
  feedback?: Feedback | null;
  createdAt: string;
}

// ─── Analytics ───

export interface AnalyticsQueryParams {
  from?: string;              // ISO 8601
  to?: string;                // ISO 8601 — khoảng tối đa 366 ngày
  employeeId?: number;        // chỉ có tác dụng ở /overview
  topLimit?: number;          // 1–50, default 10
}

export interface UsagePoint {
  bucket: string;             // ngày | tên model | mục đích
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  costUsd: number;
  requests: number;
}

export interface AnalyticsTopic {
  playbookId: string;
  runs: number;
  share: number;              // % đã làm tròn 1 số thập phân
  successRate: number;        // %
  fallback: number;
  toolError: number;
  modelError: number;
  byTier: Record<RouterTier, number>;
}

export interface AnalyticsTopUser {
  employeeId: number;
  fullName: string;
  requests: number;
  totalTokens: number;
  costUsd: number;
}

export interface AnalyticsSummary {
  from: string;
  to: string;
  conversations: number;
  messages: number;
  requests: number;
  activeUsers: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedPromptTokens: number;
  cacheHitRate: number;       // %
  costUsd: number;
  costPerRequestUsd: number;
}

export interface FeedbackSummary {
  total: number;
  byRating: Record<FeedbackRating, number>;
  satisfactionRate: number;   // % USEFUL + GREAT
  negativeRate: number;       // % BAD
  score: number;              // trung bình 1–4; 0 = CHƯA AI CHẤM
  withComment: number;
  responseRate: number;       // % câu trả lời được chấm
}

export interface FeedbackGroup {
  bucket: string;             // playbookId | tier router | 'KHÔNG_RÕ'
  total: number;
  byRating: Record<FeedbackRating, number>;
  satisfactionRate: number;
  score: number;
}

/** KHÔNG có nội dung câu hỏi/câu trả lời — chỉ góp ý người dùng tự gõ. */
export interface FeedbackComment {
  id: number;
  rating: FeedbackRating;
  ratingLabel: string;
  comment: string;
  playbookId: string | null;
  routerTier: RouterTier | null;
  employeeId: number;
  fullName: string;
  createdAt: string;
}

export interface FeedbackAnalytics {
  from: string;
  to: string;
  summary: FeedbackSummary;
  byPlaybook: FeedbackGroup[];
  byTier: FeedbackGroup[];
  comments: FeedbackComment[];
}

export interface AnalyticsOverview {
  summary: AnalyticsSummary;   // có thêm `answers`: riêng số câu trả lời của trợ lý
  daily: UsagePoint[];
  byModel: UsagePoint[];
  byPurpose: UsagePoint[];
  topics: AnalyticsTopic[];
  topUsers: AnalyticsTopUser[];
  feedback: FeedbackSummary;
}
```

---

## Composable — useAiAgent

Các endpoint JSON dùng `useFetch()` như mọi module khác. **SSE thì không** — nó phải dùng `fetch`
thẳng vì `useFetch()` unwrap envelope, còn luồng event-stream không có envelope.

```typescript
// composables/useAiAgent.ts
import type {
  ChatDto, ChatResponse, ConversationSummary, ConversationMessage,
  PendingAction, ConfirmActionResponse, AnalyticsOverview, AnalyticsQueryParams,
  AgentSseEvent, Feedback, SubmitFeedbackDto,
} from '~/types/ai-agent.types';

export function useAiAgent() {
  const { get, list, post, patch, del } = useFetch();
  const config = useRuntimeConfig();

  // ─── JSON endpoints ───

  /** Hội thoại của tôi (ARCHIVED bị ẩn). limit tối đa 50. */
  const fetchConversations = (params?: { page?: number; limit?: number }) =>
    list<ConversationSummary>('/v1/agent/conversations', { params });

  /** Toàn bộ message — KHÔNG phân trang. */
  const fetchMessages = (id: number) =>
    get<ConversationMessage[]>(`/v1/agent/conversations/${id}/messages`);

  /**
   * Form còn hiệu lực. GỌI MỖI KHI MỞ LẠI HỘI THOẠI — form đẩy qua SSE nên reload là mất,
   * nhưng bản ghi phía server vẫn PENDING tới 15 phút.
   */
  const fetchPendingActions = (id: number) =>
    get<PendingAction[]>(`/v1/agent/conversations/${id}/pending-actions`);

  const renameConversation = (id: number, title: string) =>
    patch<{ renamed: boolean }>(`/v1/agent/conversations/${id}`, { title });

  /** Soft delete → ARCHIVED. 404 nghĩa là vốn đã archived. */
  const archiveConversation = (id: number) =>
    del(`/v1/agent/conversations/${id}`);

  /**
   * Chấm điểm một câu trả lời. Gọi lại cho cùng messageId = SỬA điểm cũ.
   * Bỏ `comment` thì góp ý cũ bị xoá — muốn giữ thì gửi lại.
   */
  const submitFeedback = (messageId: number, body: SubmitFeedbackDto) =>
    post<Feedback>(`/v1/agent/messages/${messageId}/feedback`, body);

  /**
   * Xác nhận & thực thi. `payload` = name → giá trị người dùng đã soát.
   * 409 = form hết hạn / đã chạy / dữ liệu đã đổi → ẩn form, mời hỏi lại.
   * 400 = Service từ chối → hiện nguyên văn message, GIỮ form để sửa, nhưng
   *       KHÔNG cho bấm lại cùng pendingActionId (server đã chốt CONFIRMED).
   */
  const confirmAction = (id: number, payload: Record<string, unknown>) =>
    post<ConfirmActionResponse>(`/v1/agent/actions/${id}/confirm`, { payload });

  const cancelAction = (id: number) =>
    post<{ cancelled: boolean }>(`/v1/agent/actions/${id}/cancel`);

  /** ADMIN/HR/DIRECTOR — toàn hệ thống. */
  const fetchAnalyticsOverview = (params?: AnalyticsQueryParams) =>
    get<AnalyticsOverview>('/v1/agent/analytics/overview', { params });

  /** Mọi role — chỉ dữ liệu của chính mình; employeeId bị bỏ qua. */
  const fetchMyAnalytics = (params?: AnalyticsQueryParams) =>
    get<AnalyticsOverview>('/v1/agent/analytics/me', { params });

  /** Bản không stream — KHÔNG trả form. Chỉ dùng cho read-only / health check. */
  const chatOnce = (dto: ChatDto) => post<ChatResponse>('/v1/agent/chat', dto);

  // ─── SSE ───

  /**
   * Luồng SSE. Dùng fetch thẳng: event-stream không có envelope `{ success, data }`.
   * Lỗi guard/validation về dưới dạng JSON thật → phải check `res.ok` TRƯỚC khi đọc stream.
   * Lỗi nghiệp vụ (quota, hội thoại không tồn tại) về dưới dạng `event: error` với HTTP 200.
   */
  async function* streamChat(
    dto: ChatDto,
    signal?: AbortSignal,
  ): AsyncGenerator<AgentSseEvent> {
    const res = await fetch(`${config.public.apiBase}/v1/agent/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${useAuthStore().accessToken}`,
        ...NGROK_HEADERS,
      },
      body: JSON.stringify(dto),
      signal,
    });

    if (!res.ok) {
      // 404 = module bị tắt (AGENT_ENABLED=false) → ẩn UI, đừng báo lỗi đỏ
      const err = await res.json().catch(() => null);
      throw new Error(err?.error?.message ?? `HTTP ${res.status}`);
    }

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });

      let sep: number;
      while ((sep = buf.indexOf('\n\n')) !== -1) {   // mỗi event kết thúc bằng một dòng trống
        const raw = buf.slice(0, sep);
        buf = buf.slice(sep + 2);

        let name = 'message';
        const dataLines: string[] = [];
        for (const line of raw.split('\n')) {
          if (line.startsWith('event: ')) name = line.slice(7).trim();
          else if (line.startsWith('data: ')) dataLines.push(line.slice(6));
        }
        if (!dataLines.length) continue;             // bỏ qua comment giữ nhịp nếu sau này có

        yield { event: name, data: JSON.parse(dataLines.join('\n')) } as AgentSseEvent;
      }
    }
  }

  return {
    streamChat, chatOnce,
    fetchConversations, fetchMessages, fetchPendingActions,
    renameConversation, archiveConversation,
    confirmAction, cancelAction, submitFeedback,
    fetchAnalyticsOverview, fetchMyAnalytics,
  };
}
```

Vòng tiêu thụ:

```typescript
const ac = new AbortController();
let answer = '';
let conversationId: number | undefined = currentId.value;

for await (const ev of streamChat({ message, conversationId }, ac.signal)) {
  switch (ev.event) {
    case 'status':
      conversationId ??= ev.data.conversationId;   // hội thoại mới: lấy id từ event đầu tiên
      stage.value = ev.data;                        // "Đang tra quỹ phép…"
      break;
    case 'delta':
      answer += ev.data.text;                       // KHÔNG tự thêm space/newline
      break;
    case 'form':
      pendingForm.value = { id: ev.data.pendingActionId, form: ev.data.form };
      break;                                        // vẫn còn `done` phía sau — đừng break vòng
    case 'chart':
      charts.value.push(ev.data.chart);             // gom lại, render DƯỚI phần chữ
      break;                                        // một lượt có thể có nhiều biểu đồ
    case 'done':
      conversationId = ev.data.conversationId;
      usage.value = ev.data.usage;
      break;
    case 'error':
      toast.error(ev.data.message);                 // KHÔNG auto-retry: mỗi lần hỏi là tốn token
      break;
  }
}
```

---

## Flutter — SSE client

```dart
Stream<({String event, Map<String, dynamic> data})> streamChat({
  required String message,
  int? conversationId,
  required String token,
}) async* {
  final client = http.Client();
  final req = http.Request('POST', Uri.parse('$api/v1/agent/chat/stream'))
    ..headers.addAll({
      'Content-Type': 'application/json',
      'Authorization': 'Bearer $token',
      'Accept': 'text/event-stream',
    })
    ..body = jsonEncode({
      'message': message,
      if (conversationId != null) 'conversationId': conversationId,
    });

  final res = await client.send(req);

  // Lỗi guard/validation về dưới dạng JSON thật — xử lý TRƯỚC khi đọc stream
  if (res.statusCode >= 400) {
    final body = await res.stream.bytesToString();
    client.close();
    throw Exception(jsonDecode(body)['error']?['message'] ?? 'HTTP ${res.statusCode}');
  }

  var buf = '';
  try {
    await for (final chunk in res.stream.transform(utf8.decoder)) {
      buf += chunk;
      var sep = buf.indexOf('\n\n');
      while (sep != -1) {
        final raw = buf.substring(0, sep);
        buf = buf.substring(sep + 2);

        var name = 'message';
        final dataLines = <String>[];
        for (final line in raw.split('\n')) {
          if (line.startsWith('event: ')) name = line.substring(7).trim();
          else if (line.startsWith('data: ')) dataLines.add(line.substring(6));
        }
        if (dataLines.isNotEmpty) {
          yield (
            event: name,
            data: jsonDecode(dataLines.join('\n')) as Map<String, dynamic>,
          );
        }
        sep = buf.indexOf('\n\n');
      }
    }
  } finally {
    client.close();   // huỷ giữa luồng: server vẫn lưu phần đã sinh
  }
}
```

---

## Error codes — một hạn chế phải biết

`HttpExceptionFilter` map **HTTP status → code chung**. Module AI Agent **chưa** khai error code
riêng theo nghiệp vụ, nên client nhận được: `BAD_REQUEST` (400) · `UNAUTHORIZED` (401) ·
`FORBIDDEN` (403) · `NOT_FOUND` (404) · `CONFLICT` (409) · `INTERNAL_SERVER_ERROR` (500).

> ⚠️ **Hệ quả:** sáu tình huống 409 khác nhau của confirm đều mang `code: "CONFLICT"`.
> **Không switch logic theo `code`** cho module này. Hai cách đúng hôm nay:
>
> 1. **Ưu tiên:** hiện `error.message` nguyên văn — các message đều đã viết bằng tiếng Việt hướng
>    người dùng cuối, dùng trực tiếp được.
> 2. Cần rẽ nhánh logic (ẩn form vs. giữ form) → so khớp message theo bảng ở mục confirm, và **bọc
>    trong một hàm duy nhất** để sau này BE thêm code thì chỉ sửa một chỗ.
>
> Nếu client cần rẽ nhánh chắc chắn, yêu cầu BE bổ sung code (`AGENT_FORM_EXPIRED`,
> `AGENT_FORM_SUPERSEDED`, `AGENT_ACTION_ALREADY_DONE`, `AGENT_QUOTA_EXCEEDED`, `AGENT_DISABLED`) —
> đây là thay đổi **thêm field**, không phá hợp đồng hiện tại.

---

## Edge cases

| Tình huống | Kết quả |
|---|---|
| `AGENT_ENABLED=false` | **404** trên mọi route `/v1/agent/*` → ẩn UI trợ lý, **không** báo lỗi |
| Hết hạn mức token/chi phí, gọi `/chat/stream` | **HTTP 200** + `event: error`, không phải 403 |
| Hết hạn mức token/chi phí, gọi `/chat` | **403** JSON thật |
| `message` rỗng hoặc > 2000 ký tự | **400** JSON thật (ValidationPipe chạy trước handler, cả trên endpoint stream) |
| `conversationId` của người khác | **404** — mọi truy vấn bị giới hạn bởi actor từ JWT |
| Router không khớp chủ đề | `playbookId: null`, `routerTier: "FALLBACK"`, trả câu mời diễn đạt lại — **không** phải lỗi |
| Model gọi tool ghi qua `/chat` (không stream) | Bản ghi PENDING được tạo nhưng response **không** có form → phải gọi `pending-actions` |
| Người dùng ngắt luồng giữa chừng | Server vẫn lưu phần đã sinh (`stopReason: ABANDONED`) → mở lại hội thoại thấy câu trả lời dở, hiển thị bình thường |
| Nhận `form` rồi break vòng lặp luôn | **Sai** — mất event `done` (và `usage`). `form` luôn đi trước `delta` + `done` |
| Parser switch theo field `type` | **Sai** — `done` không có `type`. Switch theo tên event ở dòng `event:` |
| Disable field vì `source: "system"` | **Sai** — quyền sửa nằm ở `type`, chỉ `readonly` là khoá |
| Chặn submit vì `warnings` không rỗng | **Sai** — server cố tình cho phép gửi kèm cảnh báo, quyết định là của người dùng |
| Reload trang khi đang có form | Form mất khỏi UI, bản ghi vẫn PENDING 15 phút → gọi `pending-actions` để dựng lại |
| Confirm sau 15 phút | **409** `Form đã hết hạn...` → ẩn form, mời hỏi lại |
| Dữ liệu gốc đổi giữa lúc dựng form và lúc bấm | **409** `Dữ liệu đã thay đổi...` (contextHash mismatch) → ẩn form, mời hỏi lại |
| Bấm confirm hai lần | Chỉ chạy một lần (server chốt CONFIRMED trước khi commit); lần hai nhận **409** |
| Commit fail rồi bấm lại cùng `pendingActionId` | **409** — bản ghi giữ CONFIRMED. Phải hỏi lại để dựng form mới |
| Gửi `_employee` trong `payload` confirm | Bị bỏ qua — không lỗi, nhưng không cần gửi |
| `EMPLOYEE` gọi `/agent/analytics/overview` | **403** → dùng `/agent/analytics/me` |
| Truyền `employeeId` vào `/agent/analytics/me` | Bị **bỏ qua hoàn toàn** — luôn trả dữ liệu của chính người gọi |
| Khoảng `from`–`to` > 366 ngày | **400** |
| Im lặng > 60s giữa hai event | Không có heartbeat → client tự abort |

---

## Việc BE còn nợ (đừng chờ, nhưng biết để khỏi tự dựng sai)

| Hạng mục | Trạng thái | Ảnh hưởng client |
|---|---|---|
| Error code riêng cho agent | **Chưa có** | Phải so khớp message — xem mục Error codes |
| `POST /chat` không trả form | **Theo thiết kế hiện tại** | UI chat buộc dùng `/chat/stream` |
| Heartbeat/keep-alive trên SSE | **Chưa có** | Client tự đặt timeout theo khoảng lặng |
| Resume stream (`Last-Event-ID`) | **Chưa có** | Mất kết nối = hỏi lại từ đầu |
| Endpoint gợi ý câu hỏi (suggested prompts) | **Chưa có** | Client tự hardcode danh sách gợi ý theo role |
| Endpoint đọc quota còn lại | **Chưa có** | Chỉ biết đã hết khi bị từ chối. Cần hiện trước thì phải yêu cầu BE thêm |
| Xem lại đoạn chat của lượt bị chấm tệ | **Đã có từ 09/11/2026, chỉ `ADMIN`** | Xem mục "Xem lại hội thoại của nhân viên". `HR` và `DIRECTOR` vẫn chỉ có `comment` người dùng tự gõ |
| Báo nhân viên rằng ADMIN có thể xem lại hội thoại | **Chưa làm, chủ dự án quyết sau khi test local** | Khung chat chưa có dòng thông báo nào. Phải chốt trước khi đưa lên production |
| Xoá / rút lại đánh giá đã gửi | **Chưa có** | Đổi sang mức khác thì được (gọi lại endpoint); không có đường về trạng thái "chưa chấm" |
| Câu trả lời rỗng ở lượt không gọi tool | **Đã vá 30/09/2026** | Model thỉnh thoảng trả về text rỗng. Server nay **tự gọi lại một lần** (client không thấy gì khác ngoài việc `done` tới chậm hơn ~1 lượt model). Vẫn rỗng sau lần hai thì trả câu *"Mình chưa trả lời được câu này…"* và ghi `MODEL_ERROR`. Client **đừng** coi câu đó là lỗi mạng và **đừng tự retry** — server đã thử rồi |
| Tag `AI Agent` chưa `addTag` trong `main.ts` | Nhỏ | Nhóm endpoint trong Swagger UI thiếu mô tả; shape không ảnh hưởng |
| Biểu đồ cho các tool đọc còn lại | **Mới có 3/24 tool** | Đừng hardcode theo tên tool; cứ nhận event `chart` thì vẽ |
| Xuất biểu đồ ra ảnh / CSV | **Chưa có** | Muốn cho người dùng tải về thì client tự render từ `AgentChart` |

---

## Sinh type từ OpenAPI

```bash
curl {API_HOST}/api/docs-json -o openapi.json     # hoặc dùng docs/openapi.json đã commit
npx openapi-typescript openapi.json -o types/api.d.ts
```

**Hai thứ OpenAPI KHÔNG mô tả được — phải viết tay theo doc này:**

1. **Luồng SSE** của `POST /agent/chat/stream`. Swagger chỉ khai `200 text/event-stream`; tên event
   và shape từng event nằm ở mục "Sáu loại event".
2. **`ConfirmActionDto.payload`** là `Record<string, unknown>` (`type: Object`) — không có schema.
   Key hợp lệ suy ra từ `form.fields[].name` tại runtime; danh sách cho `leave_createRequest` ở mục confirm.
