/**
 * Điều hướng của module Công việc sau khi gộp Dự án vào trang Công việc (bridge tasks mục 22.2, 23/12/2026).
 *
 * Mục Công việc ở thanh bên mở danh sách mọi dự án (`/cong-viec/du-an`). Trang Công việc có hai thẻ trên cùng: Dự án
 * (`/cong-viec/du-an`, kể cả trang một dự án) đứng trước, Việc của tôi (`/cong-viec`) đứng sau. Web không tự mở lại chỗ
 * xem lần trước: bản đầu (cùng ngày) mở lại dự án vừa xem, user bỏ vì nhiều dự án thì không biết mình bị đưa vào đâu.
 * Các hàm ở đây thuần để kiểm bằng vitest.
 */

/** Phạm vi của Việc của tôi. Dự án không còn là một phạm vi: nó có trang riêng. */
export type TaskPersonalScope = 'my' | 'assigned' | 'watching' | 'review' | 'dept';
export const TASK_PERSONAL_SCOPES: TaskPersonalScope[] = ['my', 'assigned', 'watching', 'review', 'dept'];

export const isPersonalScope = (v: unknown): v is TaskPersonalScope => TASK_PERSONAL_SCOPES.includes(v as TaskPersonalScope);

type QueryIn = Record<string, unknown>;

/** Mã dự án hợp lệ trên đường dẫn: chữ và số, 2–10 ký tự (bridge mục 29: mã có chữ số). */
const PROJECT_CODE = /^[A-Za-z0-9]{2,10}$/;

const first = (v: unknown): string => String((Array.isArray(v) ? v[0] : v) ?? '').trim();

/**
 * Đường dẫn cũ `/cong-viec?scope=project&project=<mã>&…` (thông báo, trợ lý AI, dấu trang): chuyển sang trang dự án, giữ
 * thanh lọc và khung việc, bỏ `scope`, `project`. Không phải đường dẫn cũ thì trả `null`.
 */
export function legacyProjectRedirect(query: QueryIn): { path: string; query: QueryIn } | null {
	if (first(query.scope) !== 'project') return null;
	const code = first(query.project);
	if (!code || !PROJECT_CODE.test(code)) return null;
	const { scope: _s, project: _p, tab: _t, ...rest } = query;
	return { path: `/cong-viec/du-an/${code.toUpperCase()}`, query: rest };
}

/** Thẻ của trang một dự án. Việc là thẻ mặc định, không ghi lên đường dẫn. */
export type TaskProjectTab = 'tasks' | 'phases' | 'sprints' | 'overview' | 'members' | 'settings';
const PROJECT_TABS: TaskProjectTab[] = ['tasks', 'phases', 'sprints', 'overview', 'members', 'settings'];

/** `tab` trên đường dẫn → thẻ; thiếu, lạ hay `tab=tasks` cũ đều là Việc. Thẻ người xem không có thì cũng về Việc. */
export function projectTabOf(raw: unknown, opts: { useSprints: boolean; canSettings: boolean }): TaskProjectTab {
	const t = first(raw) as TaskProjectTab;
	if (!PROJECT_TABS.includes(t)) return 'tasks';
	if (t === 'sprints' && !opts.useSprints) return 'tasks';
	if (t === 'settings' && !opts.canSettings) return 'tasks';
	return t;
}

/**
 * % xong của một nhóm ở danh sách cây trang dự án (đầu nhóm giai đoạn, bridge mục 36.5): theo trạng thái của các việc cấp
 * trên trong nhóm, việc đã huỷ không tính.
 */
export function taskGroupProgress(tasks: ReadonlyArray<{ status: string }>): { done: number; total: number; percent: number } {
	const live = tasks.filter(t => t.status !== 'CANCELLED');
	const done = live.filter(t => t.status === 'DONE').length;
	return { done, total: live.length, percent: live.length ? Math.round((done * 100) / live.length) : 0 };
}

/** Thẻ Hoạt động của khung, trang đầy đủ một việc (bridge mục 22.1). Bình luận là mặc định, không ghi lên đường dẫn. */
export type TaskActivityTab = 'all' | 'comments' | 'history';

/** `activity` trên đường dẫn → thẻ; thiếu hay lạ (kể cả `comments` cũ) là Bình luận. */
export function activityTabOf(raw: unknown): TaskActivityTab {
	const v = first(raw);
	return v === 'all' || v === 'history' ? v : 'comments';
}

/** Giá trị ghi lên đường dẫn cho một thẻ: Bình luận thì bỏ tham số (`undefined`). */
export function activityQueryValue(tab: TaskActivityTab): string | undefined {
	return tab === 'comments' ? undefined : tab;
}

/**
 * Khoá `localStorage` của bản đầu (nhớ chỗ xem lần trước, `tasks-last-place:<công ty>:<người>`), đã bỏ. Trình duyệt đã
 * mở bản đó còn giữ khoá: trang Công việc dọn đi (`clearLegacyTaskLastPlace`). Bỏ hàm này được sau vài bản phát hành.
 */
export const LEGACY_LAST_PLACE_PREFIX = 'tasks-last-place:';

/** Dọn khoá cũ trong một kho kiểu `localStorage`; kho bị chặn (chế độ riêng tư) thì thôi. */
export function clearLegacyTaskLastPlace(store: Pick<Storage, 'length' | 'key' | 'removeItem'> | null | undefined): void {
	if (!store) return;
	try {
		const keys: string[] = [];
		for (let i = 0; i < store.length; i += 1) {
			const k = store.key(i);
			if (k?.startsWith(LEGACY_LAST_PLACE_PREFIX)) keys.push(k);
		}
		for (const k of keys) store.removeItem(k);
	} catch {
		// bộ nhớ bị chặn
	}
}
