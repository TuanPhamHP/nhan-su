import { differenceInCalendarDays, parseISO } from 'date-fns';
import type { PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';
import type { ChatMember, ChatMessage, ChatMessageView, ChatTaskCard } from '~/types/chat.types';
import type { ModuleEntitlement } from '~/types/entitlement.types';
import type { TaskDetail, TaskStatus } from '~/types/tasks.types';
import { stripMentionTokens } from '~/utils/chat.utils';
import { STATUS_LABELS, shortDate } from '~/utils/tasks.utils';

/**
 * Hàm thuần của Nhắn tin lô 1C (`docs/backend/bridges/chat.md` mục 2.11, 2.12): giao việc trong chat, thẻ việc, xoá tin của
 * người đã nghỉ. Không gọi API, không đụng store, có test ở `tests/chat-lot-1c.test.ts`.
 */

/** Tên việc giao trong chat tối đa 300 ký tự, mô tả ngắn tối đa 2000 (DTO của máy chủ). */
export const CHAT_TASK_TITLE_MAX = 300;
export const CHAT_TASK_DESCRIPTION_MAX = 2000;

/**
 * Công ty có module Công việc đang bật (`GET /v1/me/entitlements`). Khác `useModuleAccess().canWrite`: danh sách chưa nạp
 * hay không có `TASKS` thì coi là KHÔNG có, vì nút Giao việc bấm vào lúc module tắt là 403 ngay.
 */
export function tasksModuleEnabled(modules: Pick<ModuleEntitlement, 'code' | 'state'>[]): boolean {
	return modules.find(m => m.code === 'TASKS')?.state === 'ENABLED';
}

/**
 * Tên việc điền sẵn khi "Giao việc từ tin này": chữ của tin, token nhắc tên thành `@Tên`, xuống dòng và khoảng trắng liền
 * nhau gộp thành một dấu cách (tên việc là một dòng), cắt còn 300 ký tự. Cắt theo ký tự thật, không làm vỡ emoji.
 */
export function taskTitleFromMessage(body: string | null | undefined): string {
	const flat = stripMentionTokens(body ?? '')
		.replace(/\s+/g, ' ')
		.trim();
	const chars = Array.from(flat);
	if (chars.length <= CHAT_TASK_TITLE_MAX) return flat;
	return chars.slice(0, CHAT_TASK_TITLE_MAX).join('').trimEnd();
}

/**
 * Mô tả điền sẵn khi "Giao việc từ tin này" (chủ dự án yêu cầu 25/12/2026, thay cho điền vào tên việc): chữ thuần của tin,
 * token nhắc tên thành `@Tên`, giữ xuống dòng và link, cắt còn 2000 ký tự như máy chủ (tính như `string.length`, không cắt
 * đôi emoji).
 */
export function taskDescriptionFromMessage(body: string | null | undefined): string {
	const text = stripMentionTokens(body ?? '').trim();
	if (text.length <= CHAT_TASK_DESCRIPTION_MAX) return text;
	let out = '';
	for (const ch of text) {
		if (out.length + ch.length > CHAT_TASK_DESCRIPTION_MAX) break;
		out += ch;
	}
	return out.trimEnd();
}

/**
 * Nguồn của một việc giao từ Nhắn tin (`chatOrigin` của `GET /v1/tasks/:id`) để hiện ở ô Nguồn: "Được giao từ Nhắn tin" hay
 * "Tự giao từ Nhắn tin"; người xem ở cuộc đó và thấy tin thì thêm "Nhóm {tên}" hay "Trò chuyện riêng" kèm link tới đúng tin
 * (`/nhan-tin/{id}?seq={messageSeq}`). Việc tạo ở module Công việc (`chatOrigin` null hay chưa có) thì `null`.
 */
export function taskChatOriginInfo(task: Pick<TaskDetail, 'source' | 'chatOrigin'>): { label: string; where: string | null; href: string | null } | null {
	const origin = task.chatOrigin;
	if (!origin) return null;
	const label = task.source === 'SELF' ? 'Tự giao từ Nhắn tin' : 'Được giao từ Nhắn tin';
	if (origin.conversationId == null) return { label, where: null, href: null };
	const where = origin.conversationType === 'GROUP' ? `Nhóm ${origin.conversationTitle ?? ''}`.trim() : 'Trò chuyện riêng';
	const href = origin.messageSeq != null ? `/nhan-tin/${origin.conversationId}?seq=${origin.messageSeq}` : `/nhan-tin/${origin.conversationId}`;
	return { label, where, href };
}

/**
 * Tin này có mục "Giao việc từ tin này" không: công ty có module Công việc, cuộc còn ghi được, tin chữ của một người (không
 * phải tin hệ thống, thẻ việc, tin đang gửi, tin đã thu hồi hay đã xoá).
 */
export function canAssignFromMessage(
	m: Pick<ChatMessageView, 'kind' | 'sender' | 'recalled' | 'erased' | 'localState'>,
	ctx: { tasksEnabled: boolean; readOnly: boolean },
): boolean {
	if (!ctx.tasksEnabled || ctx.readOnly) return false;
	return m.kind === 'TEXT' && !!m.sender && !m.recalled && !m.erased && !m.localState;
}

/** Chữ trạng thái trên thẻ: tên theo quy trình của dự án, không có thì nhãn nhóm ("Đang làm"). */
export function taskCardStatusLabel(card: Pick<ChatTaskCard, 'status' | 'statusName'>): string {
	if (card.statusName) return card.statusName;
	return card.status ? STATUS_LABELS[card.status] : '';
}

const CLOSED: TaskStatus[] = ['DONE', 'CANCELLED'];

/**
 * Thẻ có quá hạn không: có hạn, hạn trước hôm nay (lịch Việt Nam) và việc chưa hoàn thành, chưa huỷ. Thẻ không mang cờ
 * `overdue` như danh sách việc nên tự so ngày; việc đang chờ nghiệm thu vẫn tính như module Công việc chỉ khi chưa báo xong.
 */
export function taskCardOverdue(
	card: Pick<ChatTaskCard, 'dueDate' | 'status' | 'deleted'>,
	today: string,
): boolean {
	if (card.deleted || !card.dueDate || !card.status) return false;
	if (CLOSED.includes(card.status) || card.status === 'IN_REVIEW') return false;
	return card.dueDate < today;
}

/** Chữ hạn trên thẻ: "Hôm nay", "Ngày mai", "Quá 2 ngày", hoặc ngày ("28/12", năm khác "28/12/2027"). */
export function taskCardDueText(card: Pick<ChatTaskCard, 'dueDate' | 'status' | 'deleted'>, today: string): string {
	if (!card.dueDate) return 'Chưa có hạn';
	const days = differenceInCalendarDays(parseISO(card.dueDate), parseISO(today));
	const open = !!card.status && !CLOSED.includes(card.status);
	if (open && !card.deleted) {
		if (taskCardOverdue(card, today)) return `Quá ${-days} ngày`;
		if (days === 0) return 'Hôm nay';
		if (days === 1) return 'Ngày mai';
	}
	return shortDate(card.dueDate, today);
}

/** Trang chi tiết việc theo số hiệu (`/cong-viec/CV-128`). */
export function taskCardHref(card: Pick<ChatTaskCard, 'code'>): string {
	return `/cong-viec/${encodeURIComponent(card.code)}`;
}

/** Id việc của các thẻ đang hiện (bỏ thẻ việc đã xoá, không trùng), mới nhất trước, tối đa 100 (giới hạn của `task-cards`). */
export function taskIdsInView(messages: Pick<ChatMessage, 'kind' | 'task' | 'recalled' | 'erased'>[]): number[] {
	const ids: number[] = [];
	for (let i = messages.length - 1; i >= 0 && ids.length < 100; i -= 1) {
		const m = messages[i];
		if (!m || m.kind !== 'TASK' || !m.task || m.task.deleted || m.recalled || m.erased) continue;
		if (!ids.includes(m.task.id)) ids.push(m.task.id);
	}
	return ids;
}

/**
 * Thay thẻ việc của các tin đang hiện bằng bản mới (`GET task-cards`). Việc không còn trong kết quả thì giữ thẻ cũ: máy
 * chủ chỉ trả thẻ của tin mình thấy được, thiếu một việc chưa chắc là việc đã bị xoá. Tin không đổi giữ nguyên đối tượng.
 */
export function applyTaskCards(list: ChatMessageView[], cards: ChatTaskCard[]): ChatMessageView[] {
	if (!cards.length) return list;
	const byId = new Map(cards.map(c => [c.id, c]));
	return list.map(m => {
		const next = m.kind === 'TASK' && m.task ? byId.get(m.task.id) : undefined;
		return next ? { ...m, task: next } : m;
	});
}

/**
 * Danh sách người làm cho form Giao việc: thành viên cuộc (đang làm) lên trước, rồi tới đồng nghiệp khác trong danh bạ.
 * Mình đứng cuối nhóm thành viên (tự giao cho mình vẫn được). Người đã nghỉ không có trong danh sách.
 */
export function assigneeCandidates(
	members: Pick<ChatMember, 'employee'>[],
	directory: PickablePerson[],
	myId: number | null,
): PickablePerson[] {
	const byId = new Map(directory.map(p => [p.id, p]));
	const out: PickablePerson[] = [];
	const seen = new Set<number>();
	const active = members.filter(m => m.employee.status !== 'INACTIVE');
	const ordered = [...active.filter(m => m.employee.id !== myId), ...active.filter(m => m.employee.id === myId)];
	for (const m of ordered) {
		const known = byId.get(m.employee.id);
		const where = known?.hint ? `Trong cuộc này · ${known.hint}` : 'Trong cuộc này';
		out.push({
			id: m.employee.id,
			fullName: m.employee.fullName,
			hint: m.employee.id === myId ? 'Bạn' : where,
			badge: known?.badge ?? null,
		});
		seen.add(m.employee.id);
	}
	for (const p of directory) {
		if (seen.has(p.id)) continue;
		out.push(p);
		seen.add(p.id);
	}
	return out;
}

/** Gõ lại họ tên để xác nhận xoá tin: không phân biệt hoa thường, bỏ khoảng trắng thừa, vẫn phải đúng dấu. */
export function eraseNameMatches(typed: string, fullName: string): boolean {
	const norm = (s: string) =>
		s
			.normalize('NFC')
			.replace(/\s+/g, ' ')
			.trim()
			.toLocaleLowerCase('vi');
	const want = norm(fullName);
	return want.length > 0 && norm(typed) === want;
}
