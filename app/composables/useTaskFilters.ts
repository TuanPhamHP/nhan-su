import type { TaskDueFilter, TaskListQuery } from '~/types/tasks.types';
import { pointsQuery } from '~/utils/tasks.utils';

/**
 * Bộ lọc, cách nhóm và chế độ xem của một màn công việc, nằm trên đường dẫn (mục 9.2): dán đường dẫn
 * cho đồng nghiệp là họ thấy đúng màn đó trong phạm vi quyền của họ. Lần cuối được nhớ trong trình
 * duyệt theo `storageKey` (mỗi dự án một khoá); vào lại mà đường dẫn trống thì dùng lần cuối. Nút Về
 * mặc định xoá cả hai.
 */
export type TaskViewMode = 'list' | 'board' | 'timeline' | 'calendar';
export const TASK_VIEW_MODES: TaskViewMode[] = ['list', 'board', 'timeline', 'calendar'];
export type TaskListGroupBy = 'none' | 'project' | 'taskGroup' | 'sprint' | 'status' | 'assignee' | 'due';
export const TASK_LIST_GROUPS: TaskListGroupBy[] = ['none', 'project', 'taskGroup', 'sprint', 'status', 'assignee', 'due'];

/**
 * Phiên bản bản lưu trong trình duyệt. Lên 2 ngày 01/12/2026: mặc định đổi từ nhóm theo hạn sang không nhóm, nên bản lưu
 * cũ bỏ cách nhóm (bản cũ luôn lưu cả giá trị mặc định, không phân biệt được người dùng tự chọn hay không).
 */
const SAVED_VERSION = 2;

export interface TaskFilterState {
	/** Bốn chế độ xem dùng chung thanh lọc (UI-04): Danh sách, Bảng việc, Tiến độ, Lịch. */
	mode: TaskViewMode;
	q: string;
	status: string;
	due: '' | TaskDueFilter;
	priority: string;
	assignee: string;
	/**
	 * Cách nhóm ở Danh sách (không phải nhóm việc). Sửa 01/12/2026 theo kiểu Jira: mặc định không nhóm, việc con lồng
	 * dưới việc cha; nhóm được theo dự án, nhóm việc (epic), đợt (sprint), trạng thái, người làm, hạn.
	 */
	group: TaskListGroupBy;
	cancelled: boolean;
	/** Lô 2: lọc theo nhóm việc (id, hoặc rỗng). */
	taskGroup: string;
	/** Lô 2: lọc theo đợt: id đợt, `backlog` (việc chờ xếp) hoặc rỗng. */
	sprint: string;
	/** Lọc điểm kiểu JQL (`>=3`, `>=2,<=5`, `=0`), rỗng là không lọc. */
	points: string;
}

const DEFAULTS: TaskFilterState = {
	mode: 'list',
	q: '',
	status: '',
	due: '',
	priority: '',
	assignee: '',
	group: 'none',
	cancelled: false,
	taskGroup: '',
	sprint: '',
	points: '',
};

const KEYS = Object.keys(DEFAULTS) as Array<keyof TaskFilterState>;

function fromQuery(query: Record<string, unknown>, base: TaskFilterState): TaskFilterState {
	const s = { ...base };
	for (const key of KEYS) {
		const raw = query[key];
		if (raw === undefined) continue;
		const v = Array.isArray(raw) ? String(raw[0] ?? '') : String(raw);
		if (key === 'cancelled') s.cancelled = v === '1';
		else (s as Record<string, unknown>)[key] = v;
	}
	if (!TASK_VIEW_MODES.includes(s.mode)) s.mode = base.mode;
	if (!TASK_LIST_GROUPS.includes(s.group)) s.group = base.group;
	return s;
}

function toQuery(s: TaskFilterState, defaults: TaskFilterState): Record<string, string> {
	const q: Record<string, string> = {};
	for (const key of KEYS) {
		const v = s[key];
		if (v === defaults[key]) continue;
		q[key] = key === 'cancelled' ? (v ? '1' : '0') : String(v);
	}
	return q;
}

export function useTaskFilters(storageKey: () => string, overrides: Partial<TaskFilterState> = {}) {
	const route = useRoute();
	const router = useRouter();
	const defaults: TaskFilterState = { ...DEFAULTS, ...overrides };
	const state = reactive<TaskFilterState>({ ...defaults });

	function hasQuery(): boolean {
		return KEYS.some(k => route.query[k] !== undefined);
	}

	function init() {
		let base = { ...defaults };
		if (!hasQuery()) {
			try {
				const raw = localStorage.getItem(storageKey());
				if (raw) {
					const { v, ...saved } = JSON.parse(raw) as Partial<TaskFilterState> & { v?: number };
					if (v !== SAVED_VERSION) delete saved.group;
					base = { ...base, ...saved };
				}
			} catch {
				// bỏ qua bản lưu hỏng
			}
		}
		Object.assign(state, fromQuery(route.query as Record<string, unknown>, base));
		sync();
	}

	function sync() {
		const query = { ...route.query, ...toQuery(state, defaults) };
		for (const k of KEYS) if (state[k] === defaults[k]) delete query[k];
		router.replace({ query });
		try {
			localStorage.setItem(storageKey(), JSON.stringify({ ...state, v: SAVED_VERSION }));
		} catch {
			// bộ nhớ bị chặn
		}
	}

	function reset() {
		Object.assign(state, defaults);
		try {
			localStorage.removeItem(storageKey());
		} catch {
			// bỏ qua
		}
		sync();
	}

	const isFiltered = computed(
		() =>
			!!(state.q || state.status || state.due || state.priority || state.assignee || state.taskGroup || state.sprint || state.points),
	);
	const isDefault = computed(() => KEYS.every(k => state[k] === defaults[k]));

	/** Phần bộ lọc gửi lên API (không gồm chế độ xem, cách nhóm). */
	const apiQuery = computed<TaskListQuery>(() => ({
		q: state.q.trim() || undefined,
		status: state.status || undefined,
		due: state.due || undefined,
		priority: state.priority || undefined,
		assigneeIds: state.assignee || undefined,
		groupId: state.taskGroup ? Number(state.taskGroup) : undefined,
		sprintId: state.sprint && state.sprint !== 'backlog' ? Number(state.sprint) : undefined,
		backlog: state.sprint === 'backlog' || undefined,
		points: pointsQuery(state.points),
	}));

	watch(
		() => ({ ...state }),
		() => sync(),
		{ deep: true },
	);

	return { state, init, reset, isFiltered, isDefault, apiQuery, defaults };
}
