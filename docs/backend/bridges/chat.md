# Bridge: Nhắn tin nội bộ (module `CHAT`), lô 1A, 1B, 1C

Cho web `nhan-su` (và mobile ở C-15, sau khi web test đủ đợt 1). Thiết kế: `docs/modules/20-chat.md`. Phiếu:
`docs/templates/chat/nhan-tin-noi-bo.md`. Cập nhật 25/12/2026.

- **Lô 1A:** trò chuyện riêng, tạo nhóm, gửi tin chữ, danh sách cuộc, đã đọc, số chưa đọc, kênh `/chat`, push web.
- **Lô 1B (mục đánh dấu "lô 1B"):** ảnh, file, trả lời, nhắc tên, cảm xúc, sửa, thu hồi, tắt thông báo, ghim cuộc, ghim tin,
  tìm trong cuộc, quản lý nhóm, nhân viên nghỉ việc tự rời nhóm.
- **Lô 1C (mục 2.11, 2.12):** giao việc trong chat, thẻ việc tự cập nhật, nút Nhắn tin ở hồ sơ, xoá tin của người đã nghỉ.
- **Lối vào nhanh (25/12/2026, mục 1 và 2.2):** Nhắn tin thôi là một ô trên lưới phân hệ; web mở nó từ biểu tượng cạnh chuông,
  mục ghim đầu thanh bên và cửa sổ chat nổi. Màn Nhắn tin hiện cả danh bạ công ty, bấm một người là nhắn riêng. Không thêm API.
- **Ghim có dòng hệ thống (25/12/2026, mục 2.5 và 2.7):** ghim, bỏ ghim ghi tin hệ thống `MESSAGE_PINNED`, `MESSAGE_UNPINNED`
  kèm `messageSeq`. Không thêm route.
- **Xem trước link (25/12/2026, mục 2.13):** route mới `GET /link-preview`, tin có thêm `linkPreview`, gửi tin nhận thêm
  `linkPreview: false`.
- **Sticker (25/12/2026, mục 2.14):** route mới `GET /stickers`, gửi tin nhận thêm `stickerId`, loại tin mới `STICKER` có
  trường `sticker`. Ảnh công khai ở `GET /v1/public/stickers/:id`.

**Đổi so với bản lô 1A** (web lô 1A vẫn chạy, chỉ thêm trường):
- Tin có thêm `clientMessageId`, `replyTo`, `attachments`, `reactions`.
- `body` khi gửi không còn bắt buộc nếu có file.
- `cursor` của danh sách có thêm phần ghim (vẫn là chuỗi kín, client chỉ cần gửi lại).
- Tạo nhóm thiếu người trả đúng `CHAT_GROUP_SIZE_INVALID`.

---

## 1. Module và quyền

- `CHAT` là **lõi luôn bật**: không bao giờ khoá, không có trạng thái chỉ xem. Web thêm `CHAT` vào `ModuleCode`,
  `MODULE_ROUTES.CHAT = ['/nhan-tin']`.
- **Nhắn tin không phải phân hệ** (từ 25/12/2026, thiết kế mục 22). `GET /v1/me/entitlements` không trả ô nào cho Nhắn tin;
  bản trước có ô `msg`, client cũ còn khai `msg` thì ô tự biến mất vì máy chủ không trả nữa. Nhắn tin luôn có ở mọi phân hệ:
  - biểu tượng Nhắn tin cạnh chuông, kèm số chưa đọc (`GET /unread-count`); bấm vào mở khung nhắn nhanh gồm cuộc gần đây và
    đồng nghiệp;
  - mục ghim "Nhắn tin" ngay dưới "Tổng quan" ở đầu thanh bên, mở màn `/nhan-tin`;
  - cửa sổ chat nổi ở góc dưới màn hình, nhắn được mà không rời trang đang làm.
- Không cần permission để nhắn. Ai cũng nhắn riêng được cho đồng nghiệp đang làm và tạo được nhóm.
- **Không ai đọc được cuộc mình không tham gia, kể cả ADMIN.** Người ngoài cuộc gọi bất kỳ API nào của cuộc đó (cả tin, file
  của cuộc đó) nhận **404 `CHAT_NOT_FOUND`** (không phải 403).
- **Tin nhắn không vào chuông thông báo.** Nhân viên biết có tin qua màn Nhắn tin và số chưa đọc trên biểu tượng Nhắn tin.
- Vai trong nhóm (lô 1B):

| Việc | Trưởng nhóm `OWNER` | Phó nhóm `DEPUTY` | Thành viên `MEMBER` |
|---|---|---|---|
| Gửi tin, trả lời, thả cảm xúc, thêm người | ✓ | ✓ | ✓ |
| Cho người mới xem tin cũ khi thêm | ✓ | ✓ | – (người mới chỉ thấy từ lúc vào) |
| Đổi tên, ảnh nhóm, ghim tin, mời ra | ✓ | ✓ (không mời ra phó nhóm khác) | – |
| Cho làm phó nhóm, chuyển trưởng nhóm, giải tán | ✓ | – | – |

  Trò chuyện riêng: cả hai người ghim được tin; không có đổi tên, thành viên, rời.

## 2. REST (`/v1/chat`, mọi route cần đăng nhập)

Response bọc như mọi API: `{ success, data }`, danh sách thêm `meta`.

### 2.1 Danh sách cuộc

`GET /v1/chat/conversations?limit=30&cursor=&search=&unread=true&updatedSince=&ids=`

| Query | Ý nghĩa |
|---|---|
| `limit` | 1–50, mặc định 30 |
| `cursor` | Lấy `meta.nextCursor` của trang trước; `null` là hết. Chuỗi kín, chỉ gửi lại |
| `search` | Tên người (trò chuyện riêng) hoặc tên nhóm, không phân biệt dấu |
| `unread=true` | Bộ lọc **Chưa đọc** |
| `updatedSince` | ISO; chỉ cuộc có thay đổi sau lúc đó (dùng khi nối lại socket) |
| `ids` | `41,42`; chỉ các cuộc này (dùng sau sự kiện `conversation.updated`) |

Sắp xếp: **cuộc đã ghim lên đầu** (lô 1B), còn lại tin mới nhất trước. Trò chuyện riêng chưa có tin nào **không hiện** ở
danh sách của ai. Web tự sắp lại khi nhận socket theo cùng thứ tự: `pinnedAt` khác null trước, rồi `lastMessage.createdAt`.

```json
{
  "success": true,
  "data": [
    {
      "id": 41, "type": "GROUP", "title": "Dự án CMS", "avatarUrl": "<link đã ký hoặc null>", "other": null,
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
  "meta": { "nextCursor": "1_1766563200000_41" }
}
```

- `title` null ở trò chuyện riêng: hiện `other.fullName`; `avatarUrl` ở trò chuyện riêng là ảnh của người kia, ở nhóm là ảnh
  nhóm (lô 1B; null thì web hiện biểu tượng nhóm).
- `lastMessage.preview` không kèm tên người gửi. Nhóm thì web tự ghép `{senderName}: {preview}`. Tin chỉ có file thì preview
  là `[Hình ảnh]`, `[3 hình ảnh]`, `[Tệp] bao-gia.pdf`.
- `unreadCount` tối đa 100, hiện "99+". Tin hệ thống và tin của chính mình không tính. `mentionedMe` true thì hiện dấu `@`.
- `mutedUntil` khác null: hiện biểu tượng chuông gạch; `pinnedAt` khác null: hiện ghim (lô 1B).
- `readOnly` true thì khoá ô soạn tin: `DISSOLVED` (nhóm giải tán, hiện "Nhóm đã giải tán") hoặc `OTHER_INACTIVE` (người kia đã
  nghỉ việc, hiện "Bình đã nghỉ việc").
- Ảnh là link đã ký, sống 1 giờ.

### 2.2 Mở trò chuyện riêng

`POST /v1/chat/conversations/direct` `{ "employeeId": 57 }` → `{ "id": 7, "created": true }`

- **201** tạo mới, **200** đã có từ trước (`created: false`). Hai người mở cùng lúc vẫn ra một cuộc.
- Dùng cho nút "Nhắn tin" (hồ sơ, danh bạ, chọn người): gọi xong mở `/nhan-tin/{id}`. Cuộc mới chưa có tin nên chưa có ở
  danh sách, và từ 25/12/2026 web cũng không thêm dòng tạm: danh sách chỉ hiện cuộc đã có tin. Khung cuộc vẫn có tên, ảnh và
  ô soạn; gửi tin đầu xong thì cuộc lên đầu danh sách.
- Danh bạ trong màn Nhắn tin và khung nhắn nhanh (25/12/2026): lấy từ `GET /v1/employees?status=ACTIVE&pagination=false`, mở
  cho mọi người đã đăng nhập, ảnh đã ký, có `department`, `position`. Bỏ chính mình. Bấm một người là gọi route này rồi mở cuộc.
  Gọi khi chưa định nhắn cũng không sao: **người kia không thấy gì** cho tới khi có tin đầu, vì cuộc riêng chưa có tin không
  nằm trong danh sách của cả hai bên.
- Lỗi: 400 `CHAT_SELF_DIRECT`; 404 `EMPLOYEE_NOT_FOUND`; 409 `CHAT_RECIPIENT_INACTIVE` (người đó đã nghỉ và **chưa** có cuộc
  nào; đã có cuộc thì vẫn mở lại được để đọc).

### 2.3 Tạo nhóm

`POST /v1/chat/conversations/group` `{ "title": "Dự án CMS", "memberIds": [57, 63] }` → **201** `{ "id": 42 }`

- `memberIds` là người ngoài chính mình, 2 tới 499 người (nhóm 3–500 người). Người tạo là trưởng nhóm. Thiếu hoặc thừa người
  (sau khi bỏ trùng, bỏ chính mình) trả 400 `CHAT_GROUP_SIZE_INVALID` với câu "Nhóm cần từ 3 tới 500 người, tính cả bạn".
- Nhóm có sẵn tin hệ thống số 1 "Trần Thị Lan đã tạo nhóm Dự án CMS". Mọi thành viên nhận socket `conversation.updated`,
  người được thêm nhận push N-03.
- Lỗi khác: 404 `EMPLOYEE_NOT_FOUND`; 409 `CHAT_RECIPIENT_INACTIVE` (câu lỗi nêu tên người đã nghỉ).

### 2.4 Chi tiết cuộc

`GET /v1/chat/conversations/:id` → `{ id, type, title, avatarUrl, lastSeq, dissolvedAt, myRole, historyFromSeq, members[] }`

`members[]`: `{ employee: { id, fullName, avatarUrl, status }, role, lastReadSeq, joinedAt }`, người vào trước đứng trước.

- **Đã xem** (F-13): trò chuyện riêng hiện "Đã xem" dưới tin cuối của mình khi `other.lastReadSeq >= seq`; nhóm tới 20 người hiện
  ảnh nhỏ người đã xem dưới tin, nhóm lớn hơn chỉ hiện "Đã xem: 12". Cập nhật bằng socket `read.updated`.
- `historyFromSeq`: mình chỉ thấy tin có `seq` lớn hơn số này (người được thêm vào sau mà không được xem tin cũ). Cuộn lên tới
  đó thì dừng, không gọi thêm.
- `role`: `OWNER` Trưởng nhóm, `DEPUTY` Phó nhóm, `MEMBER` Thành viên.

### 2.5 Tin nhắn

`GET /v1/chat/conversations/:id/messages` trả mảng **theo `seq` tăng dần**:

| Query | Ý nghĩa |
|---|---|
| (không có) | `limit` tin mới nhất |
| `beforeSeq=530` | Tin cũ hơn (cuộn lên) |
| `afterSeq=500` | Tin mới hơn (đồng bộ khi nối lại) |
| `aroundSeq=520` | Quanh một tin (bấm vào trích dẫn, tin ghim, kết quả tìm) |
| `limit` | 1–100, mặc định 50 |

Một tin:

```json
{
  "id": 9102, "conversationId": 41, "seq": 532, "kind": "TEXT",
  "sender": { "id": 12, "fullName": "Trần Thị Lan" },
  "body": "@[Nguyễn Hữu Bình](57) xem giúp", "mentionIds": [57],
  "preview": "@Nguyễn Hữu Bình xem giúp", "system": null,
  "replyTo": { "id": 9100, "seq": 530, "senderName": "Nguyễn Hữu Bình", "preview": "Lỗi đăng nhập…", "unavailable": false },
  "attachments": [
    { "id": 77, "kind": "IMAGE", "fileName": "loi.png", "mimeType": "image/png", "size": 81234, "width": 1280, "height": 720, "thumbnailUrl": "<link đã ký>" },
    { "id": 78, "kind": "FILE", "fileName": "bao-gia.pdf", "mimeType": "application/pdf", "size": 20480, "width": null, "height": null, "thumbnailUrl": null }
  ],
  "reactions": [{ "key": "thumbsup", "count": 2, "employeeIds": [57, 63] }],
  "clientMessageId": "7f1c2a9e-3b4d-4c5e-8f60-1a2b3c4d5e6f",
  "sentVia": "APP", "editedAt": null, "recalled": false, "erased": false, "pinnedAt": null,
  "createdAt": "2026-12-24T08:00:00.000Z"
}
```

- `kind`: `TEXT`; `SYSTEM` (`sender` null, `body` null, hiện `preview` ở giữa khung, `system` có `event`, `actorName`,
  `targetNames`, `title`, `messageSeq`); `TASK` (thẻ việc, `body` null, có `task`, mục 2.11); `STICKER` (từ 25/12/2026,
  `body` null, có `sticker`, mục 2.14); `ASSISTANT` ở đợt 3. Client gặp loại lạ thì hiện `preview`, không ẩn tin.
- `system.event` (chữ hiện lấy từ `preview`, client không tự ghép): `GROUP_CREATED`, `MEMBERS_ADDED`, `MEMBER_REMOVED`,
  `MEMBER_LEFT`, `GROUP_RENAMED`, `AVATAR_CHANGED`, `DEPUTY_ADDED`, `DEPUTY_REMOVED`, `OWNER_TRANSFERRED`, `GROUP_DISSOLVED`;
  từ 25/12/2026 thêm `MESSAGE_PINNED` ("Lan đã ghim một tin nhắn"), `MESSAGE_UNPINNED` ("Lan đã bỏ ghim một tin nhắn"), có ở
  cả trò chuyện riêng. Hai loại này có `messageSeq` là `seq` của tin được ghim để hiện link "Xem" nhảy tới tin; người không
  thấy được tin đó (vào sau, không được xem tin cũ) nhận `system` không có `messageSeq`, nên không hiện "Xem".
- `body` là chữ thuần, giữ xuống dòng. Link `http(s)://…` web tự biến thành link bấm được, mở tab mới. Token
  `@[Tên](id)` hiện thành `@Tên` tô màu; `id` có trong `mentionIds` (lô 1B).
- Ảnh đại diện người gửi lấy từ `stores/directory.ts` theo `sender.id` (đã ký qua `GET /employees`).
- `clientMessageId`: mã máy gửi sinh khi gửi (null với tin hệ thống). Máy người gửi dùng để thay tin tạm bằng tin thật, kể cả
  khi socket `message.created` tới trước response của `POST`.
- `recalled`: hiện "Tin nhắn đã được thu hồi"; `erased`: "Tin nhắn đã bị xoá" (lô 1C). Hai trường hợp này `body` null,
  `attachments`, `reactions` rỗng, `replyTo` null.
- `editedAt` khác null: hiện "(đã sửa)" cạnh giờ (lô 1B).
- `replyTo` (lô 1B): khung trích phía trên bong bóng, bấm thì mở tới tin gốc bằng `aroundSeq`. `unavailable` true (tin gốc đã
  thu hồi, đã xoá, hoặc nằm trước phần mình được xem) thì `senderName`, `preview` null: hiện "Tin nhắn không còn".
- `attachments` (lô 1B): ảnh hiện `thumbnailUrl` theo tỉ lệ `width`×`height` (giữ chỗ trước khi ảnh tải xong), bấm mở ảnh gốc
  qua `GET /attachments/:id/url`; file hiện tên, dung lượng, bấm thì tải qua cùng route. **Không** gọi ảnh gốc để hiện trong khung
  chat: khi file lưu trên máy chủ, route `/v1/files` chỉ xử lý 4 lượt tải cùng lúc và 32 lượt chờ cho mỗi tiến trình API, dùng
  chung cho mọi người; quá hàng chờ thì trả 503 `FILE_BUSY` (`docs/backend/private-file-storage.md` mục 9).
- `reactions` (lô 1B): `employeeIds` theo thứ tự thả; "của mình" là khi có id của mình trong đó.

`POST /v1/chat/conversations/:id/messages`
`{ "clientMessageId": "<uuid>", "body": "…", "attachmentIds": [77, 78], "replyToId": 9100 }`

- `clientMessageId`: web sinh uuid (8–64 ký tự `A-Za-z0-9_-`) **trước khi gửi**, hiện tin ngay (đang gửi), gửi lại cùng mã
  khi lỗi mạng. Server trả **201** tin mới hoặc **200** tin đã có: không bao giờ ra hai tin.
- Cần `body` (tối đa 4000 ký tự sau khi cắt khoảng trắng) **hoặc** `attachmentIds` (tối đa 15, trong đó tối đa 10 file không
  phải ảnh, xem 2.8). Không có cả hai: 400 `CHAT_MESSAGE_EMPTY`.
- Nhắc tên (lô 1B): chèn token `@[Tên](id)` vào `body` từ ô gợi ý (2.7). Tối đa 20 người, phải đang ở cuộc.
- `replyToId` (lô 1B): tin cùng cuộc, mình thấy được, chưa thu hồi.
- `linkPreview` (25/12/2026, mặc định `true`): kèm xem trước link đầu tiên của tin. Người gửi bấm x ở khung xem trước của ô
  soạn thì gửi `false`. Xem mục 2.13.
- Lỗi: 400 dữ liệu, `CHAT_MESSAGE_EMPTY`, `CHAT_TOO_MANY_MENTIONS`, `CHAT_MENTION_NOT_MEMBER`, `CHAT_ATTACHMENT_INVALID`; 404
  `CHAT_NOT_FOUND` (cả khi tin được trả lời không thấy được); 409 `CHAT_READ_ONLY`, `CHAT_MESSAGE_UNAVAILABLE` (tin được trả lời đã
  thu hồi).

### 2.6 Đã đọc, số chưa đọc

`POST /v1/chat/conversations/:id/read` `{ "seq": 532 }` → `{ "lastReadSeq": 532 }`

- Gọi khi cuộc đang mở và người dùng thấy tin cuối: gửi `seq` lớn nhất đang hiện, **tối đa một lần mỗi 2 giây**. Chỉ tăng,
  gửi số nhỏ hơn không làm giảm.
- Server phát `read.updated` cho người kia (trò chuyện riêng, nhóm tới 20 người) và `unread.changed` cho mọi máy của chính
  mình.

`GET /v1/chat/unread-count` → `{ "total": 7, "conversations": 2 }`: số trên biểu tượng Nhắn tin ở thanh trên cùng. Cuộc đang
tắt thông báo chỉ tính tin nhắc tên mình.

### 2.7 Thao tác trên một tin (lô 1B)

| Method | Path | Ai | Body | Trả |
|---|---|---|---|---|
| PATCH | `/messages/:id` | Người gửi, trong 24 giờ, chỉ tin chữ | `{ body }` | Tin sau khi sửa |
| POST | `/messages/:id/recall` | Người gửi, trong 24 giờ | – | Tin đã thu hồi |
| PUT | `/messages/:id/reaction` | Thành viên | `{ key }`: `heart`, `thumbsup`, `haha`, `sad`, `wow` | Tin |
| DELETE | `/messages/:id/reaction` | Thành viên | – | Tin |
| POST | `/messages/:id/pin` | Nhóm: trưởng, phó; riêng: cả hai | – | Tin |
| DELETE | `/messages/:id/pin` | Như trên | – | Tin |
| GET | `/conversations/:id/pins` | Thành viên | – | Tin đang ghim, ghim mới nhất trước |
| GET | `/conversations/:id/search?q=` | Thành viên | – | Tối đa 50 tin chữ mới nhất khớp `q` (từ 2 ký tự, không dấu) |
| GET | `/conversations/:id/mentionable?q=` | Thành viên | – | `[{ id, fullName, avatarUrl }]` tối đa 20, đang làm, trừ mình |

- Mỗi người một cảm xúc mỗi tin: thả khoá khác là thay. Dùng lại ảnh cảm xúc của bảng tin.
- Sửa tin tính lại người được nhắc, không push lại. Hiện nút Sửa, Thu hồi chỉ với tin của mình gửi chưa quá 24 giờ.
- Thu hồi: mọi người thấy "Tin nhắn đã được thu hồi"; file bị gỡ (link không tải được nữa), tin bị bỏ ghim, cảm xúc bị xoá.
- Ghim tối đa 5 tin mỗi cuộc; khung trên cùng của cuộc hiện tin ghim mới nhất, bấm mở danh sách `GET /pins`.
- Ghim, bỏ ghim thật (tin chưa ghim, đang ghim) ghi thêm một tin hệ thống `MESSAGE_PINNED`, `MESSAGE_UNPINNED` (25/12/2026):
  mọi thành viên nhận `message.created` cho tin đó và `conversation.updated`. Response của route vẫn là tin được ghim. Tin hệ
  thống không push, không tính chưa đọc, và thành tin cuối ở danh sách cuộc. Ghim lại tin đã ghim, bỏ ghim tin chưa ghim thì
  không ghi gì thêm.
- Ô nhắc tên: gõ `@` thì gọi `mentionable` với chữ sau `@`; chọn người thì chèn `@[Tên](id)`.
- Mọi hàm ghi phát `message.updated` cho thành viên thấy được tin đó.
- Lỗi: 403 `CHAT_NOT_SENDER` (sửa, thu hồi tin người khác), `CHAT_ROLE_REQUIRED` (thành viên thường ghim tin nhóm); 404
  `CHAT_NOT_FOUND`; 409 `CHAT_EDIT_WINDOW_PASSED`, `CHAT_MESSAGE_UNAVAILABLE` (tin đã thu hồi, tin hệ thống), `CHAT_PIN_LIMIT`,
  `CHAT_READ_ONLY`; 400 `CHAT_REACTION_INVALID`, nhắc tên sai như 2.5.

### 2.8 Ảnh, file (lô 1B)

**Tải lên trước, gửi sau.** `POST /v1/chat/conversations/:id/attachments`, multipart, trường `files` (1–15 tệp, trong đó tối đa
10 file không phải ảnh; mỗi ảnh tối đa 5 MB, file khác tối đa 20 MB) → **201** mảng:

```json
[{ "id": 77, "conversationId": 41, "kind": "IMAGE", "fileName": "loi.png", "mimeType": "image/png", "size": 81234, "width": 1280, "height": 720, "thumbnailUrl": "<link đã ký>", "createdAt": "…" }]
```

- Nhận PDF, ảnh (JPG, PNG, GIF, WebP), Word, Excel, PowerPoint, ZIP; máy chủ nhận diện theo nội dung file, không theo đuôi.
  Riêng ba loại đời cũ `.doc`, `.xls`, `.ppt` cùng một chữ ký nên máy chủ phân biệt bằng đuôi; `.ppt` nhận từ 25/12/2026.
  Chưa nhận video.
- **Giới hạn (25/12/2026):** mỗi ảnh tối đa 5 MB, file khác vẫn 20 MB. Mỗi lần tải lên và mỗi tin tối đa 15 tệp, trong đó tối đa
  10 file không phải ảnh (gửi toàn ảnh thì được 15). "Ảnh" là file máy chủ nhận ra là ảnh theo nội dung, kể cả khi người dùng
  chọn bằng nút Đính kèm file. Tin đã gửi trước ngày này giữ nguyên.
- Ảnh tối đa 40 triệu điểm ảnh (khoảng 7700×5200), dù file chưa tới 5 MB; lớn hơn thì bị từ chối như ảnh hỏng. Trần này chặn
  ảnh nén rất nhỏ nhưng giải mã ra khổng lồ.
- Client nén ảnh trước khi tải lên: ảnh JPG, PNG trên 5 MB thu về cạnh dài 2048 px, lưu JPEG chất lượng 0,8 (web dùng
  `preparePhoto`). Ảnh dưới 5 MB giữ nguyên. GIF, WebP trên 5 MB không nén được thì báo lỗi ngay tại ô soạn.
- Rồi gửi tin với `attachmentIds`. File chỉ gửi được bởi người tải lên, vào đúng cuộc đó, một lần. Tin gom file của nhiều lần
  tải lên vẫn bị kiểm lại "tối đa 10 file không phải ảnh". File tải lên mà không gửi sau 24 giờ bị dọn; mỗi người tối đa 50 file
  đang chờ gửi.
- Web: kéo thả hoặc dán ảnh vào ô soạn, hiện ảnh xem trước tại máy trong lúc tải lên, gửi khi bấm Gửi.
- Lỗi:
  - 400 `CHAT_ATTACHMENT_INVALID`: chưa chọn, quá 15 tệp hoặc quá 10 file không phải ảnh ("Mỗi tin gửi tối đa 15 ảnh và file,
    trong đó tối đa 10 file"), loại không gửi được, ảnh hỏng, quá 50 file chờ gửi; câu lỗi nêu tên file. Từ 16 tệp trong một
    request thì multer chặn trước, trả 400 `BAD_REQUEST`.
  - 413 `FILE_TOO_LARGE`: ảnh quá 5 MB (`details.maxBytes` 5242880, câu lỗi nêu tên ảnh) hoặc file quá 20 MB
    (`details.maxBytes` 20971520). Client hiện câu lỗi theo `details.maxBytes`.
  - 404; 409 `CHAT_READ_ONLY`.

| Method | Path | Trả |
|---|---|---|
| GET | `/attachments/urls?ids=77,78&variant=thumb\|original` | `{ urls: { "77": "<link>" }, expiresIn: 3600 }`; file mình không được xem, hoặc không có ảnh thu nhỏ, không có trong `urls` |
| GET | `/attachments/:id/url` | `{ url, expiresIn }` file gốc; không được xem thì 404 |
| GET | `/conversations/:id/attachments?kind=IMAGE\|FILE&cursor=` | Kho ảnh, file của cuộc (khung thông tin bên phải), 30 mỗi trang: mỗi dòng như trên thêm `messageId`, `seq`, `senderName`; `meta.nextCursor` |

- Payload socket **không có link** (`thumbnailUrl` null): khi nhận `message.created`, `message.updated` có ảnh thì gọi
  `GET /attachments/urls?ids=…&variant=thumb` một lần cho các ảnh của tin đó.
- Link sống 1 giờ; mở lại cuộc sau 1 giờ thì gọi lại `GET …/messages` (link mới) hoặc `urls`.

### 2.9 Cài đặt riêng (lô 1B)

`PATCH /v1/chat/conversations/:id/settings` `{ "mute": "1h" | "8h" | "forever" | null, "pinned": true | false }` →
`{ mutedUntil, pinnedAt }`

- Gửi trường nào đổi trường đó. `mute: null` là bật lại thông báo. Ghim tối đa 5 cuộc: 409 `CHAT_PIN_LIMIT`.
- Tắt thông báo: không push (trừ tin nhắc tên mình), số chưa đọc của cuộc đó không cộng vào biểu tượng trừ tin nhắc tên mình.
- Máy khác của chính mình nhận `conversation.updated`; đổi tắt thông báo thì nhận thêm `unread.changed`.

### 2.10 Quản lý nhóm (lô 1B)

Mọi route trả **chi tiết nhóm** (như 2.4) sau thay đổi, trừ `leave` (204). Mỗi thay đổi ghi một tin hệ thống, thành viên nhận
`message.created` (tin hệ thống) và `conversation.updated`.

| Method | Path | Ai | Body |
|---|---|---|---|
| PATCH | `/conversations/:id` | Trưởng, phó | `{ title }` tối đa 100 ký tự |
| POST | `/conversations/:id/avatar` | Trưởng, phó | multipart `file`, JPG hoặc PNG tối đa 2 MB; máy chủ thu về 256 px |
| POST | `/conversations/:id/members` | Thành viên | `{ employeeIds: [], showHistory?: true }` |
| DELETE | `/conversations/:id/members/:employeeId` | Trưởng, phó | – |
| PATCH | `/conversations/:id/members/:employeeId` | Trưởng | `{ role: "DEPUTY" \| "MEMBER" }` |
| POST | `/conversations/:id/transfer-owner` | Trưởng | `{ employeeId }` |
| POST | `/conversations/:id/leave` | Thành viên | – |
| POST | `/conversations/:id/dissolve` | Trưởng | – |

- **Thêm người:** người đã ở nhóm bị bỏ qua. Ô "Cho người mới xem tin cũ" (mặc định bật) chỉ hiện khi mình là trưởng, phó nhóm;
  thành viên thường thêm thì người mới chỉ thấy từ tin "… đã thêm … vào nhóm". Người được thêm nhận push N-03.
- **Mời ra, rời nhóm:** người đó nhận `conversation.removed`: bỏ cuộc khỏi danh sách, đang mở thì đóng và báo "Bạn không còn ở
  nhóm này". Không đọc lại được nữa.
- **Trưởng nhóm rời:** phải chuyển quyền trước (409 `CHAT_OWNER_MUST_TRANSFER`), trừ khi nhóm chỉ còn mình: rời thì nhóm giải tán.
- **Chuyển trưởng nhóm:** người nhận thành trưởng nhóm, mình thành thành viên thường.
- **Giải tán:** nhóm thành chỉ đọc (`readOnly`, `DISSOLVED`), vẫn xem tin cũ; thành viên vẫn rời được để bỏ khỏi danh sách.
- **Nhân viên nghỉ việc:** máy chủ tự cho rời mọi nhóm (tin hệ thống "Bình đã rời nhóm"); là trưởng nhóm thì phó nhóm vào sớm nhất
  lên thay ("… đã trở thành trưởng nhóm"), không có phó thì thành viên vào sớm nhất; nhóm không còn ai thì giải tán. Trò chuyện
  riêng với người đó thành chỉ đọc, người kia nhận `conversation.updated`.
- Lỗi: 400 `CHAT_NOT_GROUP` (gọi trên trò chuyện riêng), `CHAT_REMOVE_SELF`, `CHAT_GROUP_SIZE_INVALID` (vượt 500 người); 403
  `CHAT_ROLE_REQUIRED`; 404 `CHAT_NOT_FOUND`, `EMPLOYEE_NOT_FOUND`; 409 `CHAT_RECIPIENT_INACTIVE`, `CHAT_OWNER_MUST_TRANSFER`,
  `CHAT_READ_ONLY`; ảnh nhóm 400 `CHAT_ATTACHMENT_INVALID`, 413 `FILE_TOO_LARGE`.

### 2.11 Giao việc trong chat (lô 1C)

Chỉ khi công ty có module Công việc: `GET /v1/me/entitlements` có `TASKS` bật. Không có thì ẩn nút Giao việc; gọi thẳng API
thì 403 của module.

`POST /v1/chat/conversations/:id/tasks`
`{ "clientMessageId": "<uuid>", "title": "Sửa lỗi đăng nhập", "assigneeId": 57, "dueDate": "2026-12-27", "projectId": 2, "description": "…", "sourceMessageId": 9100 }`
→ **201** tin `kind: "TASK"` (dạng 2.5), hoặc **200** khi gửi lại cùng `clientMessageId`.

- Máy chủ tạo việc thật bằng đúng luồng của module Công việc:
  - người giao là người gọi;
  - người làm nhận thông báo giao việc như thường;
  - quyền dự án, người làm đã nghỉ trả nguyên mã lỗi của module Công việc.
- Người làm có thể là người ngoài cuộc. Gợi ý thành viên cuộc trước, cho chọn cả người khác.
- `projectId` bỏ trống là việc lẻ (`CV-n`). `sourceMessageId` (F-18, "Giao việc từ tin này"): thẻ trả lời tin đó. Từ
  25/12/2026, form để trống tên việc và điền **mô tả** bằng chữ thuần của tin (nhắc tên thành "@Tên", giữ link, cắt 2000 ký tự),
  vì chữ chat thường là nội dung việc chứ không phải tên việc.
- Chi tiết việc (`GET /v1/tasks/:id`) có `chatOrigin` cho việc giao từ Nhắn tin, để ô "Nguồn" ghi "Được giao từ Nhắn tin" và có
  link "Xem tin nhắn gốc" mở `/nhan-tin/{conversationId}?seq={messageSeq}`. Chi tiết ở bridge `tasks.md` mục 28.
- Thành viên khác nhận push như tin thường, nội dung `[Việc] Sửa lỗi đăng nhập`. Người làm không nhận thêm push chat cho thẻ, vì
  đã có thông báo giao việc.
- 500 `CHAT_TASK_CARD_FAILED`: việc **đã tạo** nhưng chưa đăng được thẻ. Báo người dùng số hiệu `details.code` và đừng cho tạo
  lại.

**Thẻ việc** là trường `task` của tin `TASK`:

```json
{ "id": 812, "code": "CV-128", "title": "Sửa lỗi đăng nhập", "status": "IN_PROGRESS", "statusName": "Đang làm",
  "assignee": { "id": 57, "fullName": "Nguyễn Hữu Bình" }, "dueDate": "2026-12-27", "deleted": false }
```

- Mọi thành viên thấy tên, người làm, hạn, trạng thái mới nhất. Bấm thẻ thì mở `/cong-viec/{code}` (chi tiết việc, theo số hiệu), quyền xem theo
  module Công việc: không xem được thì trang đó tự báo.
- `deleted: true` (việc đã bị xoá ở module Công việc): hiện "Việc đã bị xoá", vẫn có `code`, `title`.
- Việc đổi ở module Công việc (chuyển trạng thái, đổi hạn, đổi người làm) thì máy chủ phát `message.updated` cho tin thẻ đó.
- `GET /v1/chat/conversations/:id/task-cards?taskIds=812,813` → mảng thẻ, chỉ của việc giao trong cuộc này. Dùng để làm mới sau
  khi mất kết nối, không bắt buộc.

**Nút "Nhắn tin"** (F-25) ở danh bạ, hồ sơ nhân viên, người làm trong chi tiết việc: gọi `POST /conversations/direct` (2.2) rồi
mở `/nhan-tin/{id}`. Không hiện với chính mình và người đã nghỉ chưa có cuộc nào.

### 2.12 Xoá tin của người đã nghỉ (lô 1C, quyền `chat:erase`)

Màn cho ADMIN (hoặc người được tick `chat:erase`), đặt ở trang Nhân sự cạnh thông tin nghỉ việc, hoặc trang Cài đặt nhắn tin.

| Method | Path | Trả |
|---|---|---|
| GET | `/v1/chat/admin/erase-preview/:employeeId` | `{ messageCount, attachmentCount, conversationCount }`, không có nội dung |
| POST | `/v1/chat/admin/erase/:employeeId` `{ "confirm": true, "reason": "…" }` | **200** `{ messageCount, attachmentCount, conversationCount }` |

- Chỉ nhân viên đã nghỉ, ở cả xem trước lẫn xoá: còn làm thì 409 `CHAT_ERASE_ACTIVE_EMPLOYEE`. Không có quyền thì 403.
- **Không hoàn tác được.** Hộp xác nhận ghi rõ:
  - xoá hẳn nội dung và file của mọi tin người đó gửi;
  - tin của người khác giữ nguyên;
  - bản sao lưu cũ vẫn còn tới khi hết hạn giữ.
  Bắt gõ lý do.
- Sau khi xoá, thành viên các cuộc liên quan nhận `message.updated`: tin hiện "Tin nhắn đã bị xoá". Quá 500 tin thì chỉ nhận
  `conversation.updated`; cuộc đang mở thì tải lại tin.

### 2.13 Xem trước link (25/12/2026)

`GET /v1/chat/link-preview?url=https://fptplay.vn/xem-video/…` → `{ url, title, description, siteName, imageUrl }` hoặc `null`

```json
{ "url": "https://fptplay.vn/xem-video/nu-hoang-ly-hon-…/tap-2", "title": "Nữ Hoàng Ly Hôn - Queen Of Divorce",
  "description": "Kim Sa Ra từng là con dâu…", "siteName": "FPT Play", "imageUrl": "https://images.fptplay.net/…jpg" }
```

- Cho ô soạn: thấy link `http(s)` đầu tiên trong chữ đang gõ thì chờ khoảng 500 ms rồi gọi, hiện khung (ảnh, tiêu đề, mô tả, tên
  trang) có nút x. Link đổi thì gọi lại; xoá link thì bỏ khung. Bấm x thì gửi tin với `linkPreview: false`.
- `null` (vẫn 200) khi trang không đọc được: không có thẻ meta, quá 5 giây, không phải HTML, link trỏ vào mạng nội bộ, cổng lạ,
  không phải `http(s)`. Khi đó không hiện khung, không báo lỗi.
- 429 `CHAT_LINK_PREVIEW_RATE_LIMIT` khi quá 30 lần một phút: bỏ khung, không báo lỗi to.
- Tin có trường `linkPreview` cùng dạng (hoặc `null`): tin chữ có link, người gửi không tắt, trang đọc được. Link đã được ai đó
  xem trước gần đây thì response của `POST /messages` có sẵn; chưa có thì `linkPreview` null, vài giây sau mọi thành viên nhận
  `message.updated` kèm `linkPreview`. Sửa tin đổi link thì `linkPreview` đổi theo; thu hồi, xoá thì null.
- Hiện khung dưới chữ trong bong bóng: ảnh (nếu có) bằng `<img :src="imageUrl" referrerpolicy="no-referrer" loading="lazy">`,
  ảnh lỗi thì ẩn phần ảnh; tiêu đề đậm tối đa 2 dòng, mô tả tối đa 2 dòng, tên trang màu link. Bấm khung mở `url` ở tab mới
  (`rel="noopener noreferrer"`). `title`, `description` là chữ thuần, hiện bằng nội suy chữ, không dùng `v-html`.

### 2.14 Sticker (25/12/2026)

Bộ sticker do người vận hành dựng ở control plane, mở cho mọi công ty hoặc một số công ty. Bộ mở cho công ty nào thì mọi
nhân viên công ty đó thấy ngay trong bảng chọn, không có bước tự thêm bộ (thiết kế `20-chat.md` mục 26).

`GET /v1/chat/stickers` → các bộ công ty mình được dùng, theo thứ tự bảng chọn:

```json
{ "packs": [
  { "id": 4, "name": "Mèo văn phòng", "description": "Mèo đi làm mỗi ngày",
    "cover": { "id": 31, "packId": 4, "url": "https://api…/v1/public/stickers/31", "width": 512, "height": 512, "animated": false },
    "stickers": [ { "id": 31, "packId": 4, "url": "https://api…/v1/public/stickers/31", "width": 512, "height": 512, "animated": false } ] }
] }
```

- `packs` rỗng khi chưa có bộ nào: ẩn nút sticker hoặc hiện "Chưa có sticker".
- Người vận hành đổi ở control plane (thêm, gỡ bộ, đổi công ty được dùng) thì API áp dụng trong vòng 30 giây. Web gọi lại khi
  mở bảng chọn nếu lần tải trước đã quá vài phút.
- `url` là ảnh **công khai**, không phải link ký, không hết hạn, không đổi theo thời gian: hiện thẳng bằng `<img :src="url">`,
  trình duyệt cache vĩnh viễn. Ảnh là PNG, WebP hoặc GIF, có thể là ảnh động (`animated`), cạnh tối đa 512 px.
- "Gần đây" (sticker mình vừa gửi) lưu trên máy người dùng, máy chủ không giữ.

**Gửi:** `POST /v1/chat/conversations/:id/messages` `{ "clientMessageId": "…", "stickerId": 31 }`, có thể kèm `replyToId`.

- Tin sticker đứng riêng: kèm `body` hay `attachmentIds` thì 400 `CHAT_STICKER_ALONE`.
- Sticker không có, bộ đã gỡ, bộ không mở cho công ty mình, sticker đã gỡ khỏi bộ: 400 `CHAT_STICKER_UNAVAILABLE` (bỏ sticker
  khỏi "Gần đây" rồi tải lại bảng chọn).
- Gửi lại cùng `clientMessageId` thì nhận lại tin cũ với 200 như tin thường.
- Bấm một sticker là gửi luôn (như Zalo), không qua ô soạn.

**Tin sticker:** `kind: "STICKER"`, `body` null, `attachments` rỗng, `preview` "[Sticker]", có trường
`sticker: { id, packId, url, width, height, animated }` (dạng như trên). Socket `message.created` mang đủ `sticker` kèm `url`.

- Hiện ảnh không có bong bóng, khoảng 120–140 px, giữ tỉ lệ `width`×`height`; giờ, cảm xúc, trả lời, ghim như tin thường.
- Sửa tin sticker không được (409 `CHAT_MESSAGE_UNAVAILABLE`): ẩn mục Sửa. Thu hồi trong 24 giờ được: `sticker` thành null.
- Trích dẫn khi trả lời tin sticker có `preview` "[Sticker]".
- Bộ đã gỡ hay sticker đã gỡ khỏi bộ thì tin cũ vẫn hiện sticker như cũ (ảnh vẫn phục vụ).
- Các trường khác của tin có giá trị cho mọi loại tin; loại lạ thì hiện `preview`.

## 3. Kênh thời gian thực `/chat`

```ts
const socket = useSocket('/chat'); // shared Manager, auth { token } như /tasks
socket.on('ready', ({ userId }) => { /* đã vào phòng riêng */ });
socket.on('error', (e) => { /* UNAUTHENTICATED | RATE_LIMITED */ });
```

Client **không** `join` phòng nào. Server đẩy tới phòng riêng của từng thành viên. Sự kiện về một tin chỉ tới người thấy được
tin đó (người vào sau không được xem tin cũ thì không nhận bản sửa của tin cũ).

| Sự kiện | Payload | Web làm gì |
|---|---|---|
| `message.created` | `{ conversationId, message }` (dạng 2.5, ảnh chưa có link) | Cuộc đang mở: thêm tin (bỏ trùng theo `id`, thay tin tạm theo `clientMessageId`), gọi `read`; có ảnh thì gọi `attachments/urls`. Danh sách: đưa cuộc lên đầu (sau cuộc ghim), cập nhật `lastMessage` từ `message.preview`; tin của người khác ở cuộc không mở thì `unreadCount + 1` và tổng + 1 (cuộc đang tắt thông báo: chỉ khi `mentionIds` có mình). Cuộc chưa có trong danh sách: gọi `GET ?ids=` |
| `message.updated` | `{ conversationId, message }` (lô 1B) | Thay tin cùng `id` nếu đang có: sửa, thu hồi, cảm xúc, ghim. Là tin cuối của cuộc thì cập nhật `lastMessage.preview` |
| `conversation.updated` | `{ conversationId }` | Gọi `GET /v1/chat/conversations?ids={id}` rồi thay dòng đó; cuộc đang mở thì gọi lại chi tiết (đổi tên, ảnh, thành viên, vai, giải tán, cài đặt từ máy khác, người kia nghỉ việc) |
| `conversation.removed` | `{ conversationId }` (lô 1B) | Bỏ cuộc khỏi danh sách, trừ số chưa đọc của nó; đang mở thì đóng |
| `read.updated` | `{ conversationId, employeeId, lastReadSeq }` | Cập nhật "Đã xem" |
| `unread.changed` | `{ total }` | Đặt lại số trên biểu tượng (mình vừa đọc, hoặc đổi tắt thông báo) |
| `typing` | `{ conversationId, employeeId }` | Hiện "Bình đang soạn tin…" 5 giây |

Gửi lên: `socket.emit('typing', { conversationId })` khi đang gõ, server tự giới hạn 1 lần mỗi 2 giây mỗi cuộc.

**Nối lại** (`connect` sau khi đã từng `ready`): gọi `GET /v1/chat/conversations?updatedSince={lúc mất kết nối}` để cập nhật
danh sách, và `GET …/messages?afterSeq={seq lớn nhất đang có}` cho cuộc đang mở. Server không giữ tin hộ trong lúc mất kết
nối. Sửa, thu hồi, cảm xúc xảy ra lúc mất kết nối không có trong `afterSeq`: mở lại cuộc (gọi lại tin mới nhất) thì thấy.

## 4. Push

- Chỉ push, **không** có dòng trong `GET /v1/notifications`. Đợt 1 **chỉ gửi tới thiết bị web**; app mobile chưa nhận (C-15
  mới thêm mục `CHAT_*` vào `fcm-notification-routing.json`).
- `data`: `{ category: 'CHAT', type: 'CHAT_MESSAGE' | 'CHAT_MENTION' | 'CHAT_ADDED_TO_GROUP', refType: 'chat-conversation',
  refId: '<id cuộc>', notificationId: '0', title, body, tid }`. Mọi push của một cuộc có `tag` `chat-<mã công ty>-<id>`: push
  sau thay push trước.
- Nội dung: trò chuyện riêng tiêu đề là tên người gửi, nội dung là tin; nhóm tiêu đề là tên nhóm, nội dung `Lan: …`; gửi
  nhiều tin liền trong 10 giây thì push cuối là `Lan: (5 tin mới)`. Bị nhắc tên (lô 1B): `Lan nhắc đến bạn: …`, tới cả khi
  đang tắt thông báo. Được thêm vào nhóm: `Lan đã thêm bạn vào nhóm …`.
- Web (`plugins/fcm.client.ts`): `category === 'CHAT'` và đang mở đúng cuộc `refId` thì **không** hiện toast; đang mở trang
  Nhắn tin cuộc khác thì cập nhật danh sách là đủ. Service worker bấm push `CHAT` mở `/nhan-tin/{refId}` thay vì
  `/notifications`. Không gọi `PATCH /notifications/:id/read` (`notificationId` là `'0'`).

## 5. Mã lỗi

| Mã | HTTP | Khi nào |
|---|---|---|
| `CHAT_NOT_FOUND` | 404 | Cuộc, tin, file không có, bạn không phải thành viên, hoặc tin nằm trước phần bạn được xem |
| `CHAT_SELF_DIRECT` | 400 | Nhắn riêng cho chính mình |
| `EMPLOYEE_NOT_FOUND` | 404 | Nhân viên không có |
| `CHAT_RECIPIENT_INACTIVE` | 409 | Mở cuộc mới, thêm vào nhóm, chuyển trưởng nhóm cho người đã nghỉ |
| `CHAT_READ_ONLY` | 409 | Gửi, sửa, thả cảm xúc, ghim, quản lý nhóm khi nhóm đã giải tán hoặc người kia đã nghỉ |
| `CHAT_GROUP_SIZE_INVALID` | 400 | Nhóm dưới 3 hoặc trên 500 người |
| `CHAT_MESSAGE_EMPTY` | 400 | Không chữ, không file (lô 1B) |
| `CHAT_TOO_MANY_MENTIONS` | 400 | Nhắc quá 20 người |
| `CHAT_MENTION_NOT_MEMBER` | 400 | Nhắc người không ở cuộc |
| `CHAT_ATTACHMENT_INVALID` | 400 | File không gửi được (câu lỗi nói lý do) |
| `CHAT_REACTION_INVALID` | 400 | Khoá cảm xúc lạ |
| `CHAT_NOT_GROUP` | 400 | Route quản lý nhóm gọi trên trò chuyện riêng |
| `CHAT_REMOVE_SELF` | 400 | Tự mời mình ra (dùng Rời nhóm) |
| `CHAT_NOT_SENDER` | 403 | Sửa, thu hồi tin người khác |
| `CHAT_ROLE_REQUIRED` | 403 | Không đủ vai trong nhóm |
| `CHAT_EDIT_WINDOW_PASSED` | 409 | Sửa, thu hồi sau 24 giờ |
| `CHAT_MESSAGE_UNAVAILABLE` | 409 | Thao tác trên tin đã thu hồi, đã xoá, hoặc tin hệ thống |
| `CHAT_PIN_LIMIT` | 409 | Ghim quá 5 tin mỗi cuộc, hoặc 5 cuộc |
| `CHAT_OWNER_MUST_TRANSFER` | 409 | Trưởng nhóm rời khi nhóm còn người |
| `CHAT_ERASE_ACTIVE_EMPLOYEE` | 409 | Xoá tin của người còn làm (lô 1C) |
| `CHAT_TASK_CARD_FAILED` | 500 | Đã tạo việc nhưng chưa đăng được thẻ; `details.code` là số hiệu việc (lô 1C) |
| `CHAT_LINK_PREVIEW_RATE_LIMIT` | 429 | Gọi `GET /link-preview` quá 30 lần một phút (mục 2.13) |
| `CHAT_STICKER_UNAVAILABLE` | 400 | Sticker không có, bộ đã gỡ, bộ không mở cho công ty, sticker đã gỡ khỏi bộ (mục 2.14) |
| `CHAT_STICKER_ALONE` | 400 | Gửi sticker kèm chữ hay file (mục 2.14) |
| `FILE_TOO_LARGE` | 413 | Ảnh trong tin quá 5 MB, file quá 20 MB, ảnh nhóm quá 2 MB (`details.maxBytes`) |

Lỗi kiểm dữ liệu (rỗng, quá dài, `clientMessageId` sai dạng, `q` dưới 2 ký tự) là 400 như mọi API.
