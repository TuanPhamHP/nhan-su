/**
 * Xoá dự án đã nhập từ Jira để nhập lại (bridge tasks mục 35.8, 23/12/2026): so mã xác nhận như máy chủ, dựng link nhập
 * lại, chọn dòng số liệu hiện trong hộp xác nhận, câu "Dự án đã xoá … bởi …".
 */
import { describe, expect, it } from 'vitest';
import type { JiraImportProjectUsage } from '~/types/tasks.types';
import {
	jiraConfirmCodeMatches,
	jiraOutsideDepsText,
	jiraProjectDeletedText,
	jiraReimportUrl,
	jiraUsageAfterText,
	jiraUsageLines,
} from '~/utils/tasks-jira-import.utils';

const usage = (over: Partial<JiraImportProjectUsage> = {}): JiraImportProjectUsage => ({
	project: { id: 7, code: 'CMS', name: 'CMS' },
	importedAt: '2026-12-23T08:00:00.000Z',
	tasks: 153,
	subtasks: 83,
	comments: 48,
	files: 0,
	links: 11,
	recurrences: 0,
	tasksAfter: 0,
	commentsAfter: 0,
	changesAfter: 0,
	outsideDependencies: 0,
	...over,
});

describe('jiraConfirmCodeMatches: ô gõ mã dự án', () => {
	it('khớp khi đúng mã, không phân biệt hoa thường, bỏ khoảng trắng hai đầu', () => {
		expect(jiraConfirmCodeMatches('CMS', 'CMS')).toBe(true);
		expect(jiraConfirmCodeMatches('cms', 'CMS')).toBe(true);
		expect(jiraConfirmCodeMatches('  cMs ', 'CMS')).toBe(true);
	});
	it('sai mã, thiếu chữ, khoảng trắng giữa, ô trống thì không khớp', () => {
		expect(jiraConfirmCodeMatches('CM', 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches('CMSX', 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches('C MS', 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches('', 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches('   ', 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches(null, 'CMS')).toBe(false);
		expect(jiraConfirmCodeMatches('', '')).toBe(false);
		expect(jiraConfirmCodeMatches('CMS', undefined)).toBe(false);
	});
});

describe('jiraReimportUrl: link điền sẵn khi nhập lại', () => {
	it('siteUrl + /jira/software/projects/ + mã, bỏ gạch chéo cuối', () => {
		expect(jiraReimportUrl('https://congty.atlassian.net', 'CMS')).toBe('https://congty.atlassian.net/jira/software/projects/CMS');
		expect(jiraReimportUrl('https://congty.atlassian.net/', 'CMS')).toBe('https://congty.atlassian.net/jira/software/projects/CMS');
		expect(jiraReimportUrl(' https://congty.atlassian.net// ', ' HQ ')).toBe('https://congty.atlassian.net/jira/software/projects/HQ');
	});
});

describe('jiraUsageLines: những gì sẽ mất', () => {
	it('số 0 thì bỏ dòng', () => {
		expect(jiraUsageLines(usage())).toEqual(['153 việc (83 việc con)', '48 bình luận', '11 link']);
		expect(jiraUsageLines(usage({ files: 2, recurrences: 1 }))).toEqual([
			'153 việc (83 việc con)',
			'48 bình luận',
			'2 file',
			'11 link',
			'1 việc định kỳ',
		]);
	});
	it('không có việc con thì không ghi ngoặc; dự án rỗng thì không dòng nào', () => {
		expect(jiraUsageLines(usage({ subtasks: 0 }))[0]).toBe('153 việc');
		expect(jiraUsageLines(usage({ tasks: 0, subtasks: 0, comments: 0, links: 0 }))).toEqual([]);
	});
});

describe('jiraUsageAfterText: khối đỏ thứ làm sau khi nhập', () => {
	it('không có gì làm sau khi nhập thì không hiện', () => {
		expect(jiraUsageAfterText(usage())).toBeNull();
	});
	it('nêu đủ ba số và ngày giờ nhập (giờ Việt Nam)', () => {
		expect(jiraUsageAfterText(usage({ tasksAfter: 3, commentsAfter: 5, changesAfter: 12 }))).toBe(
			'Đã có thay đổi trên HRM sau khi nhập (23/12/2026 15:00): 3 việc tạo thêm, 5 bình luận, 12 thay đổi. Những thứ này cũng mất.',
		);
	});
	it('chỉ nêu phần khác 0', () => {
		expect(jiraUsageAfterText(usage({ changesAfter: 2 }))).toBe(
			'Đã có thay đổi trên HRM sau khi nhập (23/12/2026 15:00): 2 thay đổi. Những thứ này cũng mất.',
		);
	});
});

describe('jiraOutsideDepsText, jiraProjectDeletedText', () => {
	it('phụ thuộc sang dự án khác chỉ hiện khi có', () => {
		expect(jiraOutsideDepsText(usage())).toBeNull();
		expect(jiraOutsideDepsText(usage({ outsideDependencies: 2 }))).toBe('2 phụ thuộc với việc của dự án khác cũng mất.');
	});
	it('câu dự án đã xoá theo giờ Việt Nam', () => {
		expect(jiraProjectDeletedText({ at: '2026-12-23T10:05:00.000Z', byName: 'Nguyễn Văn A' })).toBe('Dự án đã xoá 23/12/2026 17:05 bởi Nguyễn Văn A');
	});
});
