/**
 * ============================================================
 * Test suite: Nhắn tin, chỉnh theo Zalo (thiết kế `20-chat.md` mục 23)
 * ============================================================
 *
 * Vì sao cần:
 * - Vạch ngày, vạch giờ do `groupMessages` chèn tại máy. Sai mốc 60 phút hay sai múi giờ thì vạch hiện lệch ngày, hay
 *   chen giữa hai tin liền nhau; sai nhãn thì ra "Thứ Hai, …" thay cho "T2 …" như Zalo.
 * - Link "Xem" ở dòng ghim chỉ được có khi máy chủ gửi `messageSeq`: người vào sau không được xem tin cũ thì không có
 *   `messageSeq`, hiện link là bấm vào lỗi.
 * - Bộ chọn người `ChatMemberPicker` dựng danh sách tại máy (`chat-people.utils.ts`): sai lọc thì hiện chính mình, người đã
 *   nghỉ; sai bỏ dấu thì gõ "an" không ra An; sai thứ tự chữ cái thì Đ chen trước D; sai mục gần đây thì lấy cả nhóm hay
 *   người đã nghỉ.
 * - Nút "Gửi ảnh" và ảnh nhóm kiểm file ở máy trước khi gửi.
 * - Mục "Đồng nghiệp" ở màn Nhắn tin đóng, mở được (25/12/2026): sai thứ tự ưu tiên thì đang tìm mà mục vẫn đóng, hay lựa
 *   chọn đã nhớ bị mặc định đè; khoá thiếu mã công ty thì lựa chọn ở công ty này lan sang công ty kia.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type { ChatConversationItem, ChatMessage, ChatMessageView } from '~/types/chat.types';
import type { EmployeeSummary } from '~/types/employee.types';
import {
	CHAT_LETTER_OTHER,
	CHAT_NO_DEPARTMENT,
	CHAT_RECENT_PEOPLE,
	chatLetterGroups,
	chatPeopleOpen,
	chatPeopleOpenKey,
	chatPersonLetter,
	chatPickerDepartments,
	chatPickerHint,
	chatPickerPeople,
	chatRecentPeople,
	filterChatPickerPeople,
	readChatPeopleOpen,
	writeChatPeopleOpen,
} from '~/utils/chat-people.utils';
import {
	chatDaySections,
	checkChatGroupAvatar,
	checkChatImage,
	formatChatDayLabel,
	formatChatTimeMark,
	groupMessages,
	systemJumpSeq,
} from '~/utils/chat.utils';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };

/** Hôm nay là Thứ Sáu 25/12/2026, 10:00 giờ Việt Nam. */
const NOW = new Date('2026-12-25T03:00:00.000Z');

function msg(seq: number, createdAt: string, sender: { id: number; fullName: string } | null = LAN, over: Partial<ChatMessage> = {}): ChatMessageView {
	return {
		id: 100 + seq,
		conversationId: 7,
		seq,
		kind: sender ? 'TEXT' : 'SYSTEM',
		sender,
		body: sender ? `tin ${seq}` : null,
		mentionIds: [],
		preview: `tin ${seq}`,
		system: null,
		sentVia: 'APP',
		editedAt: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt,
		...over,
	};
}

function labels(items: ReturnType<typeof groupMessages>): string[] {
	return items.map(i => {
		if (i.type === 'day') return `day:${i.label}`;
		if (i.type === 'time') return `time:${i.label}`;
		if (i.type === 'system') return `system:${i.message.seq}`;
		return `group:${i.messages.map(m => m.seq).join(',')}`;
	});
}

// ─── Vạch ngày, vạch giờ (chỗ chốt 48) ───────────────────────────────────────

describe('formatChatDayLabel: vạch ngày kiểu Zalo', () => {
	it('"Hôm nay", "Hôm qua", còn lại "T4 23/12/2026"', () => {
		expect(formatChatDayLabel('2026-12-25T01:00:00.000Z', NOW)).toBe('Hôm nay');
		expect(formatChatDayLabel('2026-12-24T08:35:00.000Z', NOW)).toBe('Hôm qua');
		expect(formatChatDayLabel('2026-12-23T08:37:00.000Z', NOW)).toBe('T4 23/12/2026');
		expect(formatChatDayLabel('2026-12-21T03:00:00.000Z', NOW)).toBe('T2 21/12/2026');
		expect(formatChatDayLabel('2026-12-19T03:00:00.000Z', NOW)).toBe('T7 19/12/2026');
	});

	it('Chủ nhật là "CN"; năm khác vẫn ghi đủ năm', () => {
		expect(formatChatDayLabel('2026-12-20T03:00:00.000Z', NOW)).toBe('CN 20/12/2026');
		expect(formatChatDayLabel('2025-12-31T03:00:00.000Z', NOW)).toBe('T4 31/12/2025');
	});

	it('[EDGE] tính theo lịch Việt Nam: 23:30 tối 23/12 giờ Việt Nam vẫn là T4, 00:30 sáng 24/12 là Hôm qua', () => {
		expect(formatChatDayLabel('2026-12-23T16:30:00.000Z', NOW)).toBe('T4 23/12/2026');
		expect(formatChatDayLabel('2026-12-23T17:30:00.000Z', NOW)).toBe('Hôm qua');
	});
});

describe('formatChatTimeMark: vạch giờ', () => {
	it('"15:35 Hôm qua", "10:05 Hôm nay", "15:35 T4 23/12/2026"', () => {
		expect(formatChatTimeMark('2026-12-24T08:35:00.000Z', NOW)).toBe('15:35 Hôm qua');
		expect(formatChatTimeMark('2026-12-25T03:05:00.000Z', NOW)).toBe('10:05 Hôm nay');
		expect(formatChatTimeMark('2026-12-23T08:35:00.000Z', NOW)).toBe('15:35 T4 23/12/2026');
	});
});

describe('groupMessages: vạch giờ khi hai tin cách nhau từ 60 phút', () => {
	it('cuộc Lan–Bình của sandbox: hôm kia 15:37, hôm qua 08:21, hôm qua 15:35', () => {
		const items = groupMessages(
			[
				msg(1, '2026-12-23T08:37:00.000Z', LAN),
				msg(2, '2026-12-24T01:21:00.000Z', BINH),
				msg(3, '2026-12-24T08:35:00.000Z', LAN),
			],
			LAN.id,
			NOW,
		);
		expect(labels(items)).toEqual([
			'day:T4 23/12/2026',
			'group:1',
			'day:Hôm qua',
			'group:2',
			'time:15:35 Hôm qua',
			'group:3',
		]);
	});

	it('cách đúng 60 phút thì có vạch; 59 phút thì không, và cùng người trong 5 phút vẫn chung khối', () => {
		const at60 = groupMessages(
			[msg(1, '2026-12-25T01:00:00.000Z', BINH), msg(2, '2026-12-25T02:00:00.000Z', LAN)],
			LAN.id,
			NOW,
		);
		expect(labels(at60)).toEqual(['day:Hôm nay', 'group:1', 'time:09:00 Hôm nay', 'group:2']);

		const at59 = groupMessages(
			[msg(1, '2026-12-25T01:00:00.000Z', BINH), msg(2, '2026-12-25T01:59:00.000Z', LAN)],
			LAN.id,
			NOW,
		);
		expect(labels(at59)).toEqual(['day:Hôm nay', 'group:1', 'group:2']);

		const close = groupMessages(
			[msg(1, '2026-12-25T01:00:00.000Z'), msg(2, '2026-12-25T01:03:00.000Z')],
			LAN.id,
			NOW,
		);
		expect(labels(close)).toEqual(['day:Hôm nay', 'group:1,2']);
	});

	it('vạch giờ tách khối kể cả khi cùng một người gửi', () => {
		const items = groupMessages(
			[msg(1, '2026-12-25T00:00:00.000Z'), msg(2, '2026-12-25T01:30:00.000Z')],
			LAN.id,
			NOW,
		);
		expect(labels(items)).toEqual(['day:Hôm nay', 'group:1', 'time:08:30 Hôm nay', 'group:2']);
	});

	it('[EDGE] sang ngày mới chỉ có vạch ngày, không thêm vạch giờ', () => {
		const items = groupMessages(
			[msg(1, '2026-12-24T08:00:00.000Z'), msg(2, '2026-12-25T02:00:00.000Z')],
			LAN.id,
			NOW,
		);
		expect(labels(items)).toEqual(['day:Hôm qua', 'group:1', 'day:Hôm nay', 'group:2']);
	});

	it('[EDGE] tin hệ thống cũng tính là tin liền trước', () => {
		const items = groupMessages(
			[
				msg(1, '2026-12-25T00:00:00.000Z'),
				msg(2, '2026-12-25T01:30:00.000Z', null, { preview: 'Lan đã ghim một tin nhắn' }),
				msg(3, '2026-12-25T01:40:00.000Z'),
			],
			LAN.id,
			NOW,
		);
		expect(labels(items)).toEqual(['day:Hôm nay', 'group:1', 'time:08:30 Hôm nay', 'system:2', 'group:3']);
	});

	it('[EDGE] khoá của vạch giờ ổn định theo tin đứng sau', () => {
		const items = groupMessages(
			[msg(1, '2026-12-25T00:00:00.000Z'), msg(2, '2026-12-25T01:30:00.000Z')],
			LAN.id,
			NOW,
		);
		expect(items.find(i => i.type === 'time')?.key).toBe('t-m-102');
	});
});

// ─── Vạch ngày dính khi cuộn (chủ dự án yêu cầu 25/12/2026) ───────────────────

describe('chatDaySections: mỗi ngày một phần, vạch ngày cũ dính, "Hôm nay" không dính', () => {
	it('chia theo vạch ngày; vạch giờ, tin hệ thống nằm trong phần của ngày đó', () => {
		const sections = chatDaySections(
			groupMessages(
				[
					msg(1, '2026-12-23T08:37:00.000Z', LAN),
					msg(2, '2026-12-24T01:21:00.000Z', BINH),
					msg(3, '2026-12-24T08:35:00.000Z', LAN),
					msg(4, '2026-12-25T01:00:00.000Z', null, { preview: 'Lan đã ghim một tin nhắn' }),
					msg(5, '2026-12-25T01:01:00.000Z', BINH),
				],
				LAN.id,
				NOW,
			),
		);
		expect(sections.map(s => [s.label, s.sticky, s.items.map(i => i.type)])).toEqual([
			['T4 23/12/2026', true, ['group']],
			['Hôm qua', true, ['group', 'time', 'group']],
			['Hôm nay', false, ['system', 'group']],
		]);
	});

	it('[EDGE] chưa có tin thì không có phần nào; khoá phần là khoá vạch ngày', () => {
		expect(chatDaySections([])).toEqual([]);
		const [only] = chatDaySections(groupMessages([msg(1, '2026-12-24T01:00:00.000Z')], LAN.id, NOW));
		expect(only?.key).toBe('d-m-101');
	});

	it('[EDGE] khối đứng trước mọi vạch ngày vẫn có phần riêng, không dính', () => {
		const sections = chatDaySections([{ type: 'time', key: 't-1', label: '10:00 Hôm nay' }]);
		expect(sections).toEqual([{ key: 'd-head', label: '', sticky: false, items: [{ type: 'time', key: 't-1', label: '10:00 Hôm nay' }] }]);
	});
});

// ─── Dòng ghim có "Xem" (chỗ chốt 46) ────────────────────────────────────────

describe('systemJumpSeq: link "Xem" ở dòng ghim, bỏ ghim', () => {
	function system(event: string, messageSeq?: number | null): ChatMessage {
		return msg(9, '2026-12-25T02:00:00.000Z', null, {
			preview: 'Trần Thị Lan đã ghim một tin nhắn',
			system: { event, actorName: 'Trần Thị Lan', ...(messageSeq !== undefined ? { messageSeq } : {}) },
		});
	}

	it('ghim và bỏ ghim có messageSeq thì nhảy tới tin đó', () => {
		expect(systemJumpSeq(system('MESSAGE_PINNED', 5))).toBe(5);
		expect(systemJumpSeq(system('MESSAGE_UNPINNED', 5))).toBe(5);
	});

	it('người vào sau không được xem tin cũ: không có messageSeq thì không có link', () => {
		expect(systemJumpSeq(system('MESSAGE_PINNED'))).toBeNull();
		expect(systemJumpSeq(system('MESSAGE_PINNED', null))).toBeNull();
	});

	it('[EDGE] tin hệ thống khác, tin thường thì không có link', () => {
		expect(systemJumpSeq(system('MEMBERS_ADDED', 5))).toBeNull();
		expect(systemJumpSeq(msg(1, '2026-12-25T02:00:00.000Z'))).toBeNull();
		expect(systemJumpSeq(system('MESSAGE_PINNED', 0))).toBeNull();
	});
});

// ─── Kiểm file ở máy (chỗ chốt 50, ảnh nhóm) ─────────────────────────────────

describe('checkChatImage: nút "Gửi ảnh"', () => {
	it('nhận ảnh, chặn file không phải ảnh và chỉ sang nút Đính kèm file', () => {
		expect(checkChatImage({ name: 'loi.png', size: 1000, type: 'image/png' })).toBeNull();
		expect(checkChatImage({ name: 'anh.WEBP', size: 1000 })).toBeNull();
		expect(checkChatImage({ name: 'bao-gia.pdf', size: 1000, type: 'application/pdf' })).toBe(
			'"bao-gia.pdf" không phải ảnh. Bạn gửi file bằng nút Đính kèm file.',
		);
	});

	it('[EDGE] từ 25/12/2026 ảnh (đã thu nhỏ) quá 5 MB bị chặn, không còn mức 20 MB như file', () => {
		expect(checkChatImage({ name: 'to.jpg', size: 21 * 1024 * 1024, type: 'image/jpeg' })).toContain('vượt mức 5 MB mỗi ảnh');
	});
});

describe('checkChatGroupAvatar: ảnh nhóm khi tạo nhóm', () => {
	it('chỉ JPG, PNG, tối đa 2 MB', () => {
		expect(checkChatGroupAvatar({ name: 'nhom.jpg', size: 500_000, type: 'image/jpeg' })).toBeNull();
		expect(checkChatGroupAvatar({ name: 'nhom.png', size: 2 * 1024 * 1024, type: 'image/png' })).toBeNull();
		expect(checkChatGroupAvatar({ name: 'nhom.webp', size: 1000, type: 'image/webp' })).toBe('Ảnh nhóm chỉ nhận JPG hoặc PNG.');
		expect(checkChatGroupAvatar({ name: 'nhom.png', size: 3 * 1024 * 1024, type: 'image/png' })).toBe(
			'Ảnh nhóm nặng 3 MB, vượt mức 2 MB.',
		);
	});

	it('[EDGE] đổi đuôi .png mà nội dung là WebP thì bị chặn theo kiểu file', () => {
		expect(checkChatGroupAvatar({ name: 'nhom.png', size: 1000, type: 'image/webp' })).toBe('Ảnh nhóm chỉ nhận JPG hoặc PNG.');
	});
});

// ─── Bộ chọn người (chỗ chốt 51, mục 23.3) ───────────────────────────────────

const DU_AN = { id: 1, name: 'Phòng Dự án', isActive: true, employeeCount: 4 };
const KINH_DOANH = { id: 2, name: 'Phòng Kinh doanh', isActive: true, employeeCount: 2 };

function emp(id: number, fullName: string, over: Partial<EmployeeSummary> = {}): EmployeeSummary {
	return {
		id,
		employeeCode: `NV${id}`,
		fullName,
		email: `nv${id}@demo.vn`,
		department: DU_AN,
		status: 'ACTIVE',
		terminationDate: null,
		role: 'EMPLOYEE',
		employmentType: 'FULL_TIME',
		position: null,
		avatarUrl: null,
		...over,
	} as EmployeeSummary;
}

/** Như sandbox: Lan, Bình, Hoa, Minh (đã nghỉ) ở Phòng Dự án; Nam, An ở Phòng Kinh doanh; ADMIN không có phòng. */
const DIRECTORY: EmployeeSummary[] = [
	emp(2, 'Trần Thị Lan', { position: { id: 1, name: 'Trưởng phòng' } }),
	emp(3, 'Nguyễn Hữu Bình'),
	emp(4, 'Lê Thu Hoa', { position: { id: 2, name: 'Lập trình viên' } }),
	emp(5, 'Phạm Văn Minh', { status: 'INACTIVE' }),
	emp(6, 'Đỗ Văn Nam', { department: KINH_DOANH }),
	emp(7, 'Vũ Thị An', { department: KINH_DOANH }),
	emp(1, 'Chat Demo Admin', { department: null, employeeCode: 'EMP001' }),
];

describe('chatPickerPeople: người chọn được', () => {
	it('bỏ chính mình và người đã nghỉ, xếp theo tên gọi', () => {
		const people = chatPickerPeople(DIRECTORY, { myId: 2 });
		expect(people.map(p => p.fullName)).toEqual(['Chat Demo Admin', 'Vũ Thị An', 'Nguyễn Hữu Bình', 'Lê Thu Hoa', 'Đỗ Văn Nam']);
	});

	it('dòng phụ "phòng · chức vụ", thiếu phần nào bỏ phần đó, thiếu cả hai thì mã nhân viên', () => {
		expect(chatPickerHint({ department: DU_AN, position: { id: 1, name: 'Trưởng phòng' }, employeeCode: 'NV2' })).toBe(
			'Phòng Dự án · Trưởng phòng',
		);
		expect(chatPickerHint({ department: DU_AN, position: null, employeeCode: 'NV3' })).toBe('Phòng Dự án');
		expect(chatPickerHint({ department: null, position: { id: 1, name: 'Kế toán' }, employeeCode: 'NV8' })).toBe('Kế toán');
		expect(chatPickerHint({ department: null, position: null, employeeCode: 'EMP001' })).toBe('EMP001');
	});
});

describe('chatPickerDepartments: thẻ lọc phòng ban', () => {
	it('chỉ phòng có người chọn được, xếp theo tên; "Chưa có phòng ban" ở cuối', () => {
		const deps = chatPickerDepartments(chatPickerPeople(DIRECTORY, { myId: 2 }));
		expect(deps).toEqual([
			{ id: 1, label: 'Phòng Dự án', count: 2 },
			{ id: 2, label: 'Phòng Kinh doanh', count: 2 },
			{ id: null, label: CHAT_NO_DEPARTMENT, count: 1 },
		]);
	});

	it('[EDGE] phòng chỉ có người đã nghỉ thì không thành thẻ', () => {
		const deps = chatPickerDepartments(
			chatPickerPeople([emp(9, 'Hồ Văn Tú', { status: 'INACTIVE', department: { ...DU_AN, id: 9, name: 'Phòng Cũ' } })], { myId: 2 }),
		);
		expect(deps).toEqual([]);
	});
});

describe('filterChatPickerPeople: tìm và lọc', () => {
	const people = chatPickerPeople(DIRECTORY, { myId: 2 });

	it('gõ "an" không dấu thì ra Vũ Thị An (kèm những tên có chữ "an")', () => {
		const names = filterChatPickerPeople(people, { search: 'an' }).map(p => p.fullName);
		expect(names).toContain('Vũ Thị An');
		expect(names).not.toContain('Lê Thu Hoa');
	});

	it('tìm theo mã nhân viên, không phân biệt hoa thường', () => {
		expect(filterChatPickerPeople(people, { search: 'nv6' }).map(p => p.fullName)).toEqual(['Đỗ Văn Nam']);
		expect(filterChatPickerPeople(people, { search: 'emp001' }).map(p => p.fullName)).toEqual(['Chat Demo Admin']);
	});

	it('lọc Phòng Kinh doanh chỉ còn Nam, An; lọc "Chưa có phòng ban" chỉ còn ADMIN', () => {
		expect(filterChatPickerPeople(people, { department: 2 }).map(p => p.fullName)).toEqual(['Vũ Thị An', 'Đỗ Văn Nam']);
		expect(filterChatPickerPeople(people, { department: null }).map(p => p.fullName)).toEqual(['Chat Demo Admin']);
	});

	it('lọc phòng và tìm cùng lúc', () => {
		expect(filterChatPickerPeople(people, { department: 2, search: 'do van' }).map(p => p.fullName)).toEqual(['Đỗ Văn Nam']);
		expect(filterChatPickerPeople(people, { department: 1, search: 'nam' })).toEqual([]);
	});

	it('[EDGE] "Tất cả" và chữ tìm toàn khoảng trắng thì giữ nguyên danh sách', () => {
		expect(filterChatPickerPeople(people, { department: 'all', search: '   ' })).toHaveLength(people.length);
	});
});

describe('chatPersonLetter, chatLetterGroups: chia theo chữ cái đầu của tên gọi', () => {
	it('lấy chữ đầu của tên gọi, bỏ dấu thanh và dấu mũ; Đ là chữ riêng', () => {
		expect(chatPersonLetter('Nguyễn Hữu Bình')).toBe('B');
		expect(chatPersonLetter('Trần Văn Ân')).toBe('A');
		expect(chatPersonLetter('Lê Ánh')).toBe('A');
		expect(chatPersonLetter('Phạm Thị Ơn')).toBe('O');
		expect(chatPersonLetter('Hoàng Ưng')).toBe('U');
		expect(chatPersonLetter('Lê Văn Đạt')).toBe('Đ');
		expect(chatPersonLetter('Lê văn đạt')).toBe('Đ');
		expect(chatPersonLetter('Nhân viên 007')).toBe(CHAT_LETTER_OTHER);
	});

	it('chữ xếp theo thứ tự tiếng Việt, Đ sau D, nhóm "#" ở cuối; trong nhóm xếp theo tên gọi', () => {
		const people = chatPickerPeople(
			[
				emp(11, 'Lê Văn Đạt'),
				emp(12, 'Trần Dũng'),
				emp(13, 'Phạm Em'),
				emp(14, 'Nhân viên 007'),
				emp(15, 'Vũ Thị An'),
				emp(16, 'Trần Văn Ân'),
				emp(17, 'Ngô Duy'),
			],
			{ myId: null },
		);
		const groups = chatLetterGroups(people);
		expect(groups.map(g => g.letter)).toEqual(['A', 'D', 'Đ', 'E', CHAT_LETTER_OTHER]);
		expect(groups[0]?.people.map(p => p.fullName)).toEqual(['Vũ Thị An', 'Trần Văn Ân']);
		expect(groups[1]?.people.map(p => p.fullName)).toEqual(['Trần Dũng', 'Ngô Duy']);
	});

	it('[EDGE] danh sách rỗng thì không có nhóm nào', () => {
		expect(chatLetterGroups([])).toEqual([]);
	});
});

describe('chatRecentPeople: mục "Trò chuyện gần đây"', () => {
	const people = chatPickerPeople(DIRECTORY, { myId: 2 });

	function direct(id: number, otherId: number, at: string, over: Partial<ChatConversationItem> = {}): ChatConversationItem {
		const e = DIRECTORY.find(x => x.id === otherId);
		return {
			id,
			type: 'DIRECT',
			title: null,
			avatarUrl: null,
			other: { id: otherId, fullName: e?.fullName ?? '', avatarUrl: null, status: e?.status ?? 'ACTIVE' },
			lastMessage: { id: id * 10, seq: 1, kind: 'TEXT', preview: 'x', senderId: otherId, senderName: e?.fullName ?? '', createdAt: at },
			unreadCount: 0,
			mentionedMe: false,
			mutedUntil: null,
			pinnedAt: null,
			myRole: 'MEMBER',
			memberCount: 2,
			readOnly: false,
			readOnlyReason: null,
			lastSeq: 1,
			lastReadSeq: 1,
			...over,
		};
	}

	it('người kia của trò chuyện riêng có tin mới nhất trước, không tính cuộc ghim lên đầu, bỏ nhóm', () => {
		const list: ChatConversationItem[] = [
			direct(10, 3, '2026-12-20T01:00:00.000Z', { pinnedAt: '2026-12-01T00:00:00.000Z' }),
			{ ...direct(11, 4, '2026-12-25T01:00:00.000Z'), type: 'GROUP', other: null, title: 'Dự án' },
			direct(12, 6, '2026-12-24T01:00:00.000Z'),
			direct(13, 7, '2026-12-22T01:00:00.000Z'),
		];
		expect(chatRecentPeople(list, people).map(p => p.id)).toEqual([6, 7, 3]);
	});

	it('bỏ người đã nghỉ, cuộc chưa có tin; chỗ trống bù bằng cuộc kế tiếp', () => {
		const list: ChatConversationItem[] = [
			direct(10, 5, '2026-12-25T01:00:00.000Z', { readOnly: true, readOnlyReason: 'OTHER_INACTIVE' }),
			direct(11, 4, '2026-12-24T01:00:00.000Z', { lastMessage: null }),
			direct(12, 3, '2026-12-23T01:00:00.000Z'),
		];
		expect(chatRecentPeople(list, people).map(p => p.id)).toEqual([3]);
	});

	it(`tối đa ${CHAT_RECENT_PEOPLE} người, mỗi người một lần`, () => {
		const many: ChatConversationItem[] = [
			direct(20, 3, '2026-12-25T01:00:00.000Z'),
			direct(21, 4, '2026-12-24T01:00:00.000Z'),
			direct(22, 6, '2026-12-23T01:00:00.000Z'),
			direct(23, 3, '2026-12-22T01:00:00.000Z'),
			direct(24, 7, '2026-12-21T01:00:00.000Z'),
			direct(25, 1, '2026-12-20T01:00:00.000Z'),
			direct(26, 4, '2026-12-19T01:00:00.000Z'),
		];
		expect(chatRecentPeople(many, people).map(p => p.id)).toEqual([3, 4, 6, 7, 1]);
		expect(chatRecentPeople(many, people, 2).map(p => p.id)).toEqual([3, 4]);
	});
});

// ─── Mục "Đồng nghiệp" đóng, mở ở màn Nhắn tin (chủ dự án yêu cầu 25/12/2026) ──

describe('chatPeopleOpen: mục "Đồng nghiệp" mở hay đóng', () => {
	it('chưa bấm lần nào: chưa có cuộc thì mở, có cuộc thì đóng', () => {
		expect(chatPeopleOpen({ search: '', remembered: null, hasConversations: false })).toBe(true);
		expect(chatPeopleOpen({ search: '', remembered: null, hasConversations: true })).toBe(false);
	});

	it('đã bấm thì theo lựa chọn đã nhớ, thay cho mặc định', () => {
		expect(chatPeopleOpen({ search: '', remembered: true, hasConversations: true })).toBe(true);
		expect(chatPeopleOpen({ search: '', remembered: false, hasConversations: false })).toBe(false);
	});

	it('đang gõ tìm thì luôn mở, kể cả khi đã chọn đóng; [EDGE] chỉ có khoảng trắng thì không tính là tìm', () => {
		expect(chatPeopleOpen({ search: 'hoa', remembered: false, hasConversations: true })).toBe(true);
		expect(chatPeopleOpen({ search: '   ', remembered: false, hasConversations: false })).toBe(false);
	});
});

describe('chatPeopleOpenKey, readChatPeopleOpen, writeChatPeopleOpen: nhớ lựa chọn', () => {
	function memory(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
		const data = new Map<string, string>();
		return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
	}

	it('khoá theo mã công ty và id người dùng: id nhân viên trùng giữa các công ty', () => {
		expect(chatPeopleOpenKey('cty-ongo', 2)).toBe('chat-people-open:cty-ongo:2');
		expect(chatPeopleOpenKey('cty-sth', 2)).not.toBe(chatPeopleOpenKey('cty-ongo', 2));
		expect(chatPeopleOpenKey(null, undefined)).toBe('chat-people-open::0');
	});

	it('ghi rồi đọc lại đúng lựa chọn; chưa có hay giá trị lạ thì null', () => {
		const store = memory();
		const key = chatPeopleOpenKey('cty-ongo', 2);
		expect(readChatPeopleOpen(store, key)).toBeNull();
		writeChatPeopleOpen(store, key, true);
		expect(readChatPeopleOpen(store, key)).toBe(true);
		writeChatPeopleOpen(store, key, false);
		expect(readChatPeopleOpen(store, key)).toBe(false);
		store.data.set(key, 'mở');
		expect(readChatPeopleOpen(store, key)).toBeNull();
	});

	it('[EDGE] bộ nhớ bị chặn (chế độ riêng tư): đọc ra null, ghi không ném lỗi', () => {
		const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
			getItem: () => {
				throw new Error('SecurityError');
			},
			setItem: () => {
				throw new Error('QuotaExceededError');
			},
		};
		expect(readChatPeopleOpen(blocked, 'k')).toBeNull();
		expect(() => writeChatPeopleOpen(blocked, 'k', true)).not.toThrow();
		expect(readChatPeopleOpen(null, 'k')).toBeNull();
	});
});
