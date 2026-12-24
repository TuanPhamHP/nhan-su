# Bridge: Nhắn tin nội bộ (module `CHAT`), lô 1A

Cho web `nhan-su` (và mobile ở C-15, sau khi web test đủ đợt 1). Thiết kế: `docs/modules/20-chat.md`. Phiếu:
`docs/templates/chat/nhan-tin-noi-bo.md`. Cập nhật 24/12/2026.

Lô 1A có: trò chuyện riêng, tạo nhóm, gửi tin chữ, danh sách cuộc, đã đọc, số chưa đọc, kênh `/chat`, push web. Ảnh,
file, trả lời, nhắc tên, cảm xúc, sửa, thu hồi, quản lý nhóm, ghim, tắt thông báo là lô 1B; giao việc trong chat là lô 1C.

---

## 1. Module và quyền

- `CHAT` là **lõi luôn bật**: không bao giờ khoá, không có trạng thái chỉ xem. `GET /v1/me/entitlements` trả ô `msg` ("Nhắn
  tin", nhóm `OPERATIONS`, `module: null`). Web cần thêm `msg` vào `APP_MODULES` trỏ `/nhan-tin` (thiếu thì ô bị bỏ qua không
  báo lỗi), thêm `CHAT` vào `ModuleCode`.
- Không cần permission để nhắn. Ai cũng nhắn riêng được cho đồng nghiệp đang làm và tạo được nhóm.
- **Không ai đọc được cuộc mình không tham gia, kể cả ADMIN.** Người ngoài cuộc gọi bất kỳ API nào của cuộc đó nhận **404
  `CHAT_NOT_FOUND`** (không phải 403).
- **Tin nhắn không vào chuông thông báo.** Nhân viên biết có tin qua màn Nhắn tin và số chưa đọc trên biểu tượng Nhắn tin.

## 2. REST (`/v1/chat`, mọi route cần đăng nhập)

Response bọc như mọi API: `{ success, data }`, danh sách thêm `meta`.

### 2.1 Danh sách cuộc

`GET /v1/chat/conversations?limit=30&cursor=&search=&unread=true&updatedSince=&ids=`

| Query | Ý nghĩa |
|---|---|
| `limit` | 1–50, mặc định 30 |
| `cursor` | Lấy `meta.nextCursor` của trang trước; `null` là hết |
| `search` | Tên người (trò chuyện riêng) hoặc tên nhóm, không phân biệt dấu |
| `unread=true` | Bộ lọc **Chưa đọc** |
| `updatedSince` | ISO; chỉ cuộc có thay đổi sau lúc đó (dùng khi nối lại socket) |
| `ids` | `41,42`; chỉ các cuộc này (dùng sau sự kiện `conversation.updated`) |

Sắp xếp: tin mới nhất lên đầu. Trò chuyện riêng chưa có tin nào **không hiện** ở danh sách của ai.

```json
{
  "success": true,
  "data": [
    {
      "id": 41, "type": "GROUP", "title": "Dự án CMS", "avatarUrl": null, "other": null,
      "lastMessage": { "id": 9102, "seq": 532, "kind": "TEXT", "preview": "mai họp 9 giờ", "senderId": 12, "senderName": "Trần Thị Lan", "createdAt": "2026-12-24T08:00:00.000Z" },
      "unreadCount": 3, "mentionedMe": false, "mutedUntil": null, "pinnedAt": null,
      "myRole": "MEMBER", "memberCount": 8, "readOnly": false, "readOnlyReason": null,
      "lastSeq": 532, "lastReadSeq": 529
    },
    {
      "id": 7, "type": "DIRECT", "title": null, "avatarUrl": "<link đã ký hoặc null>",
      "other": { "id": 57, "fullName": "Nguyễn Hữu Bình", "avatarUrl": "<link đã ký hoặc null>", "status": "ACTIVE" },
      "lastMessage": { "...": "..." }, "unreadCount": 0, "readOnly": false, "readOnlyReason": null, "...": "..."
    }
  ],
  "meta": { "nextCursor": "1766563200000_41" }
}
```

- `title` null ở trò chuyện riêng: hiện `other.fullName`; `avatarUrl` ở trò chuyện riêng là ảnh của người kia.
- `lastMessage.preview` không kèm tên người gửi. Nhóm thì web tự ghép `{senderName}: {preview}`.
- `unreadCount` tối đa 100, hiện "99+". Tin hệ thống và tin của chính mình không tính.
- `readOnly` true thì khoá ô soạn tin: `DISSOLVED` (nhóm giải tán, lô 1B) hoặc `OTHER_INACTIVE` (người kia đã nghỉ việc,
  hiện "Bình đã nghỉ việc").
- Ảnh đại diện là link đã ký, sống 1 giờ.

### 2.2 Mở trò chuyện riêng

`POST /v1/chat/conversations/direct` `{ "employeeId": 57 }` → `{ "id": 7, "created": true }`

- **201** tạo mới, **200** đã có từ trước (`created: false`). Hai người mở cùng lúc vẫn ra một cuộc.
- Dùng cho nút "Nhắn tin" (hồ sơ, danh bạ, chọn người): gọi xong mở `/nhan-tin/{id}`. Cuộc mới chưa có tin nên chưa có ở
  danh sách; web tự thêm dòng tạm cho tới khi gửi tin đầu.
- Lỗi: 400 `CHAT_SELF_DIRECT`; 404 `EMPLOYEE_NOT_FOUND`; 409 `CHAT_RECIPIENT_INACTIVE` (người đó đã nghỉ và **chưa** có cuộc
  nào; đã có cuộc thì vẫn mở lại được để đọc).

### 2.3 Tạo nhóm

`POST /v1/chat/conversations/group` `{ "title": "Dự án CMS", "memberIds": [57, 63] }` → **201** `{ "id": 42 }`

- `memberIds` là người ngoài chính mình, 2 tới 499 người (nhóm 3–500 người). Người tạo là trưởng nhóm.
- Nhóm có sẵn tin hệ thống số 1 "Trần Thị Lan đã tạo nhóm Dự án CMS". Mọi thành viên nhận socket `conversation.updated`,
  người được thêm nhận push N-03.
- Lỗi: 400 `CHAT_GROUP_SIZE_INVALID` hoặc 400 dữ liệu; 404 `EMPLOYEE_NOT_FOUND`; 409 `CHAT_RECIPIENT_INACTIVE` (câu lỗi nêu tên
  người đã nghỉ).

### 2.4 Chi tiết cuộc

`GET /v1/chat/conversations/:id` → `{ id, type, title, avatarUrl, lastSeq, dissolvedAt, myRole, historyFromSeq, members[] }`

`members[]`: `{ employee: { id, fullName, avatarUrl, status }, role, lastReadSeq, joinedAt }`. `lastReadSeq` của người khác
dùng để hiện **Đã xem** (lô 1B làm giao diện, dữ liệu đã có): trò chuyện riêng hiện "Đã xem" dưới tin cuối khi
`other.lastReadSeq >= seq`; nhóm tới 20 người hiện ảnh nhỏ người đã xem, nhóm lớn hơn chỉ hiện số.

`role`: `OWNER` Trưởng nhóm, `DEPUTY` Phó nhóm, `MEMBER` Thành viên.

### 2.5 Tin nhắn

`GET /v1/chat/conversations/:id/messages` trả mảng **theo `seq` tăng dần**:

| Query | Ý nghĩa |
|---|---|
| (không có) | `limit` tin mới nhất |
| `beforeSeq=530` | Tin cũ hơn (cuộn lên) |
| `afterSeq=500` | Tin mới hơn (đồng bộ khi nối lại) |
| `aroundSeq=520` | Quanh một tin (mở tới tin được trích, lô 1B) |
| `limit` | 1–100, mặc định 50 |

Một tin:

```json
{
  "id": 9102, "conversationId": 41, "seq": 532, "kind": "TEXT",
  "sender": { "id": 12, "fullName": "Trần Thị Lan" },
  "body": "Chào @[Nguyễn Hữu Bình](57) nhé", "mentionIds": [],
  "preview": "Chào @Nguyễn Hữu Bình nhé", "system": null,
  "sentVia": "APP", "editedAt": null, "recalled": false, "erased": false, "pinnedAt": null,
  "createdAt": "2026-12-24T08:00:00.000Z"
}
```

- `kind`: `TEXT`; `SYSTEM` (`sender` null, `body` null, hiện `preview` ở giữa khung, `system` có `event`, `actorName`,
  `title`); `TASK`, `ASSISTANT` ở lô 1C, đợt 3.
- `body` là chữ thuần, giữ xuống dòng. Link `http(s)://…` web tự biến thành link bấm được, mở tab mới. Token
  `@[Tên](id)` hiện thành `@Tên` (lô 1B mới có ô nhắc tên).
- Ảnh đại diện người gửi lấy từ `stores/directory.ts` theo `sender.id` (đã ký qua `GET /employees`).
- `recalled`, `erased`: hiện "Tin nhắn đã được thu hồi" / "Tin nhắn đã bị xoá" (lô 1B, 1C).

`POST /v1/chat/conversations/:id/messages` `{ "clientMessageId": "<uuid>", "body": "…" }`

- `clientMessageId`: web sinh uuid (8–64 ký tự `A-Za-z0-9_-`) **trước khi gửi**, hiện tin ngay (đang gửi), gửi lại cùng mã
  khi lỗi mạng. Server trả **201** tin mới hoặc **200** tin đã có: không bao giờ ra hai tin.
- `body` 1–4000 ký tự sau khi cắt khoảng trắng hai đầu.
- Lỗi: 400 dữ liệu; 404 `CHAT_NOT_FOUND`; 409 `CHAT_READ_ONLY` (nhóm giải tán, hoặc người kia đã nghỉ).

### 2.6 Đã đọc, số chưa đọc

`POST /v1/chat/conversations/:id/read` `{ "seq": 532 }` → `{ "lastReadSeq": 532 }`

- Gọi khi cuộc đang mở và người dùng thấy tin cuối: gửi `seq` lớn nhất đang hiện, **tối đa một lần mỗi 2 giây**. Chỉ tăng,
  gửi số nhỏ hơn không làm giảm.
- Server phát `read.updated` cho người kia (trò chuyện riêng, nhóm tới 20 người) và `unread.changed` cho mọi máy của chính
  mình.

`GET /v1/chat/unread-count` → `{ "total": 7, "conversations": 2 }`: số trên biểu tượng Nhắn tin ở thanh trên cùng. Cuộc đang
tắt thông báo chỉ tính tin nhắc tên mình (tắt thông báo có ở lô 1B).

## 3. Kênh thời gian thực `/chat`

```ts
const socket = useSocket('/chat'); // shared Manager, auth { token } như /tasks
socket.on('ready', ({ userId }) => { /* đã vào phòng riêng */ });
socket.on('error', (e) => { /* UNAUTHENTICATED | RATE_LIMITED */ });
```

Client **không** `join` phòng nào. Server đẩy tới phòng riêng của từng thành viên.

| Sự kiện | Payload | Web làm gì |
|---|---|---|
| `message.created` | `{ conversationId, message }` (dạng 2.5) | Cuộc đang mở: thêm tin (bỏ trùng theo `id`, thay tin tạm theo `clientMessageId` nếu đã có), gọi `read`. Danh sách: đưa cuộc lên đầu, cập nhật `lastMessage` từ `message.preview`; tin của người khác ở cuộc không mở thì `unreadCount + 1` và tổng + 1. Cuộc chưa có trong danh sách: gọi `GET ?ids=` |
| `conversation.updated` | `{ conversationId }` | Gọi `GET /v1/chat/conversations?ids={id}` rồi thay dòng đó (nhóm mới, lô 1B: đổi tên, thành viên, giải tán) |
| `read.updated` | `{ conversationId, employeeId, lastReadSeq }` | Cập nhật "Đã xem" |
| `unread.changed` | `{ total }` | Đặt lại số trên biểu tượng (mình vừa đọc ở máy này hay máy khác) |
| `typing` | `{ conversationId, employeeId }` | Hiện "Bình đang soạn tin…" 5 giây |

Gửi lên: `socket.emit('typing', { conversationId })` khi đang gõ, server tự giới hạn 1 lần mỗi 2 giây mỗi cuộc.

**Nối lại** (`connect` sau khi đã từng `ready`): gọi `GET /v1/chat/conversations?updatedSince={lúc mất kết nối}` để cập nhật
danh sách, và `GET …/messages?afterSeq={seq lớn nhất đang có}` cho cuộc đang mở. Server không giữ tin hộ trong lúc mất kết
nối. Lô 1A web thêm bắt `connect_error` trong `useSocket` và hiện "Đang kết nối lại…".

## 4. Push

- Chỉ push, **không** có dòng trong `GET /v1/notifications`. Đợt 1 **chỉ gửi tới thiết bị web**; app mobile chưa nhận (C-15
  mới thêm mục `CHAT_*` vào `fcm-notification-routing.json`).
- `data`: `{ category: 'CHAT', type: 'CHAT_MESSAGE' | 'CHAT_ADDED_TO_GROUP', refType: 'chat-conversation', refId: '<id cuộc>',
  notificationId: '0', title, body, tid }`. Push gộp có `tag` `chat-<mã công ty>-<id>`: push sau thay push trước.
- Nội dung: trò chuyện riêng tiêu đề là tên người gửi, nội dung là tin; nhóm tiêu đề là tên nhóm, nội dung `Lan: …`; gửi
  nhiều tin liền trong 10 giây thì push cuối là `Lan: (5 tin mới)`.
- Web (`plugins/fcm.client.ts`): `category === 'CHAT'` và đang mở đúng cuộc `refId` thì **không** hiện toast; đang mở trang
  Nhắn tin cuộc khác thì cập nhật danh sách là đủ. Service worker bấm push `CHAT` mở `/nhan-tin/{refId}` thay vì
  `/notifications`. Không gọi `PATCH /notifications/:id/read` (`notificationId` là `'0'`).

## 5. Mã lỗi

| Mã | HTTP | Khi nào |
|---|---|---|
| `CHAT_NOT_FOUND` | 404 | Cuộc không có, hoặc bạn không phải thành viên |
| `CHAT_SELF_DIRECT` | 400 | Nhắn riêng cho chính mình |
| `EMPLOYEE_NOT_FOUND` | 404 | Nhân viên không có |
| `CHAT_RECIPIENT_INACTIVE` | 409 | Mở cuộc mới, thêm vào nhóm người đã nghỉ |
| `CHAT_READ_ONLY` | 409 | Gửi vào nhóm đã giải tán, hoặc cho người đã nghỉ |
| `CHAT_GROUP_SIZE_INVALID` | 400 | Nhóm dưới 3 hoặc trên 500 người |

Lỗi kiểm dữ liệu (rỗng, quá dài, `clientMessageId` sai dạng) là 400 như mọi API.
