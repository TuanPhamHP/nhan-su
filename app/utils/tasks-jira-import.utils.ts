import type {
	ConfirmTaskJiraImportBody,
	JiraImportMappingProblems,
	JiraImportProjectDeleted,
	JiraImportProjectUsage,
	TaskJiraImportListItem,
	TaskJiraImportStatus,
	TaskJiraImportSummary,
} from '~/types/tasks.types';
import { formatVnDateTime } from '~/utils/date';

/**
 * Logic thuần của trang "Nhập từ Jira" (`docs/backend/bridges/tasks.md` mục 35): dựng bảng ghép ban đầu từ gợi ý của máy
 * chủ, kiểm đủ ghép, dựng body xác nhận, đọc `details` của lỗi thiếu ghép, câu tiến độ. Không gọi API, không giữ mã API.
 */

/** Giới hạn của máy chủ (bridge mục 35.2, 35.4). */
export const JIRA_URL_MAX = 500;
export const JIRA_EMAIL_MAX = 200;
export const JIRA_TOKEN_MAX = 2000;
export const JIRA_PREFIX_MAX = 20;
export const JIRA_PROJECT_NAME_MAX = 150;
/** Hỏi lại trạng thái lượt đang đọc, đang ghi khoảng 2 giây một lần. */
export const JIRA_POLL_MS = 2000;
/** Trang tạo mã API trên tài khoản Atlassian. */
export const ATLASSIAN_API_TOKEN_PAGE = 'https://id.atlassian.com/manage-profile/security/api-tokens';

export function isJiraImportRunning(status: TaskJiraImportStatus | null | undefined): boolean {
	return status === 'FETCHING' || status === 'IMPORTING';
}

/** Lượt huỷ được: chờ đối chiếu hoặc đã lỗi (bridge mục 35.2). */
export function isJiraImportCancellable(status: TaskJiraImportStatus | null | undefined): boolean {
	return status === 'READY' || status === 'FAILED';
}

/** Màu nhãn trạng thái lượt nhập; chữ nhãn lấy từ `statusLabel` của máy chủ. */
export const JIRA_IMPORT_STATUS_TONE: Record<TaskJiraImportStatus, string> = {
	FETCHING: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:ring-sky-800',
	READY: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:ring-amber-800',
	IMPORTING: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-900/30 dark:text-brand-300 dark:ring-brand-800',
	DONE: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800',
	FAILED: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:ring-rose-800',
	CANCELLED: 'bg-gray-100 text-gray-600 ring-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700',
};

/** Bốn bước trên đầu trang. */
export const JIRA_IMPORT_STEPS = ['Dán link', 'Đọc từ Jira', 'Đối chiếu', 'Ghi vào hệ thống'] as const;

/**
 * Bước đang đứng (0–3) theo lượt đang mở; chưa mở lượt nào là bước 0. Lượt lỗi sau khi đã xác nhận (có `confirmedBy`)
 * là lỗi ở bước ghi, chưa xác nhận là lỗi ở bước đọc.
 */
export function jiraImportStep(item: Pick<TaskJiraImportListItem, 'status' | 'confirmedBy'> | null | undefined): number {
	if (!item) return 0;
	switch (item.status) {
		case 'FETCHING':
			return 1;
		case 'READY':
		case 'CANCELLED':
			return 2;
		case 'IMPORTING':
		case 'DONE':
			return 3;
		case 'FAILED':
			return item.confirmedBy ? 3 : 1;
	}
}

/** Phần trăm tiến độ; chưa biết tổng thì `null` (thanh chạy vô định). */
export function jiraImportPercent(progress: number, total: number | null | undefined): number | null {
	if (!total || total <= 0) return null;
	return Math.max(0, Math.min(100, Math.round((progress / total) * 100)));
}

/** "Đã đọc 120/163 việc trên Jira", "Đã đọc 40 việc trên Jira" khi Jira chưa báo tổng, "Đã ghi 80/153 việc". */
export function jiraImportProgressText(item: Pick<TaskJiraImportListItem, 'status' | 'progress' | 'total'>): string {
	const of = item.total ? `${item.progress}/${item.total}` : `${item.progress}`;
	if (item.status === 'IMPORTING') return `Đã ghi ${of} việc`;
	return `Đã đọc ${of} việc trên Jira`;
}

// ─── Bảng ghép ────────────────────────────────────────────────────────────────

/** Bảng ghép đang sửa trên màn. Ô chưa chọn là `''` (trạng thái) hoặc `null` (người, quản lý). */
export interface JiraMappingDraft {
	statusMap: Record<string, string>;
	people: Record<string, number | null>;
	managerId: number | null;
	projectName: string;
	typePrefixes: Record<string, string>;
	pauseReminders: boolean;
}

/** Loại issue có ô tiền tố: việc và việc con. Epic thành giai đoạn nên không có. */
export function prefixTypes(summary: Pick<TaskJiraImportSummary, 'types'>) {
	return summary.types.filter(t => t.level !== 'EPIC');
}

/**
 * Bảng ghép ban đầu: điền sẵn gợi ý của máy chủ. Gợi ý trạng thái không nằm trong mười trạng thái đích thì bỏ (để trống,
 * bắt chọn); công tắc tạm dừng nhắc hạn mặc định bật.
 */
export function initialJiraMapping(summary: TaskJiraImportSummary): JiraMappingDraft {
	const targets = new Set(summary.workflow.statuses.map(s => s.name));
	return {
		statusMap: Object.fromEntries(summary.statuses.map(s => [s.name, s.suggested && targets.has(s.suggested) ? s.suggested : ''])),
		people: Object.fromEntries(summary.people.map(p => [p.accountId, p.suggestedEmployeeId ?? null])),
		managerId: null,
		projectName: summary.projectName ?? '',
		typePrefixes: Object.fromEntries(prefixTypes(summary).map(t => [t.name, ''])),
		pauseReminders: true,
	};
}

export interface JiraMappingGaps {
	/** Tên trạng thái Jira chưa ghép hoặc ghép vào tên không có trong quy trình. */
	statuses: string[];
	/** `accountId` người Jira chưa ghép. */
	people: string[];
	managerMissing: boolean;
	/** Loại issue có tiền tố dài quá 20 ký tự. */
	prefixes: string[];
	projectNameTooLong: boolean;
}

export function jiraMappingGaps(summary: TaskJiraImportSummary, draft: JiraMappingDraft): JiraMappingGaps {
	const targets = new Set(summary.workflow.statuses.map(s => s.name));
	return {
		statuses: summary.statuses.filter(s => !targets.has(draft.statusMap[s.name] ?? '')).map(s => s.name),
		people: summary.people.filter(p => !draft.people[p.accountId]).map(p => p.accountId),
		managerMissing: !draft.managerId,
		prefixes: prefixTypes(summary)
			.filter(t => (draft.typePrefixes[t.name] ?? '').trim().length > JIRA_PREFIX_MAX)
			.map(t => t.name),
		projectNameTooLong: draft.projectName.trim().length > JIRA_PROJECT_NAME_MAX,
	};
}

export function hasJiraMappingGaps(g: JiraMappingGaps): boolean {
	return g.statuses.length > 0 || g.people.length > 0 || g.managerMissing || g.prefixes.length > 0 || g.projectNameTooLong;
}

/** Một câu tóm tắt chỗ còn thiếu, cho toast khi bấm xác nhận. */
export function jiraMappingGapsText(g: JiraMappingGaps): string {
	const parts: string[] = [];
	if (g.statuses.length) parts.push(`${g.statuses.length} trạng thái chưa ghép`);
	if (g.people.length) parts.push(`${g.people.length} người chưa ghép`);
	if (g.managerMissing) parts.push('chưa chọn quản lý dự án');
	if (g.prefixes.length) parts.push(`${g.prefixes.length} tiền tố dài quá ${JIRA_PREFIX_MAX} ký tự`);
	if (g.projectNameTooLong) parts.push(`tên dự án dài quá ${JIRA_PROJECT_NAME_MAX} ký tự`);
	return parts.length ? `Còn ${parts.join(', ')}.` : '';
}

/**
 * Body `POST /confirm` (bridge mục 35.4): chỉ trạng thái, người, loại có trong bản đối chiếu; tên dự án trống thì bỏ để
 * máy chủ lấy tên trên Jira; tiền tố trống thì không gửi. Gọi khi đã đủ ghép (`hasJiraMappingGaps` sai).
 */
export function buildJiraConfirmBody(summary: TaskJiraImportSummary, draft: JiraMappingDraft): ConfirmTaskJiraImportBody {
	const typePrefixes: Record<string, string> = {};
	for (const t of prefixTypes(summary)) {
		const p = (draft.typePrefixes[t.name] ?? '').trim();
		if (p) typePrefixes[t.name] = p;
	}
	const projectName = draft.projectName.trim();
	return {
		statusMap: Object.fromEntries(summary.statuses.map(s => [s.name, draft.statusMap[s.name] ?? ''])),
		people: Object.fromEntries(summary.people.map(p => [p.accountId, Number(draft.people[p.accountId])])),
		managerId: Number(draft.managerId),
		...(projectName ? { projectName } : {}),
		...(Object.keys(typePrefixes).length ? { typePrefixes } : {}),
		pauseReminders: draft.pauseReminders,
	};
}

// ─── Lỗi thiếu ghép từ máy chủ ────────────────────────────────────────────────

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/** Đọc `error.details` của 400 `JIRA_IMPORT_MAPPING_INCOMPLETE` một cách an toàn (thiếu trường thì coi như rỗng). */
export function parseJiraMappingProblems(details: Record<string, unknown> | null | undefined): JiraImportMappingProblems {
	const d = details ?? {};
	return {
		missingStatuses: asArray(d.missingStatuses).filter((x): x is string => typeof x === 'string'),
		unknownTargets: asArray(d.unknownTargets)
			.filter(isObj)
			.map(x => ({ jiraStatus: String(x.jiraStatus ?? ''), value: String(x.value ?? '') })),
		missingPeople: asArray(d.missingPeople)
			.filter(isObj)
			.map(x => ({ accountId: String(x.accountId ?? ''), displayName: String(x.displayName ?? '') })),
		unknownEmployees: asArray(d.unknownEmployees)
			.filter(isObj)
			.map(x => ({ accountId: String(x.accountId ?? ''), displayName: String(x.displayName ?? ''), employeeId: Number(x.employeeId) })),
		manager: d.manager === 'NOT_FOUND' || d.manager === 'NOT_ACTIVE' ? d.manager : null,
		problems: asArray(d.problems).filter((x): x is string => typeof x === 'string'),
	};
}

export interface JiraProblemHighlights {
	/** Dòng trạng thái Jira tô đỏ. */
	statuses: string[];
	/** Dòng người Jira tô đỏ (`accountId`). */
	people: string[];
	/** Câu dưới ô quản lý dự án; `null` là ô đó không lỗi. */
	manager: string | null;
	/** Các câu của máy chủ, hiện dưới bảng. */
	problems: string[];
}

export const JIRA_MANAGER_PROBLEM: Record<'NOT_FOUND' | 'NOT_ACTIVE', string> = {
	NOT_FOUND: 'Không tìm thấy nhân viên này, bạn chọn lại quản lý dự án.',
	NOT_ACTIVE: 'Quản lý dự án phải là người đang làm việc, bạn chọn người khác.',
};

/** Chỗ tô đỏ theo `details` của máy chủ. */
export function jiraProblemHighlights(p: JiraImportMappingProblems): JiraProblemHighlights {
	return {
		statuses: [...new Set([...p.missingStatuses, ...p.unknownTargets.map(x => x.jiraStatus)])],
		people: [...new Set([...p.missingPeople.map(x => x.accountId), ...p.unknownEmployees.map(x => x.accountId)])],
		manager: p.manager ? JIRA_MANAGER_PROBLEM[p.manager] : null,
		problems: p.problems,
	};
}

/** Câu số liệu trong hộp xác nhận (bridge mục 35.7 kịch bản 5). */
export function jiraConfirmLines(summary: TaskJiraImportSummary, managerName: string | null, pauseReminders: boolean): string[] {
	const c = summary.counts;
	return [
		`${c.tasks} việc, trong đó ${c.subtasks} việc con`,
		`${c.epics} giai đoạn, ${c.sprints} đợt`,
		`${c.comments} bình luận`,
		`Số hiệu việc tạo mới tiếp theo: ${summary.nextTaskCode}`,
		...(managerName ? [`Quản lý dự án và người nghiệm thu mọi việc: ${managerName}`] : []),
		pauseReminders ? 'Tạm dừng nhắc hạn ngay sau khi nhập' : 'Nhắc hạn việc như bình thường ngay sau khi nhập',
	];
}

// ─── Xoá dự án đã nhập để nhập lại (bridge mục 35.8) ────────────────────────────

/**
 * Ô "Gõ {mã} để xác nhận" khớp mã dự án chưa: bỏ khoảng trắng hai đầu, không phân biệt hoa thường, đúng như máy chủ so
 * `confirmCode`. Ô trống hay mã trống thì không khớp.
 */
export function jiraConfirmCodeMatches(input: string | null | undefined, code: string | null | undefined): boolean {
	const a = (input ?? '').trim().toUpperCase();
	const b = (code ?? '').trim().toUpperCase();
	return !!a && a === b;
}

/**
 * Link điền sẵn ở bước 1 khi nhập lại: `siteUrl` + `/jira/software/projects/` + mã project (một dạng máy chủ nhận, bridge
 * mục 35.2). Link không phải bí mật; email, mã API thì không giữ.
 */
export function jiraReimportUrl(siteUrl: string, projectKey: string): string {
	return `${siteUrl.trim().replace(/\/+$/, '')}/jira/software/projects/${projectKey.trim()}`;
}

/** Danh sách số trong hộp xoá dự án: những gì sẽ mất; số 0 thì bỏ dòng. */
export function jiraUsageLines(u: JiraImportProjectUsage): string[] {
	const lines: string[] = [];
	if (u.tasks) lines.push(u.subtasks ? `${u.tasks} việc (${u.subtasks} việc con)` : `${u.tasks} việc`);
	if (u.comments) lines.push(`${u.comments} bình luận`);
	if (u.files) lines.push(`${u.files} file`);
	if (u.links) lines.push(`${u.links} link`);
	if (u.recurrences) lines.push(`${u.recurrences} việc định kỳ`);
	return lines;
}

/**
 * Câu tô đỏ khi đã có thứ làm trên HRM sau khi nhập (việc tạo thêm, bình luận, dòng lịch sử); chỉ nêu phần khác 0.
 * Không có gì thì `null` (không hiện khối đỏ).
 */
export function jiraUsageAfterText(u: JiraImportProjectUsage): string | null {
	const parts = [
		u.tasksAfter ? `${u.tasksAfter} việc tạo thêm` : '',
		u.commentsAfter ? `${u.commentsAfter} bình luận` : '',
		u.changesAfter ? `${u.changesAfter} thay đổi` : '',
	].filter(Boolean);
	if (!parts.length) return null;
	return `Đã có thay đổi trên HRM sau khi nhập (${formatVnDateTime(u.importedAt)}): ${parts.join(', ')}. Những thứ này cũng mất.`;
}

/** Dòng phụ thuộc sang dự án khác, chỉ khi có. */
export function jiraOutsideDepsText(u: JiraImportProjectUsage): string | null {
	return u.outsideDependencies > 0 ? `${u.outsideDependencies} phụ thuộc với việc của dự án khác cũng mất.` : null;
}

/** "Dự án đã xoá 23/12/2026 17:05 bởi Nguyễn Văn A" thay cho link dự án ở lịch sử, khối trạng thái. */
export function jiraProjectDeletedText(d: Pick<JiraImportProjectDeleted, 'at' | 'byName'>): string {
	return `Dự án đã xoá ${formatVnDateTime(d.at)} bởi ${d.byName}`;
}
