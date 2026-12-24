import type { TaskEvent, TaskJiraCreatedInfo, TaskJiraIssueLink } from '~/types/tasks.types';
import { safeLinkHref } from '~/utils/tasks.utils';

/**
 * Dòng "tạo việc" của việc nhập từ Jira trong thẻ Lịch sử (bridge 37.2): "X tạo việc · nhập từ Jira CMS-40", kèm các dòng phụ
 * (loại issue, nhãn, giờ đã ghi, liên kết, điểm gốc, tiêu đề đầy đủ, mô tả đã cắt). Payload là chữ thô của Jira: hàm ở đây chỉ
 * trả chữ, giao diện hiện bằng nội suy; link chỉ nhận http, https. Trường trống, null hay sai kiểu thì bỏ dòng, không lỗi.
 */

export interface JiraSource {
	key: string;
	/** Link issue gốc; null với việc nhập trước 23/12/2026 (không có `payload.jira`) hay link không phải http(s). */
	href: string | null;
}

export interface JiraHistoryLink {
	phrase: string;
	key: string;
	href: string | null;
	summary: string | null;
}

export type JiraHistoryLine =
	| { id: string; label: string | null; text: string }
	| { id: 'links'; label: string; links: JiraHistoryLink[] };

export const JIRA_DESCRIPTION_CUT_NOTE = 'Mô tả quá dài nên đã cắt bớt, bản đầy đủ xem trên Jira.';

function text(v: unknown): string | null {
	return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === 'object' && !Array.isArray(v);
}

function jiraInfo(e: TaskEvent): Partial<TaskJiraCreatedInfo> | null {
	const jira = e.payload?.jira;
	return isRecord(jira) ? (jira as Partial<TaskJiraCreatedInfo>) : null;
}

/** Dòng `CREATED` của việc nhập từ Jira: mã issue và link (nếu có). Không phải thì null. */
export function jiraSourceOf(e: TaskEvent): JiraSource | null {
	const p = e.payload;
	if (e.type !== 'CREATED' || !p || p.source !== 'jira') return null;
	const key = text(p.jiraKey);
	if (!key) return null;
	return { key, href: safeLinkHref(text(jiraInfo(e)?.url)) };
}

function issueLinks(raw: unknown): JiraHistoryLink[] {
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((l: unknown) => {
		if (!isRecord(l)) return [];
		const link = l as Partial<TaskJiraIssueLink>;
		const key = text(link.key);
		if (!key) return [];
		return [{ phrase: text(link.phrase) ?? '', key, href: safeLinkHref(text(link.url)), summary: text(link.summary) }];
	});
}

/** Các dòng phụ dưới câu "tạo việc · nhập từ Jira …"; việc nhập cũ không có `payload.jira` thì rỗng. */
export function jiraHistoryLines(e: TaskEvent): JiraHistoryLine[] {
	if (!jiraSourceOf(e)) return [];
	const jira = jiraInfo(e);
	if (!jira) return [];
	const lines: JiraHistoryLine[] = [];
	const type = text(jira.type);
	if (type) lines.push({ id: 'type', label: 'Loại issue', text: type });
	const labels = Array.isArray(jira.labels) ? jira.labels.map(text).filter((l): l is string => !!l) : [];
	if (labels.length) lines.push({ id: 'labels', label: 'Nhãn', text: labels.join(', ') });
	const spent = text(jira.timeSpentText);
	if (spent) lines.push({ id: 'timeSpent', label: 'Đã ghi', text: spent });
	const links = issueLinks(jira.links);
	if (links.length) lines.push({ id: 'links', label: 'Liên kết', links });
	else if (typeof jira.linkCount === 'number' && jira.linkCount > 0) {
		// Bản xuất chỉ có số liên kết, không có từng mục (bridge 37.2).
		lines.push({ id: 'linkCount', label: 'Liên kết', text: `${jira.linkCount} issue khác` });
	}
	if (typeof jira.originalPoints === 'number') lines.push({ id: 'originalPoints', label: 'Điểm gốc trên Jira', text: String(jira.originalPoints) });
	const fullTitle = text(jira.fullTitle);
	if (fullTitle) lines.push({ id: 'fullTitle', label: 'Tiêu đề đầy đủ', text: fullTitle });
	if (jira.descriptionCut === true) lines.push({ id: 'descriptionCut', label: null, text: JIRA_DESCRIPTION_CUT_NOTE });
	return lines;
}
