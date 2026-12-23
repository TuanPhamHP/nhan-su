import { describe, expect, it } from 'vitest';
import {
	legacyProjectRedirect,
	myTasksLink,
	parseTaskLastPlace,
	projectTabOf,
	taskLastPlaceKey,
	taskRestoreTarget,
} from '~/utils/task-nav';
import { APP_MODULES } from '~/config/app-modules';

/**
 * Gộp Dự án vào trang Công việc (bridge tasks mục 22.2, 23/12/2026): thanh bên một mục Công việc, hai thẻ Việc của tôi |
 * Dự án, thẻ Việc mặc định trong trang dự án, mở lại chỗ xem lần trước, đường dẫn cũ vẫn mở đúng chỗ.
 */
describe('Công việc gộp Dự án: thanh bên', () => {
	it('phân hệ tsk chỉ còn mục Công việc cho /cong-viec, không còn mục Dự án riêng', () => {
		const tsk = APP_MODULES.find(a => a.code === 'tsk');
		const routes = tsk?.items.map(i => i.route) ?? [];
		expect(routes).toContain('/cong-viec');
		expect(routes).not.toContain('/cong-viec/du-an');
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

describe('Công việc gộp Dự án: mở lại chỗ xem lần trước', () => {
	it('khoá theo công ty rồi theo người: cùng id ở hai công ty là hai khoá', () => {
		expect(taskLastPlaceKey('OGO', 1)).toBe('tasks-last-place:OGO:1');
		expect(taskLastPlaceKey('STH', 1)).not.toBe(taskLastPlaceKey('OGO', 1));
		expect(taskLastPlaceKey(null, 1)).toBe('tasks-last-place:-:1');
	});

	it('chưa nhớ gì, bản lưu hỏng: ở Việc của tôi, Tôi làm', () => {
		expect(taskRestoreTarget(parseTaskLastPlace(null))).toBeNull();
		expect(taskRestoreTarget(parseTaskLastPlace('{hỏng'))).toBeNull();
		expect(taskRestoreTarget(parseTaskLastPlace('"chuỗi"'))).toBeNull();
	});

	it('lần cuối xem dự án: mở lại dự án; lần cuối ở Việc của tôi: mở lại đúng phạm vi', () => {
		const project = parseTaskLastPlace(JSON.stringify({ last: 'project', my: { scope: 'review' }, project: 'cms' }));
		expect(taskRestoreTarget(project)).toEqual({ path: '/cong-viec/du-an/CMS', query: {} });
		const review = parseTaskLastPlace(JSON.stringify({ last: 'my', my: { scope: 'review' }, project: 'CMS' }));
		expect(taskRestoreTarget(review)).toEqual({ path: '/cong-viec', query: { scope: 'review' } });
		const dept = parseTaskLastPlace(JSON.stringify({ last: 'my', my: { scope: 'dept', dept: '7' } }));
		expect(taskRestoreTarget(dept)).toEqual({ path: '/cong-viec', query: { scope: 'dept', dept: '7' } });
		const mine = parseTaskLastPlace(JSON.stringify({ last: 'my', my: { scope: 'my' }, project: 'CMS' }));
		expect(taskRestoreTarget(mine)).toBeNull();
	});

	it('giá trị lạ trong bản lưu bị bỏ: phạm vi lạ về Tôi làm, mã dự án lạ thì không mở dự án', () => {
		const odd = parseTaskLastPlace(JSON.stringify({ last: 'project', my: { scope: 'project' }, project: '../../x' }));
		expect(odd).toEqual({ last: 'my', my: { scope: 'my' } });
		expect(taskRestoreTarget(odd)).toBeNull();
	});

	it('thẻ Việc của tôi luôn kèm scope để không bị mở lại dự án', () => {
		expect(myTasksLink(null)).toEqual({ path: '/cong-viec', query: { scope: 'my' } });
		const place = parseTaskLastPlace(JSON.stringify({ last: 'project', my: { scope: 'assigned' }, project: 'CMS' }));
		expect(myTasksLink(place)).toEqual({ path: '/cong-viec', query: { scope: 'assigned' } });
	});
});
