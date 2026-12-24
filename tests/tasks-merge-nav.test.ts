import { describe, expect, it } from 'vitest';
import {
	activityQueryValue,
	activityTabOf,
	clearLegacyTaskLastPlace,
	legacyProjectRedirect,
	normalizeProjectQuery,
	PROJECT_TASKS_QUERY_KEYS,
	projectTabOf,
	taskGroupProgress,
} from '~/utils/task-nav';
import { dropSavedGroup, TASK_FILTER_KEYS } from '~/composables/useTaskFilters';
import { APP_MODULES } from '~/config/app-modules';

/**
 * Gộp Dự án vào trang Công việc (bridge tasks mục 22.2, 23/12/2026): thanh bên một mục Công việc mở danh sách mọi dự án,
 * hai thẻ Dự án | Việc của tôi, thẻ Giai đoạn mặc định trong trang dự án (từ mục 37.5), không tự mở lại dự án xem lần
 * trước, đường dẫn cũ vẫn mở đúng chỗ.
 */
describe('Công việc gộp Dự án: thanh bên và ô phân hệ', () => {
	const tsk = APP_MODULES.find(a => a.code === 'tsk');

	it('mục Công việc mở danh sách dự án, vẫn sáng ở Việc của tôi; không còn mục Dự án riêng', () => {
		const item = tsk?.items.find(i => i.label === 'Công việc');
		expect(item?.route).toBe('/cong-viec/du-an');
		expect(item?.activePaths).toContain('/cong-viec');
		expect(tsk?.items.some(i => i.label === 'Dự án')).toBe(false);
	});

	it('ô phân hệ Công việc và KPI cũng mở danh sách dự án', () => {
		expect(tsk?.home).toBe('/cong-viec/du-an');
	});
});

describe('Công việc gộp Dự án: đường dẫn cũ', () => {
	it('scope=project&project=X chuyển sang thẻ Việc của trang dự án, giữ thanh lọc và khung việc', () => {
		expect(legacyProjectRedirect({ scope: 'project', project: 'cms', mode: 'list', taskGroup: '4', task: 'CMS-12' })).toEqual({
			path: '/cong-viec/du-an/CMS',
			query: { tab: 'tasks', mode: 'list', taskGroup: '4', task: 'CMS-12' },
		});
	});

	it('bỏ tab cũ đi kèm, vẫn vào thẻ Việc; không phải đường dẫn cũ hay mã dự án lạ thì không chuyển', () => {
		expect(legacyProjectRedirect({ scope: 'project', project: 'HQ2026', tab: 'overview' })).toEqual({
			path: '/cong-viec/du-an/HQ2026',
			query: { tab: 'tasks' },
		});
		expect(legacyProjectRedirect({ scope: 'project' })).toBeNull();
		expect(legacyProjectRedirect({ scope: 'project', project: '../x' })).toBeNull();
		expect(legacyProjectRedirect({ scope: 'assigned' })).toBeNull();
		expect(legacyProjectRedirect({})).toBeNull();
	});
});

/** Bridge mục 37.5 (23/12/2026): Giai đoạn đứng đầu và là thẻ mặc định, thẻ Việc ghi `tab=tasks`. */
describe('Công việc gộp Dự án: thẻ của trang dự án', () => {
	const all = { useSprints: true, canSettings: true };
	it('không có tab, tab lạ và tab=phases cũ đều là thẻ Giai đoạn', () => {
		expect(projectTabOf({}, all)).toBe('phases');
		expect(projectTabOf({ tab: 'xyz' }, all)).toBe('phases');
		expect(projectTabOf({ tab: 'phases' }, all)).toBe('phases');
		expect(projectTabOf({ tab: 'tasks' }, all)).toBe('tasks');
		expect(projectTabOf({ tab: 'overview' }, all)).toBe('overview');
		expect(projectTabOf({ tab: 'members' }, all)).toBe('members');
	});
	it('thiếu tab mà có khung việc hay tham số thanh lọc thì là thẻ Việc', () => {
		expect(projectTabOf({ task: 'CMS-3' }, all)).toBe('tasks');
		expect(projectTabOf({ task: 'CMS-3', activity: 'history' }, all)).toBe('tasks');
		expect(projectTabOf({ mode: 'list' }, all)).toBe('tasks');
		expect(projectTabOf({ taskGroup: '4' }, all)).toBe('tasks');
		for (const key of ['q', 'status', 'due', 'priority', 'assignee', 'group', 'cancelled', 'sprint', 'points']) {
			expect(projectTabOf({ [key]: '1' }, all)).toBe('tasks');
		}
		// `closed` là của thẻ Đợt, không phải thanh lọc.
		expect(projectTabOf({ closed: '1' }, all)).toBe('phases');
		// Đã có tab thì theo tab.
		expect(projectTabOf({ tab: 'sprints', task: 'CMS-3' }, all)).toBe('sprints');
	});
	it('khoá thanh lọc lấy đúng từ useTaskFilters', () => {
		for (const key of TASK_FILTER_KEYS) expect(PROJECT_TASKS_QUERY_KEYS).toContain(key);
	});
	it('thẻ Đợt khi dự án chưa bật đợt, Cài đặt khi không quản lý được thì về Giai đoạn (hay Việc nếu có khung việc)', () => {
		expect(projectTabOf({ tab: 'sprints' }, { useSprints: false, canSettings: true })).toBe('phases');
		expect(projectTabOf({ tab: 'settings' }, { useSprints: true, canSettings: false })).toBe('phases');
		expect(projectTabOf({ tab: 'sprints', task: 'CMS-3' }, { useSprints: false, canSettings: true })).toBe('tasks');
		expect(projectTabOf({ tab: 'sprints' }, all)).toBe('sprints');
		expect(projectTabOf({ tab: 'settings' }, all)).toBe('settings');
	});
	it('middleware: thiếu tab mà có khung việc, thanh lọc thì ghi tab=tasks; tab=phases cũ bỏ đi', () => {
		expect(normalizeProjectQuery({ task: 'CMS-3' })).toEqual({ task: 'CMS-3', tab: 'tasks' });
		expect(normalizeProjectQuery({ mode: 'list', taskGroup: '4' })).toEqual({ mode: 'list', taskGroup: '4', tab: 'tasks' });
		expect(normalizeProjectQuery({ tab: 'phases' })).toEqual({});
		expect(normalizeProjectQuery({ tab: 'phases', task: 'CMS-3' })).toEqual({ task: 'CMS-3', tab: 'tasks' });
	});
	it('middleware: đã đúng thì để nguyên', () => {
		expect(normalizeProjectQuery({})).toBeNull();
		expect(normalizeProjectQuery({ closed: '1' })).toBeNull();
		expect(normalizeProjectQuery({ tab: 'tasks', task: 'CMS-3' })).toBeNull();
		expect(normalizeProjectQuery({ tab: 'sprints', task: 'CMS-3' })).toBeNull();
		expect(normalizeProjectQuery({ tab: 'overview' })).toBeNull();
	});
});

describe('Thẻ Hoạt động trên đường dẫn (`activity`, bridge 22.1)', () => {
	it('all, history giữ nguyên; thiếu, lạ hay comments là Bình luận', () => {
		expect(activityTabOf('history')).toBe('history');
		expect(activityTabOf('all')).toBe('all');
		expect(activityTabOf(['history', 'all'])).toBe('history');
		expect(activityTabOf(undefined)).toBe('comments');
		expect(activityTabOf('comments')).toBe('comments');
		expect(activityTabOf('xyz')).toBe('comments');
	});
	it('Bình luận là mặc định nên không ghi lên đường dẫn', () => {
		expect(activityQueryValue('comments')).toBeUndefined();
		expect(activityQueryValue('history')).toBe('history');
		expect(activityQueryValue('all')).toBe('all');
	});
});

describe('Danh sách cây trang dự án (bridge 36.5)', () => {
	it('% xong của nhóm theo việc cấp trên, bỏ việc đã huỷ', () => {
		expect(taskGroupProgress([{ status: 'DONE' }, { status: 'TODO' }, { status: 'IN_PROGRESS' }, { status: 'CANCELLED' }])).toEqual({ done: 1, total: 3, percent: 33 });
		expect(taskGroupProgress([{ status: 'DONE' }, { status: 'DONE' }])).toEqual({ done: 2, total: 2, percent: 100 });
		expect(taskGroupProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
		expect(taskGroupProgress([{ status: 'CANCELLED' }])).toEqual({ done: 0, total: 0, percent: 0 });
	});

	it('bản lưu bộ lọc cũ: trang dự án (mặc định nhóm theo giai đoạn) bỏ cách nhóm của bản 2, màn khác giữ', () => {
		expect(dropSavedGroup(2, 'taskGroup')).toBe(true);
		expect(dropSavedGroup(2, 'none')).toBe(false);
		expect(dropSavedGroup(3, 'taskGroup')).toBe(false);
		expect(dropSavedGroup(undefined, 'none')).toBe(true);
		expect(dropSavedGroup(1, 'none')).toBe(true);
	});
});

describe('Công việc gộp Dự án: dọn khoá nhớ chỗ cũ của bản đầu', () => {
	function fakeStore(keys: string[]) {
		const data = new Map(keys.map(k => [k, '1']));
		return {
			get length() {
				return data.size;
			},
			key: (i: number) => [...data.keys()][i] ?? null,
			removeItem: (k: string) => void data.delete(k),
			keys: () => [...data.keys()],
		};
	}

	it('xoá mọi khoá tasks-last-place:*, giữ khoá khác', () => {
		const store = fakeStore(['tasks-last-place:OGO:1', 'tasks-last-place:STH:1', 'tasks-filters:project:2', 'tour-seen']);
		clearLegacyTaskLastPlace(store);
		expect(store.keys()).toEqual(['tasks-filters:project:2', 'tour-seen']);
	});

	it('kho bị chặn hay không có thì không lỗi', () => {
		expect(() => clearLegacyTaskLastPlace(null)).not.toThrow();
		expect(() =>
			clearLegacyTaskLastPlace({
				get length(): number {
					throw new Error('SecurityError');
				},
				key: () => null,
				removeItem: () => undefined,
			}),
		).not.toThrow();
	});
});
