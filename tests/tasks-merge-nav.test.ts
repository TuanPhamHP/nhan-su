import { describe, expect, it } from 'vitest';
import {
	activityQueryValue,
	activityTabOf,
	clearLegacyTaskLastPlace,
	legacyProjectRedirect,
	projectTabOf,
	taskGroupProgress,
} from '~/utils/task-nav';
import { dropSavedGroup } from '~/composables/useTaskFilters';
import { APP_MODULES } from '~/config/app-modules';

/**
 * Gộp Dự án vào trang Công việc (bridge tasks mục 22.2, 23/12/2026): thanh bên một mục Công việc mở danh sách mọi dự án,
 * hai thẻ Dự án | Việc của tôi, thẻ Việc mặc định trong trang dự án, không tự mở lại dự án xem lần trước, đường dẫn cũ
 * vẫn mở đúng chỗ.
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
	it('scope=project&project=X chuyển sang trang dự án, giữ thanh lọc và khung việc', () => {
		expect(legacyProjectRedirect({ scope: 'project', project: 'cms', mode: 'list', taskGroup: '4', task: 'CMS-12' })).toEqual({
			path: '/cong-viec/du-an/CMS',
			query: { mode: 'list', taskGroup: '4', task: 'CMS-12' },
		});
	});

	it('bỏ tab cũ đi kèm; không phải đường dẫn cũ hay mã dự án lạ thì không chuyển', () => {
		expect(legacyProjectRedirect({ scope: 'project', project: 'HQ2026', tab: 'tasks' })).toEqual({ path: '/cong-viec/du-an/HQ2026', query: {} });
		expect(legacyProjectRedirect({ scope: 'project' })).toBeNull();
		expect(legacyProjectRedirect({ scope: 'project', project: '../x' })).toBeNull();
		expect(legacyProjectRedirect({ scope: 'assigned' })).toBeNull();
		expect(legacyProjectRedirect({})).toBeNull();
	});
});

describe('Công việc gộp Dự án: thẻ của trang dự án', () => {
	const all = { useSprints: true, canSettings: true };
	it('không có tab, tab lạ và tab=tasks cũ đều là thẻ Việc', () => {
		expect(projectTabOf(undefined, all)).toBe('tasks');
		expect(projectTabOf('tasks', all)).toBe('tasks');
		expect(projectTabOf('xyz', all)).toBe('tasks');
		expect(projectTabOf('phases', all)).toBe('phases');
		expect(projectTabOf('overview', all)).toBe('overview');
		expect(projectTabOf('members', all)).toBe('members');
	});
	it('thẻ Đợt khi dự án chưa bật đợt, Cài đặt khi không quản lý được thì về Việc', () => {
		expect(projectTabOf('sprints', { useSprints: false, canSettings: true })).toBe('tasks');
		expect(projectTabOf('settings', { useSprints: true, canSettings: false })).toBe('tasks');
		expect(projectTabOf('sprints', all)).toBe('sprints');
		expect(projectTabOf('settings', all)).toBe('settings');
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
