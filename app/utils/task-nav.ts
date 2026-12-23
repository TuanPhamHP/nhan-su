/**
 * Điều hướng của module Công việc sau khi gộp Dự án vào trang Công việc (bridge tasks mục 22.2, 23/12/2026).
 *
 * Trang Công việc có hai thẻ trên cùng: Việc của tôi (`/cong-viec`) và Dự án (`/cong-viec/du-an`, kể cả trang một dự án).
 * Vào `/cong-viec` không kèm tham số thì mở lại chỗ đang xem lần trước, nhớ trong trình duyệt theo người và công ty. Các
 * hàm ở đây thuần (không đọc trình duyệt, không gọi Vue) để kiểm bằng vitest; phần đọc ghi bộ nhớ ở `useTaskLastPlace`.
 */

/** Phạm vi của Việc của tôi. Dự án không còn là một phạm vi: nó có trang riêng. */
export type TaskPersonalScope = 'my' | 'assigned' | 'watching' | 'review' | 'dept';
export const TASK_PERSONAL_SCOPES: TaskPersonalScope[] = ['my', 'assigned', 'watching', 'review', 'dept'];

export const isPersonalScope = (v: unknown): v is TaskPersonalScope => TASK_PERSONAL_SCOPES.includes(v as TaskPersonalScope);

/** Chỗ xem lần trước: `last` là chỗ cuối cùng, `my` là phạm vi Việc của tôi lần cuối, `project` là mã dự án lần cuối. */
export interface TaskLastPlace {
	last: 'my' | 'project';
	my: { scope: TaskPersonalScope; dept?: string };
	project?: string;
}

type Query = Record<string, string>;
type QueryIn = Record<string, unknown>;

/**
 * Khoá trong `localStorage`, theo công ty rồi theo người: mỗi công ty là một database riêng nên id nhân viên trùng nhau
 * giữa hai công ty là chuyện thường, thiếu mã công ty thì đổi công ty sẽ mở nhầm dự án của công ty kia.
 */
export function taskLastPlaceKey(companyCode: string | null | undefined, userId: number): string {
	return `tasks-last-place:${companyCode || '-'}:${userId}`;
}

/** Mã dự án hợp lệ trên đường dẫn: chữ và số, 2–10 ký tự (bridge mục 29: mã có chữ số). */
const PROJECT_CODE = /^[A-Za-z0-9]{2,10}$/;

export function parseTaskLastPlace(raw: string | null | undefined): TaskLastPlace | null {
	if (!raw) return null;
	try {
		const v = JSON.parse(raw) as Partial<TaskLastPlace> | null;
		if (!v || typeof v !== 'object') return null;
		const scope = isPersonalScope(v.my?.scope) ? v.my.scope : 'my';
		const dept = scope === 'dept' && v.my?.dept && /^\d+$/.test(String(v.my.dept)) ? String(v.my.dept) : undefined;
		const project = typeof v.project === 'string' && PROJECT_CODE.test(v.project) ? v.project.toUpperCase() : undefined;
		const last = v.last === 'project' && project ? 'project' : 'my';
		return { last, my: dept ? { scope, dept } : { scope }, ...(project ? { project } : {}) };
	} catch {
		return null;
	}
}

/** Query của Việc của tôi ở một phạm vi. `scope=my` ghi rõ để trang không mở lại chỗ cũ (xem `myTasksLink`). */
function personalQuery(my: TaskLastPlace['my'], explicit: boolean): Query {
	if (my.scope === 'my') return explicit ? { scope: 'my' } : {};
	return my.scope === 'dept' && my.dept ? { scope: 'dept', dept: my.dept } : { scope: my.scope };
}

/**
 * Đường dẫn cần chuyển tới khi vào `/cong-viec` không kèm tham số; `null` là ở lại Việc của tôi, Tôi làm.
 * Dự án nhớ có thể không còn xem được: trang dự án tự bỏ nhớ và về Việc của tôi (xem `useTaskLastPlace`).
 */
export function taskRestoreTarget(place: TaskLastPlace | null): { path: string; query: Query } | null {
	if (!place) return null;
	if (place.last === 'project' && place.project) return { path: `/cong-viec/du-an/${place.project}`, query: {} };
	const query = personalQuery(place.my, false);
	return Object.keys(query).length ? { path: '/cong-viec', query } : null;
}

/**
 * Đích của thẻ Việc của tôi và các link "Về Việc của tôi": phạm vi lần cuối, luôn kèm `scope` (kể cả `scope=my`) để vào
 * thẳng Việc của tôi chứ không bị chuyển sang dự án xem lần trước.
 */
export function myTasksLink(place: TaskLastPlace | null): { path: string; query: Query } {
	return { path: '/cong-viec', query: personalQuery(place?.my ?? { scope: 'my' }, true) };
}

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
