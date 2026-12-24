import { describe, expect, it } from 'vitest';
import type { TaskJiraImportSummary } from '~/types/tasks.types';
import {
	buildJiraConfirmBody,
	hasJiraMappingGaps,
	initialJiraMapping,
	isJiraImportCancellable,
	isJiraImportRunning,
	jiraConfirmLines,
	jiraImportPercent,
	jiraImportProgressText,
	jiraImportStep,
	jiraMappingGaps,
	jiraMappingGapsText,
	jiraProblemHighlights,
	parseJiraMappingProblems,
} from '~/utils/tasks-jira-import.utils';

const WF = ['Chưa làm', 'Tạm dừng', 'Đang làm', 'Làm lại', 'Chờ test', 'Đang test', 'Chờ phát hành', 'Đã phát hành', 'Hoàn thành', 'Đã huỷ'];

function summary(over: Partial<TaskJiraImportSummary> = {}): TaskJiraImportSummary {
	return {
		projectKey: 'CMS',
		projectName: 'Hệ thống CMS',
		siteUrl: 'https://tencongty.atlassian.net',
		counts: { issues: 163, epics: 10, tasks: 153, subtasks: 83, comments: 48, attachments: 6, sprints: 6, roundedPoints: 37, unassigned: 30 },
		statuses: [
			{ name: 'To Do', jiraCategory: 'new', count: 20, suggested: 'Chưa làm' },
			{ name: 'Ready to test', jiraCategory: 'indeterminate', count: 80, suggested: 'Chờ test' },
			{ name: 'Chờ khách', jiraCategory: null, count: 3, suggested: null },
			// Gợi ý không nằm trong quy trình (quy trình bị sửa) thì phải để trống.
			{ name: 'Lạ', jiraCategory: 'done', count: 1, suggested: 'Không có trạng thái này' },
		],
		people: [
			{ accountId: 'acc-a', displayName: 'Nguyễn Văn A', asAssignee: 20, asReporter: 15, asCommenter: 3, suggestedEmployeeId: 12 },
			{ accountId: 'acc-b', displayName: 'Trần B', asAssignee: 1, asReporter: 0, asCommenter: 0, suggestedEmployeeId: null },
		],
		types: [
			{ name: 'Epic', level: 'EPIC', levelLabel: 'Giai đoạn', count: 10 },
			{ name: 'Bug', level: 'TASK', levelLabel: 'Việc', count: 40 },
			{ name: 'Sub-task', level: 'SUBTASK', levelLabel: 'Việc con', count: 83 },
		],
		groups: [],
		sprints: [],
		warnings: [],
		blockers: [],
		workflow: {
			name: 'Phát triển phần mềm',
			exists: false,
			problem: null,
			statuses: WF.map(name => ({ name, category: 'TODO' as const, categoryLabel: 'Chưa làm' })),
		},
		nextTaskCode: 'CMS-164',
		...over,
	};
}

describe('Nhập từ Jira: bảng ghép ban đầu (bridge mục 35.4)', () => {
	it('điền sẵn gợi ý trạng thái, gợi ý lạ hoặc null để trống', () => {
		const d = initialJiraMapping(summary());
		expect(d.statusMap).toEqual({ 'To Do': 'Chưa làm', 'Ready to test': 'Chờ test', 'Chờ khách': '', 'Lạ': '' });
	});

	it('điền sẵn nhân viên gợi ý, người không gợi ý để trống', () => {
		const d = initialJiraMapping(summary());
		expect(d.people).toEqual({ 'acc-a': 12, 'acc-b': null });
	});

	it('tiền tố chỉ cho loại việc và việc con, không cho Epic; tạm dừng nhắc hạn mặc định bật; tên dự án lấy từ Jira', () => {
		const d = initialJiraMapping(summary());
		expect(Object.keys(d.typePrefixes)).toEqual(['Bug', 'Sub-task']);
		expect(d.pauseReminders).toBe(true);
		expect(d.managerId).toBeNull();
		expect(d.projectName).toBe('Hệ thống CMS');
	});
});

describe('Nhập từ Jira: kiểm đủ ghép', () => {
	it('liệt kê trạng thái, người chưa ghép và thiếu quản lý dự án', () => {
		const s = summary();
		const g = jiraMappingGaps(s, initialJiraMapping(s));
		expect(g.statuses).toEqual(['Chờ khách', 'Lạ']);
		expect(g.people).toEqual(['acc-b']);
		expect(g.managerMissing).toBe(true);
		expect(hasJiraMappingGaps(g)).toBe(true);
		expect(jiraMappingGapsText(g)).toBe('Còn 2 trạng thái chưa ghép, 1 người chưa ghép, chưa chọn quản lý dự án.');
	});

	it('ghép vào tên không có trong quy trình vẫn tính là thiếu', () => {
		const s = summary();
		const d = initialJiraMapping(s);
		d.statusMap['Chờ khách'] = 'Đang lam';
		expect(jiraMappingGaps(s, d).statuses).toContain('Chờ khách');
	});

	it('tiền tố quá 20 ký tự (sau khi bỏ khoảng trắng) là lỗi', () => {
		const s = summary();
		const d = initialJiraMapping(s);
		d.typePrefixes.Bug = '  [12345678901234567890]  ';
		expect(jiraMappingGaps(s, d).prefixes).toEqual(['Bug']);
		d.typePrefixes.Bug = '  [Lỗi]  ';
		expect(jiraMappingGaps(s, d).prefixes).toEqual([]);
	});

	it('đủ ghép thì không còn chỗ thiếu', () => {
		const s = summary();
		const d = initialJiraMapping(s);
		d.statusMap['Chờ khách'] = 'Tạm dừng';
		d.statusMap['Lạ'] = 'Hoàn thành';
		d.people['acc-b'] = 15;
		d.managerId = 12;
		const g = jiraMappingGaps(s, d);
		expect(hasJiraMappingGaps(g)).toBe(false);
		expect(jiraMappingGapsText(g)).toBe('');
	});
});

describe('Nhập từ Jira: body xác nhận', () => {
	it('đủ mọi trạng thái, mọi người; tiền tố trống không gửi, có thì bỏ khoảng trắng; tên trống thì bỏ', () => {
		const s = summary();
		const d = initialJiraMapping(s);
		d.statusMap['Chờ khách'] = 'Tạm dừng';
		d.statusMap['Lạ'] = 'Hoàn thành';
		d.people['acc-b'] = 15;
		d.managerId = 12;
		d.projectName = '   ';
		d.typePrefixes.Bug = ' [Lỗi] ';
		d.typePrefixes['Sub-task'] = '   ';
		d.pauseReminders = false;
		expect(buildJiraConfirmBody(s, d)).toEqual({
			statusMap: { 'To Do': 'Chưa làm', 'Ready to test': 'Chờ test', 'Chờ khách': 'Tạm dừng', 'Lạ': 'Hoàn thành' },
			people: { 'acc-a': 12, 'acc-b': 15 },
			managerId: 12,
			typePrefixes: { Bug: '[Lỗi]' },
			pauseReminders: false,
		});
	});

	it('có tên dự án thì gửi tên đã bỏ khoảng trắng; tiền tố Epic gõ vào cũng không gửi', () => {
		const s = summary();
		const d = initialJiraMapping(s);
		d.managerId = 3;
		d.projectName = '  CMS mới ';
		(d.typePrefixes as Record<string, string>).Epic = '[Không dùng]';
		const body = buildJiraConfirmBody(s, d);
		expect(body.projectName).toBe('CMS mới');
		expect(body.typePrefixes).toBeUndefined();
		expect(body.pauseReminders).toBe(true);
	});
});

describe('Nhập từ Jira: tô đỏ theo details của 400 JIRA_IMPORT_MAPPING_INCOMPLETE', () => {
	it('gộp trạng thái thiếu và trạng thái đích sai; người thiếu và nhân viên không tồn tại; câu quản lý', () => {
		const p = parseJiraMappingProblems({
			missingStatuses: ['To Do'],
			unknownTargets: [{ jiraStatus: 'Done', value: 'Đang lam' }, { jiraStatus: 'To Do', value: 'x' }],
			missingPeople: [{ accountId: 'acc-b', displayName: 'Trần B' }],
			unknownEmployees: [{ accountId: 'acc-c', displayName: 'C', employeeId: 999999 }],
			manager: 'NOT_ACTIVE',
			problems: ['Thiếu ghép trạng thái To Do'],
		});
		const h = jiraProblemHighlights(p);
		expect(h.statuses).toEqual(['To Do', 'Done']);
		expect(h.people).toEqual(['acc-b', 'acc-c']);
		expect(h.manager).toBe('Quản lý dự án phải là người đang làm việc, bạn chọn người khác.');
		expect(h.problems).toEqual(['Thiếu ghép trạng thái To Do']);
	});

	it('details thiếu hay sai kiểu thì coi như rỗng, không ném lỗi', () => {
		const p = parseJiraMappingProblems({ missingStatuses: 'x', manager: 'LẠ', problems: [1, 'câu'] });
		expect(p).toEqual({ missingStatuses: [], unknownTargets: [], missingPeople: [], unknownEmployees: [], manager: null, problems: ['câu'] });
		expect(parseJiraMappingProblems(undefined).problems).toEqual([]);
	});
});

describe('Nhập từ Jira: trạng thái lượt, bước, tiến độ', () => {
	it('đang chạy, huỷ được', () => {
		expect(isJiraImportRunning('FETCHING')).toBe(true);
		expect(isJiraImportRunning('IMPORTING')).toBe(true);
		expect(isJiraImportRunning('READY')).toBe(false);
		expect(isJiraImportCancellable('READY')).toBe(true);
		expect(isJiraImportCancellable('FAILED')).toBe(true);
		expect(isJiraImportCancellable('DONE')).toBe(false);
		expect(isJiraImportCancellable('FETCHING')).toBe(false);
	});

	it('bước theo trạng thái; lỗi sau khi xác nhận là lỗi ở bước ghi', () => {
		expect(jiraImportStep(null)).toBe(0);
		expect(jiraImportStep({ status: 'FETCHING', confirmedBy: null })).toBe(1);
		expect(jiraImportStep({ status: 'READY', confirmedBy: null })).toBe(2);
		expect(jiraImportStep({ status: 'IMPORTING', confirmedBy: { id: 1, fullName: 'A' } })).toBe(3);
		expect(jiraImportStep({ status: 'FAILED', confirmedBy: null })).toBe(1);
		expect(jiraImportStep({ status: 'FAILED', confirmedBy: { id: 1, fullName: 'A' } })).toBe(3);
	});

	it('phần trăm và câu tiến độ; chưa biết tổng thì chỉ đếm', () => {
		expect(jiraImportPercent(40, 163)).toBe(25);
		expect(jiraImportPercent(200, 163)).toBe(100);
		expect(jiraImportPercent(40, null)).toBeNull();
		expect(jiraImportProgressText({ status: 'FETCHING', progress: 40, total: null })).toBe('Đã đọc 40 việc trên Jira');
		expect(jiraImportProgressText({ status: 'FETCHING', progress: 120, total: 163 })).toBe('Đã đọc 120/163 việc trên Jira');
		expect(jiraImportProgressText({ status: 'IMPORTING', progress: 80, total: 153 })).toBe('Đã ghi 80/153 việc');
	});

	it('hộp xác nhận nêu đủ số liệu', () => {
		expect(jiraConfirmLines(summary(), 'Quản Lý A', true)).toEqual([
			'153 việc, trong đó 83 việc con',
			'10 giai đoạn, 6 đợt',
			'48 bình luận',
			'Số hiệu việc tạo mới tiếp theo: CMS-164',
			'Quản lý dự án và người nghiệm thu mọi việc: Quản Lý A',
			'Tạm dừng nhắc hạn ngay sau khi nhập',
		]);
	});
});
