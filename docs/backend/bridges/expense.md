# Bridge: Tạm ứng và thanh toán (`EXPENSE`)

Cho web `nhan-su` và mobile. Thiết kế: `docs/modules/19-expense.md`. Phiếu yêu cầu: `docs/templates/expense/tam-ung-thanh-toan.md`.
Kế hoạch từng việc: `docs/templates/expense/ke-hoach-trien-khai.md`. Mọi response bọc `{ success, data }` như các module khác.

> **Module đang dựng.** Bản này mới có phần khung (V-04). Lập phiếu, duyệt, chi tiền thêm dần ở V-07 trở đi; mỗi lần thêm
> sẽ ghi vào mục "Nhật ký" cuối file. Web **chưa cần làm màn hình** cho tới khi có bàn giao `_fe-prompt-expense-1.md` (V-12).

---

## 1. Module và quyền

- Mã module `EXPENSE`, **bán riêng** (`defaultEnabled: false`), dùng thử do người vận hành đặt hạn. Công ty chưa được cấp:
  mọi route `/v1/me/expense/*` (và route `/v1/expense-*` khi có) trả 403 `MODULE_NOT_SUBSCRIBED`.
- **Ô trên lưới phân hệ:** server trả ô mã `exp` ("Tạm ứng và thanh toán", nhóm `OPERATIONS`, `module: 'EXPENSE'`) trong
  `GET /me/entitlements` (`docs/bridges/entitlements.md`). Client **chưa** có màn hình cho mã `exp` thì bỏ qua ô đó, nên chưa
  phải làm gì. Công ty chưa được cấp thì ô khoá (`locked: true`).
- **Chỉ xem** (`READ_ONLY`, gồm cả 14 ngày sau hạn): đọc được; ghi bị chặn, **trừ** xác nhận lần chi đã lên kế hoạch và thu hồi
  phiếu của mình (mục 19 phiếu, có từ V-16).
- Mỗi công ty dùng module độc lập; số hiệu phiếu đếm riêng từng công ty.

| Permission | Ai có mặc định | Dùng cho |
|---|---|---|
| `expense:read:all` | **Không ai** (ADMIN luôn có) | Xem mọi phiếu của công ty |
| `expense:review` | **Không ai** | Bước duyệt "Kế toán kiểm" |
| `expense:review:chief` | **Không ai** | Bước duyệt "Kế toán trưởng" |
| `expense:config` | **Không ai** | Cài đặt danh mục khoản chi, luồng duyệt, mẫu in |

Không vai trò nào được gán sẵn (chốt 10/12/2026): ADMIN tick cho đúng người ở màn Phân quyền, nhóm "Tạm ứng và thanh toán".
Lập, gửi, thu hồi phiếu của mình và duyệt bước được giao (trưởng phòng, giám đốc) không cần permission.

---

## 2. Endpoints

| Method | Path | Auth | Ghi chú |
|---|---|---|---|
| GET | `/v1/me/expense/capabilities` | JWT | Người gọi có quyền gì trong module, để ẩn hiện tab, nút |

### `GET /v1/me/expense/capabilities`

```typescript
interface ExpenseCapabilities {
  readAll: boolean;      // expense:read:all
  review: boolean;       // expense:review
  reviewChief: boolean;  // expense:review:chief
  config: boolean;       // expense:config
}
```

ADMIN luôn nhận cả bốn `true`. Người khác nhận `true` đúng với mã được tick qua vai trò. Chỉ để client ẩn hiện giao diện:
API vẫn kiểm lại ở từng route, nên client không được coi `false` là "server sẽ không chặn".

| Tình huống | Kết quả |
|---|---|
| Không có token | 401 |
| Module chưa cấp / đã tắt / quá hạn hơn 14 ngày | 403 `MODULE_NOT_SUBSCRIBED` / `MODULE_SUSPENDED` / `MODULE_LAPSED` |
| Module chỉ xem hoặc quá hạn trong 14 ngày | 200 (route đọc) |
| Nhân viên chưa được tick mã nào | 200, cả bốn `false` |

---

## 3. Nhật ký

| Ngày | Việc | Thay đổi |
|---|---|---|
| 10/12/2026 | V-04 | Mã module `EXPENSE`, ô `exp`, bốn permission, `GET /v1/me/expense/capabilities` |
