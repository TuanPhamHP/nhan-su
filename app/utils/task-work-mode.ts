/**
 * Nhớ kiểu Danh sách/Bảng việc chọn lần cuối (bridge tasks mục 38.3): trong `localStorage`, theo công ty và người dùng (id
 * nhân viên trùng giữa các công ty), không theo dự án hay phạm vi. Mở thẻ Việc của dự án hay Việc của tôi mà đường dẫn không
 * có `mode` thì dùng kiểu này thay cho mặc định Bảng việc và cho bản lưu theo phạm vi; đang ở Tiến độ, Lịch thì để nguyên.
 * Các hàm ở đây thuần để kiểm bằng vitest.
 */

export type TaskWorkMode = 'list' | 'board';

export const isTaskWorkMode = (v: unknown): v is TaskWorkMode => v === 'list' || v === 'board';

/** Khoá `localStorage`: `tasks-work-mode:<mã công ty>:<id người dùng>`. */
export function taskWorkModeKey(company: string | null | undefined, userId: number | string | null | undefined): string {
	return `tasks-work-mode:${company ?? ''}:${userId ?? 0}`;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Kiểu đã nhớ; chưa có, hỏng hay bộ nhớ bị chặn thì `null`. */
export function readTaskWorkMode(store: Store | null | undefined, key: string): TaskWorkMode | null {
	try {
		const v = store?.getItem(key);
		return isTaskWorkMode(v) ? v : null;
	} catch {
		return null;
	}
}

/** Ghi kiểu vừa chọn; bộ nhớ bị chặn (chế độ riêng tư) thì thôi, vẫn đổi được trong lượt này. */
export function writeTaskWorkMode(store: Store | null | undefined, key: string, mode: TaskWorkMode): void {
	try {
		store?.setItem(key, mode);
	} catch {
		// bộ nhớ bị chặn
	}
}

/**
 * Kiểu xem lúc mở màn: đường dẫn có `mode` thì theo đường dẫn; không có mà kiểu hiện tại (lấy từ bản lưu theo phạm vi hay
 * mặc định) là Danh sách/Bảng việc thì dùng kiểu đã nhớ; Tiến độ, Lịch giữ nguyên.
 */
export function pickInitialMode<M extends string>(current: M, urlHasMode: boolean, remembered: TaskWorkMode | null): M | TaskWorkMode {
	if (urlHasMode || !remembered || !isTaskWorkMode(current)) return current;
	return remembered;
}
