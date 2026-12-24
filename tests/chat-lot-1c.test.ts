/**
 * ============================================================
 * Test suite: Nhắn tin lô 1C, hàm thuần (`app/utils/chat-task.utils.ts`)
 * ============================================================
 *
 * Vì sao cần: lô 1C thêm những chỗ sai là người dùng thấy ngay hoặc mất dữ liệu: nút Giao việc hiện khi công ty không có
 * module Công việc thì bấm là 403; tên việc điền sẵn còn token nhắc tên hay vượt 300 ký tự thì máy chủ từ chối; hạn tô đỏ
 * nhầm việc đã xong; gộp thẻ làm mới sai thì thẻ của việc khác bị ghi đè; ô xác nhận họ tên dễ dãi quá thì xoá nhầm người.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type { ChatMember, ChatMessage, ChatMessageView, ChatTaskCard } from '~/types/chat.types';
import {
	CHAT_TASK_TITLE_MAX,
	applyTaskCards,
	assigneeCandidates,
	canAssignFromMessage,
	eraseNameMatches,
	taskCardDueText,
	taskCardHref,
	taskCardOverdue,
	taskCardStatusLabel,
	taskIdsInView,
	taskTitleFromMessage,
	tasksModuleEnabled,
} from '~/utils/chat-task.utils';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };
const TODAY = '2026-12-24';

function card(over: Partial<ChatTaskCard> = {}): ChatTaskCard {
	return {
		id: 812,
		code: 'CV-128',
		title: 'Sửa lỗi đăng nhập',
		status: 'TODO',
		statusName: 'Chưa làm',
		assignee: BINH,
		dueDate: '2026-12-25',
		deleted: false,
		...over,
	};
}

function msg(seq: number, over: Partial<ChatMessage> = {}): ChatMessageView {
	return {
		id: 100 + seq,
		conversationId: 1,
		seq,
		kind: 'TEXT',
		sender: LAN,
		body: `tin ${seq}`,
		mentionIds: [],
		preview: `tin ${seq}`,
		system: null,
		replyTo: null,
		attachments: [],
		reactions: [],
		task: null,
		clientMessageId: null,
		sentVia: 'APP',
		editedAt: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt: '2026-12-24T09:00:00.000Z',
		...over,
	};
}

function taskMsg(seq: number, c: ChatTaskCard): ChatMessageView {
	return msg(seq, { kind: 'TASK', body: null, preview: `[Việc] ${c.title}`, task: c });
}

describe('tasksModuleEnabled — nút Giao việc theo module của công ty', () => {
	it('TASKS bật thì có; DISABLED, READ_ONLY thì không', () => {
		expect(tasksModuleEnabled([{ code: 'TASKS', state: 'ENABLED' }])).toBe(true);
		expect(tasksModuleEnabled([{ code: 'TASKS', state: 'DISABLED' }])).toBe(false);
		expect(tasksModuleEnabled([{ code: 'TASKS', state: 'READ_ONLY' }])).toBe(false);
	});

	it('[EDGE] chưa nạp được danh sách module, hay danh sách thiếu TASKS: coi như không có (khác canWrite)', () => {
		expect(tasksModuleEnabled([])).toBe(false);
		expect(tasksModuleEnabled([{ code: 'CHAT', state: 'ENABLED' }])).toBe(false);
	});
});

describe('taskTitleFromMessage — tên việc điền sẵn từ tin', () => {
	it('bỏ token nhắc tên, gộp xuống dòng thành một dòng', () => {
		expect(taskTitleFromMessage('@[Nguyễn Hữu Bình](3) sửa giúp\nlỗi   đăng nhập ')).toBe('@Nguyễn Hữu Bình sửa giúp lỗi đăng nhập');
	});

	it('cắt còn 300 ký tự', () => {
		const out = taskTitleFromMessage('a'.repeat(400));
		expect(out.length).toBe(CHAT_TASK_TITLE_MAX);
	});

	it('[EDGE] cắt không làm vỡ emoji (đếm theo ký tự thật)', () => {
		const out = taskTitleFromMessage('😀'.repeat(301));
		expect(Array.from(out).length).toBe(300);
		expect(out.endsWith('\uD83D')).toBe(false);
	});

	it('[EDGE] tin chỉ có ảnh (body null): tên trống để người dùng tự gõ', () => {
		expect(taskTitleFromMessage(null)).toBe('');
	});
});

describe('canAssignFromMessage — mục "Giao việc từ tin này"', () => {
	const on = { tasksEnabled: true, readOnly: false };
	it('tin chữ của một người: có', () => {
		expect(canAssignFromMessage(msg(1), on)).toBe(true);
		expect(canAssignFromMessage(msg(1, { sender: BINH }), on)).toBe(true);
	});

	it('không có module Công việc, cuộc chỉ đọc: không', () => {
		expect(canAssignFromMessage(msg(1), { tasksEnabled: false, readOnly: false })).toBe(false);
		expect(canAssignFromMessage(msg(1), { tasksEnabled: true, readOnly: true })).toBe(false);
	});

	it('[EDGE] tin hệ thống, thẻ việc, tin đang gửi, đã thu hồi, đã xoá: không', () => {
		expect(canAssignFromMessage(msg(1, { kind: 'SYSTEM', sender: null }), on)).toBe(false);
		expect(canAssignFromMessage(taskMsg(1, card()), on)).toBe(false);
		expect(canAssignFromMessage({ ...msg(1), localState: 'sending' }, on)).toBe(false);
		expect(canAssignFromMessage(msg(1, { recalled: true }), on)).toBe(false);
		expect(canAssignFromMessage(msg(1, { erased: true }), on)).toBe(false);
	});
});

describe('thẻ việc — trạng thái, hạn, đường dẫn', () => {
	it('chữ trạng thái: tên theo quy trình, không có thì nhãn nhóm', () => {
		expect(taskCardStatusLabel(card({ status: 'IN_PROGRESS', statusName: 'TESTING' }))).toBe('TESTING');
		expect(taskCardStatusLabel(card({ status: 'IN_PROGRESS', statusName: null }))).toBe('Đang làm');
		expect(taskCardStatusLabel(card({ status: null, statusName: null }))).toBe('');
	});

	it('quá hạn: hạn trước hôm nay mà chưa xong', () => {
		expect(taskCardOverdue(card({ dueDate: '2026-12-23' }), TODAY)).toBe(true);
		expect(taskCardDueText(card({ dueDate: '2026-12-22' }), TODAY)).toBe('Quá 2 ngày');
	});

	it('[EDGE] đã hoàn thành, đã huỷ, chờ nghiệm thu, đã xoá, hạn hôm nay: không tô đỏ', () => {
		expect(taskCardOverdue(card({ dueDate: '2026-12-23', status: 'DONE' }), TODAY)).toBe(false);
		expect(taskCardOverdue(card({ dueDate: '2026-12-23', status: 'CANCELLED' }), TODAY)).toBe(false);
		expect(taskCardOverdue(card({ dueDate: '2026-12-23', status: 'IN_REVIEW' }), TODAY)).toBe(false);
		expect(taskCardOverdue(card({ dueDate: '2026-12-23', deleted: true, status: null }), TODAY)).toBe(false);
		expect(taskCardOverdue(card({ dueDate: TODAY }), TODAY)).toBe(false);
	});

	it('chữ hạn: Hôm nay, Ngày mai, ngày; không có hạn thì nói rõ', () => {
		expect(taskCardDueText(card({ dueDate: TODAY }), TODAY)).toBe('Hôm nay');
		expect(taskCardDueText(card({ dueDate: '2026-12-25' }), TODAY)).toBe('Ngày mai');
		expect(taskCardDueText(card({ dueDate: '2026-12-31' }), TODAY)).toBe('31/12');
		expect(taskCardDueText(card({ dueDate: '2027-01-05' }), TODAY)).toBe('05/01/2027');
		expect(taskCardDueText(card({ dueDate: null }), TODAY)).toBe('Chưa có hạn');
		expect(taskCardDueText(card({ dueDate: '2026-12-25', status: 'DONE' }), TODAY)).toBe('25/12');
	});

	it('bấm thẻ mở trang chi tiết theo số hiệu', () => {
		expect(taskCardHref(card())).toBe('/cong-viec/CV-128');
		expect(taskCardHref({ code: 'CMS-7' })).toBe('/cong-viec/CMS-7');
	});
});

describe('taskIdsInView, applyTaskCards — làm mới thẻ sau khi mất kết nối', () => {
	it('id việc của thẻ đang hiện, không trùng, bỏ việc đã xoá và tin đã thu hồi', () => {
		const list = [
			taskMsg(1, card({ id: 1 })),
			msg(2),
			taskMsg(3, card({ id: 2, deleted: true })),
			taskMsg(4, card({ id: 1 })),
			{ ...taskMsg(5, card({ id: 3 })), recalled: true },
			taskMsg(6, card({ id: 4 })),
		];
		expect(taskIdsInView(list)).toEqual([4, 1]);
	});

	it('thay đúng thẻ của việc có trong kết quả, giữ nguyên tin khác', () => {
		const a = taskMsg(1, card({ id: 1, status: 'TODO' }));
		const b = taskMsg(2, card({ id: 2, status: 'TODO' }));
		const t = msg(3);
		const out = applyTaskCards([a, b, t], [card({ id: 1, status: 'IN_PROGRESS', statusName: 'Đang làm' })]);
		expect(out[0]?.task?.status).toBe('IN_PROGRESS');
		expect(out[1]).toBe(b);
		expect(out[2]).toBe(t);
	});

	it('[EDGE] việc vắng mặt trong kết quả không bị coi là đã xoá', () => {
		const a = taskMsg(1, card({ id: 1 }));
		expect(applyTaskCards([a], [card({ id: 99 })])[0]).toBe(a);
		expect(applyTaskCards([a], [])[0]).toBe(a);
	});
});

describe('assigneeCandidates — người làm: thành viên cuộc lên trước', () => {
	const member = (id: number, fullName: string, status = 'ACTIVE'): Pick<ChatMember, 'employee'> => ({
		employee: { id, fullName, avatarUrl: null, status },
	});
	const directory = [
		{ id: 2, fullName: 'Trần Thị Lan', hint: 'Phòng Dự án' },
		{ id: 3, fullName: 'Nguyễn Hữu Bình', hint: 'Phòng Dự án', badge: 'Trưởng phòng Dự án' },
		{ id: 6, fullName: 'Đỗ Văn Nam', hint: 'Phòng Kho' },
	];

	it('thành viên khác trước, mình cuối nhóm thành viên, rồi tới người ngoài cuộc', () => {
		const out = assigneeCandidates([member(2, 'Trần Thị Lan'), member(3, 'Nguyễn Hữu Bình')], directory, 2);
		expect(out.map(p => p.id)).toEqual([3, 2, 6]);
		expect(out[0]).toMatchObject({ hint: 'Trong cuộc này · Phòng Dự án', badge: 'Trưởng phòng Dự án' });
		expect(out[1]?.hint).toBe('Bạn');
		expect(out[2]).toBe(directory[2]);
	});

	it('[EDGE] thành viên đã nghỉ không có; thành viên chưa có trong danh bạ (đang tải) vẫn có', () => {
		const out = assigneeCandidates([member(5, 'Phạm Văn Minh', 'INACTIVE'), member(9, 'Người Mới')], directory, 2);
		expect(out.some(p => p.id === 5)).toBe(false);
		expect(out[0]).toMatchObject({ id: 9, hint: 'Trong cuộc này' });
	});
});

describe('eraseNameMatches — gõ lại họ tên để xác nhận xoá', () => {
	it('đúng họ tên, không phân biệt hoa thường, bỏ khoảng trắng thừa', () => {
		expect(eraseNameMatches('Phạm Văn Minh', 'Phạm Văn Minh')).toBe(true);
		expect(eraseNameMatches('  phạm  văn MINH ', 'Phạm Văn Minh')).toBe(true);
	});

	it('[EDGE] thiếu dấu, thiếu chữ, ô trống: chưa khớp', () => {
		expect(eraseNameMatches('Pham Van Minh', 'Phạm Văn Minh')).toBe(false);
		expect(eraseNameMatches('Minh', 'Phạm Văn Minh')).toBe(false);
		expect(eraseNameMatches('', '')).toBe(false);
	});

	it('[EDGE] chữ dựng sẵn và chữ tổ hợp (bộ gõ khác nhau) coi như một', () => {
		expect(eraseNameMatches('Phạm Văn Minh'.normalize('NFD'), 'Phạm Văn Minh')).toBe(true);
	});
});
