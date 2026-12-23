import type { TaskListQuery } from '~/types/tasks.types';

/**
 * Giá trị chọn nhiều của thanh lọc Công việc (bridge tasks mục 38, 22.3). Trạng thái lọc và đường dẫn giữ mỗi ô là một chuỗi
 * cách nhau dấu phẩy (`taskGroup=4,7`, `sprint=5,backlog`), để bộ lọc đã lưu trong trình duyệt dạng cũ (một giá trị) vẫn đọc
 * được nguyên. Gửi API thì bỏ trùng, bỏ rỗng; giá trị không hợp lệ (id không phải số dương, hạn lạ) bỏ đi thay vì để máy chủ
 * trả 400. Các hàm ở đây thuần để kiểm bằng vitest.
 */

/** Hạn nộp chọn được trên thanh lọc (`range` chỉ dùng riêng, không có trên thanh lọc). */
export const TASK_DUE_FILTER_VALUES = ['overdue', 'today', 'this_week', 'next_week'] as const;
/** Lối chọn nhanh "Chưa xong" của ô Trạng thái: đúng ba nhóm Chưa làm, Đang làm, Chờ nghiệm thu. */
export const OPEN_STATUS_VALUES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] as const;
/** Giá trị "Việc chờ xếp" trong ô Đợt (gửi API là `backlog=true`). */
export const BACKLOG_FILTER_VALUE = 'backlog';
/** Máy chủ nhận tối đa 50 id mỗi tham số `groupIds`, `sprintIds`. */
export const FILTER_ID_MAX = 50;

/** "4, 7,,4" → ["4", "7"]: tách, bỏ khoảng trắng, bỏ rỗng, bỏ trùng, giữ thứ tự. */
export function splitFilterValues(raw: string | null | undefined): string[] {
	const out: string[] = [];
	for (const part of String(raw ?? '').split(',')) {
		const v = part.trim();
		if (v && !out.includes(v)) out.push(v);
	}
	return out;
}

/** ["4", "7", "4"] → "4,7": ghép lại, bỏ rỗng, bỏ trùng. Rỗng thì "". */
export function joinFilterValues(values: ReadonlyArray<string>): string {
	return splitFilterValues(values.join(',')).join(',');
}

/** Bấm một lựa chọn: đang chọn thì bỏ, chưa thì thêm vào cuối. */
export function toggleFilterValue(raw: string | null | undefined, value: string): string {
	const list = splitFilterValues(raw);
	return list.includes(value) ? list.filter(v => v !== value).join(',') : [...list, value].join(',');
}

/** Hai danh sách có cùng các giá trị (không kể thứ tự). */
export function sameFilterValues(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
	const x = new Set(a);
	const y = new Set(b);
	return x.size === y.size && [...x].every(v => y.has(v));
}

/** Danh sách id số dương cho API (`assigneeIds`, `groupIds`, `sprintIds`); không còn id nào thì `undefined`. */
export function idListParam(raw: string | null | undefined, max = FILTER_ID_MAX): string | undefined {
	const ids = splitFilterValues(raw).filter(v => /^\d+$/.test(v) && Number(v) > 0).slice(0, max);
	return ids.length ? ids.join(',') : undefined;
}

/** Danh sách mã cho API (`status`, `priority`): chỉ bỏ trùng, bỏ rỗng. */
export function codeListParam(raw: string | null | undefined): string | undefined {
	return splitFilterValues(raw).join(',') || undefined;
}

/** `due` cho API: chỉ giữ các hạn của thanh lọc (`overdue`, `today`, `this_week`, `next_week`). */
export function dueListParam(raw: string | null | undefined): string | undefined {
	const allowed = new Set<string>(TASK_DUE_FILTER_VALUES);
	const list = splitFilterValues(raw).filter(v => allowed.has(v));
	return list.length ? list.join(',') : undefined;
}

/** Ô Đợt → `sprintIds` (các id đợt) và `backlog=true` (khi có "Việc chờ xếp"); gửi cả hai là đợt đã chọn HOẶC việc chờ xếp. */
export function sprintFilterParams(raw: string | null | undefined): Pick<TaskListQuery, 'sprintIds' | 'backlog'> {
	const list = splitFilterValues(raw);
	return {
		sprintIds: idListParam(list.filter(v => v !== BACKLOG_FILTER_VALUE).join(',')),
		backlog: list.includes(BACKLOG_FILTER_VALUE) || undefined,
	};
}

export interface FilterOption {
	value: string;
	label: string;
}
export interface FilterQuickPick {
	label: string;
	values: ReadonlyArray<string>;
}

/**
 * Chữ trên ô đóng: không chọn gì thì "Mọi …"; khớp đúng một lối chọn nhanh thì tên lối đó ("Chưa xong"); chọn một thì tên;
 * chọn nhiều thì "Tên đầu +n". Giá trị không có trong danh sách (người không còn trong phạm vi) hiện nguyên giá trị.
 */
export function filterButtonLabel(
	raw: string | null | undefined,
	options: ReadonlyArray<FilterOption>,
	allLabel: string,
	quick: ReadonlyArray<FilterQuickPick> = [],
): string {
	const list = splitFilterValues(raw);
	if (!list.length) return allLabel;
	const preset = quick.find(q => sameFilterValues(q.values, list));
	if (preset) return preset.label;
	const labelOf = (v: string) => options.find(o => o.value === v)?.label ?? v;
	return list.length === 1 ? labelOf(list[0]!) : `${labelOf(list[0]!)} +${list.length - 1}`;
}

/** `title` của ô đóng: liệt kê đủ các lựa chọn đã chọn. */
export function filterButtonTitle(raw: string | null | undefined, options: ReadonlyArray<FilterOption>, allLabel: string): string {
	const list = splitFilterValues(raw);
	if (!list.length) return allLabel;
	return list.map(v => options.find(o => o.value === v)?.label ?? v).join(', ');
}
