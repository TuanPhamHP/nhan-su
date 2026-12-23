/**
 * Việc nhập từ Jira (bridge tasks mục 37, 23/12/2026): link trong mô tả bấm được và mở tab mới (37.4), thông tin Jira chuyển
 * sang dòng "tạo việc" của thẻ Lịch sử (37.2).
 */
import { describe, expect, it } from 'vitest';
import type { TaskEvent } from '~/types/tasks.types';
import { linkifyHtml, splitBareUrls } from '~/utils/task-linkify';
import { JIRA_DESCRIPTION_CUT_NOTE, jiraHistoryLines, jiraSourceOf } from '~/utils/task-jira-history';

describe('splitBareUrls: nhận diện link trần như BE', () => {
	it('chữ không có link thì giữ nguyên một phần', () => {
		expect(splitBareUrls('không có link')).toEqual([{ text: 'không có link', href: null }]);
		expect(splitBareUrls('')).toEqual([{ text: '', href: null }]);
	});

	it('tách link giữa câu, bỏ dấu câu cuối ra khỏi link', () => {
		expect(splitBareUrls('Xem https://figma.com/file/abc. Xong')).toEqual([
			{ text: 'Xem ', href: null },
			{ text: 'https://figma.com/file/abc', href: 'https://figma.com/file/abc' },
			{ text: '. Xong', href: null },
		]);
		expect(splitBareUrls('a http://x.vn/p?q=1&r=2, b')[1]).toEqual({ text: 'http://x.vn/p?q=1&r=2', href: 'http://x.vn/p?q=1&r=2' });
		expect(splitBareUrls('link: https://x.vn/a!?;:')[1]?.href).toBe('https://x.vn/a');
	});

	it('dừng ở ngoặc, nháy, dấu nhỏ hơn: (https://x.vn/a) không ăn dấu ngoặc đóng', () => {
		expect(splitBareUrls('(https://x.vn/a)')).toEqual([
			{ text: '(', href: null },
			{ text: 'https://x.vn/a', href: 'https://x.vn/a' },
			{ text: ')', href: null },
		]);
		expect(splitBareUrls('"https://x.vn/b"')[1]?.href).toBe('https://x.vn/b');
	});

	it('nhiều link trong một đoạn', () => {
		const parts = splitBareUrls('https://a.vn và https://b.vn/x');
		expect(parts.filter(p => p.href).map(p => p.href)).toEqual(['https://a.vn', 'https://b.vn/x']);
	});

	it('chỉ http, https; chuỗi quá ngắn không phải link', () => {
		expect(splitBareUrls('ftp://x.vn/a javascript:alert(1)').some(p => p.href)).toBe(false);
		expect(splitBareUrls('https://.').some(p => p.href)).toBe(false);
	});

	it('[EDGE] link dài toàn dấu câu ở cuối không làm treo trang (cắt dấu câu tuyến tính)', () => {
		const t0 = Date.now();
		const parts = splitBareUrls(`https://a.vn/x${','.repeat(60_000)}y${','.repeat(60_000)}`);
		expect(Date.now() - t0).toBeLessThan(500);
		expect(parts[0]?.href?.endsWith('y')).toBe(true);
	});
});

describe('linkifyHtml: đổi link trần trên DOM', () => {
	it('link trần trong đoạn văn thành <a> mở tab mới', () => {
		const out = linkifyHtml('<p>Xem https://figma.com/file/abc.</p>');
		const div = document.createElement('div');
		div.innerHTML = out;
		const a = div.querySelector('a');
		expect(a?.getAttribute('href')).toBe('https://figma.com/file/abc');
		expect(a?.getAttribute('target')).toBe('_blank');
		expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
		expect(a?.textContent).toBe('https://figma.com/file/abc');
		expect(div.querySelector('p')?.textContent).toBe('Xem https://figma.com/file/abc.');
	});

	it('không đụng chữ trong a, code, pre', () => {
		const html = '<p><a href="https://x.vn/a">https://x.vn/a</a></p><p><code>https://x.vn/c</code></p><pre><code>https://x.vn/p</code></pre>';
		const div = document.createElement('div');
		div.innerHTML = linkifyHtml(html);
		expect(div.querySelectorAll('a')).toHaveLength(1);
	});

	it('chữ của người dùng không thành thẻ: dựng bằng textContent', () => {
		// Chữ đã lọc có `&lt;img …&gt;` sau link: vẫn là chữ, không thành thẻ img.
		const div = document.createElement('div');
		div.innerHTML = linkifyHtml('<p>https://x.vn/a&lt;img src=x onerror=alert(1)&gt;</p>');
		expect(div.querySelector('img')).toBeNull();
		expect(div.querySelector('a')?.getAttribute('href')).toBe('https://x.vn/a');
		expect(div.textContent).toBe('https://x.vn/a<img src=x onerror=alert(1)>');
	});

	it('không có link thì trả nguyên chuỗi', () => {
		expect(linkifyHtml('<p>chào</p>')).toBe('<p>chào</p>');
		expect(linkifyHtml('')).toBe('');
	});
});

// `sanitizeTaskDescription` (DOMPurify) không kiểm ở đây: DOMPurify không chạy trong happy-dom (trả nguyên chuỗi). Lọc
// `<script>`, `javascript:` cùng link trần đã thử trên trình duyệt thật (smoke kịch bản 4).

const ev = (payload: Record<string, unknown> | null, type: TaskEvent['type'] = 'CREATED'): TaskEvent => ({
	id: 1,
	type,
	typeLabel: 'Tạo việc',
	actor: null,
	fromStatus: null,
	fromStatusLabel: null,
	toStatus: null,
	toStatusLabel: null,
	payload,
	createdAt: '2026-12-23T08:00:00.000Z',
});

const FULL_JIRA = {
	url: 'https://congty.atlassian.net/browse/CMS-40',
	type: 'Sub-task',
	labels: ['giao-dien', 'cms'],
	timeSpent: 9000,
	timeSpentText: '2 giờ 30 phút',
	links: [
		{ phrase: 'chặn', key: 'CMS-41', summary: 'Rà soát module list', url: 'https://congty.atlassian.net/browse/CMS-41' },
		{ phrase: 'liên quan tới', key: 'CMS-7', summary: null, url: 'javascript:alert(1)' },
	],
	linkCount: 2,
	originalPoints: 6,
	fullTitle: 'Tiêu đề rất dài',
	descriptionCut: true,
	attachmentCount: 1,
};

describe('jiraSourceOf: dòng "tạo việc · nhập từ Jira"', () => {
	it('việc nhập mới: mã kèm link issue gốc', () => {
		expect(jiraSourceOf(ev({ source: 'jira', jiraKey: 'CMS-40', jira: FULL_JIRA }))).toEqual({
			key: 'CMS-40',
			href: 'https://congty.atlassian.net/browse/CMS-40',
		});
	});

	it('việc nhập trước 23/12/2026 (không có jira): chỉ mã, không link', () => {
		expect(jiraSourceOf(ev({ source: 'jira', jiraKey: 'CMS-3' }))).toEqual({ key: 'CMS-3', href: null });
	});

	it('link không phải http(s) thì không gắn', () => {
		expect(jiraSourceOf(ev({ source: 'jira', jiraKey: 'CMS-3', jira: { url: 'javascript:alert(1)' } }))?.href).toBeNull();
	});

	it('không phải dòng tạo việc từ Jira thì null', () => {
		expect(jiraSourceOf(ev({ source: 'jira', jiraKey: 'CMS-3' }, 'FIELD_CHANGED'))).toBeNull();
		expect(jiraSourceOf(ev({ jiraKey: 'CMS-3' }))).toBeNull();
		expect(jiraSourceOf(ev({ source: 'jira' }))).toBeNull();
		expect(jiraSourceOf(ev(null))).toBeNull();
	});
});

describe('jiraHistoryLines: các dòng phụ', () => {
	it('đủ trường: loại, nhãn, giờ đã ghi, liên kết, điểm gốc, tiêu đề đầy đủ, mô tả đã cắt', () => {
		const lines = jiraHistoryLines(ev({ source: 'jira', jiraKey: 'CMS-40', jira: FULL_JIRA }));
		expect(lines.map(l => l.id)).toEqual(['type', 'labels', 'timeSpent', 'links', 'originalPoints', 'fullTitle', 'descriptionCut']);
		expect(lines[0]).toEqual({ id: 'type', label: 'Loại issue', text: 'Sub-task' });
		expect(lines[1]).toEqual({ id: 'labels', label: 'Nhãn', text: 'giao-dien, cms' });
		expect(lines[2]).toEqual({ id: 'timeSpent', label: 'Đã ghi', text: '2 giờ 30 phút' });
		expect(lines[3]).toEqual({
			id: 'links',
			label: 'Liên kết',
			links: [
				{ phrase: 'chặn', key: 'CMS-41', href: 'https://congty.atlassian.net/browse/CMS-41', summary: 'Rà soát module list' },
				{ phrase: 'liên quan tới', key: 'CMS-7', href: null, summary: null },
			],
		});
		expect(lines[4]).toEqual({ id: 'originalPoints', label: 'Điểm gốc trên Jira', text: '6' });
		expect(lines[5]).toEqual({ id: 'fullTitle', label: 'Tiêu đề đầy đủ', text: 'Tiêu đề rất dài' });
		expect(lines[6]).toEqual({ id: 'descriptionCut', label: null, text: JIRA_DESCRIPTION_CUT_NOTE });
	});

	it('trường trống, null, rỗng thì bỏ dòng; chỉ còn loại issue', () => {
		const lines = jiraHistoryLines(
			ev({
				source: 'jira',
				jiraKey: 'CMS-5',
				jira: {
					url: 'https://congty.atlassian.net/browse/CMS-5',
					type: 'Story',
					labels: [],
					timeSpent: null,
					timeSpentText: null,
					links: [],
					linkCount: 0,
					originalPoints: null,
					fullTitle: null,
					descriptionCut: false,
					attachmentCount: 0,
				},
			}),
		);
		expect(lines).toEqual([{ id: 'type', label: 'Loại issue', text: 'Story' }]);
	});

	it('bản xuất chỉ có số liên kết (links null): một dòng số', () => {
		const lines = jiraHistoryLines(ev({ source: 'jira', jiraKey: 'CMS-6', jira: { links: null, linkCount: 3 } }));
		expect(lines).toEqual([{ id: 'linkCount', label: 'Liên kết', text: '3 issue khác' }]);
	});

	it('việc nhập cũ, payload hỏng: không có dòng phụ, không lỗi', () => {
		expect(jiraHistoryLines(ev({ source: 'jira', jiraKey: 'CMS-3' }))).toEqual([]);
		expect(jiraHistoryLines(ev({ source: 'jira', jiraKey: 'CMS-3', jira: 'x' }))).toEqual([]);
		expect(
			jiraHistoryLines(ev({ source: 'jira', jiraKey: 'CMS-3', jira: { labels: 'x', links: [1, null, { phrase: 'chặn' }], type: 5 } })),
		).toEqual([]);
	});
});
