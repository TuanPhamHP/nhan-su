/**
 * ============================================================
 * Test suite: Nhắn tin lô 1A, hàm thuần (`app/utils/chat.utils.ts`)
 * ============================================================
 *
 * Vì sao cần: màn Nhắn tin nhận cùng một tin từ nhiều đường (response của lần gửi, socket `message.created`, đồng bộ
 * `afterSeq` khi nối lại, cuộn lên `beforeSeq`). Gộp sai một chỗ là ra hai bong bóng, mất tin, hay số chưa đọc cộng hai
 * lần. Các hàm ở đây quyết định những thứ đó, nên kiểm từng trường hợp ở mức hàm thuần.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type { ChatConversationItem, ChatMessage, ChatMessageView } from '~/types/chat.types';
import {
	applyIncomingMessage,
	canSendBody,
	chatShortName,
	conversationPreview,
	conversationTitle,
	formatChatClock,
	formatChatDayLabel,
	formatChatListTime,
	groupMessages,
	markConversationRead,
	maxServerSeq,
	mergeMessages,
	messageText,
	minServerSeq,
	newClientMessageId,
	readOnlyNotice,
	resolveLocalMessage,
	sortConversations,
	typingLabel,
	unreadBadge,
	upsertConversations,
} from '~/utils/chat.utils';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };

function msg(seq: number, sender = LAN, over: Partial<ChatMessage> = {}): ChatMessage {
	return {
		id: 100 + seq,
		conversationId: 1,
		seq,
		kind: 'TEXT',
		sender,
		body: `tin ${seq}`,
		mentionIds: [],
		preview: `tin ${seq}`,
		system: null,
		sentVia: 'APP',
		editedAt: null,
		recalled: false,
		erased: false,
		pinnedAt: null,
		createdAt: `2026-12-24T08:${String(seq).padStart(2, '0')}:00.000Z`,
		...over,
	};
}

function local(clientMessageId: string, body: string, state: 'sending' | 'failed' = 'sending'): ChatMessageView {
	return { ...msg(0), id: -1, seq: Number.MAX_SAFE_INTEGER, body, preview: body, clientMessageId, localState: state };
}

function conv(id: number, over: Partial<ChatConversationItem> = {}): ChatConversationItem {
	return {
		id,
		type: 'DIRECT',
		title: null,
		avatarUrl: null,
		other: { id: 3, fullName: 'Nguyễn Hữu Bình', avatarUrl: null, status: 'ACTIVE' },
		lastMessage: {
			id: 100 + id,
			seq: 3,
			kind: 'TEXT',
			preview: 'xin chào',
			senderId: 3,
			senderName: 'Nguyễn Hữu Bình',
			createdAt: `2026-12-24T0${id}:00:00.000Z`,
		},
		unreadCount: 0,
		mentionedMe: false,
		mutedUntil: null,
		pinnedAt: null,
		myRole: 'MEMBER',
		memberCount: 2,
		readOnly: false,
		readOnlyReason: null,
		lastSeq: 3,
		lastReadSeq: 3,
		...over,
	};
}

describe('mergeMessages — gộp tin không bao giờ ra hai bong bóng', () => {
	it('xếp theo seq tăng dần, bỏ trùng theo id', () => {
		const list = mergeMessages([], [msg(3), msg(1), msg(2)]);
		expect(list.map(m => m.seq)).toEqual([1, 2, 3]);
		const again = mergeMessages(list, [msg(2), msg(3), msg(4)]);
		expect(again.map(m => m.seq)).toEqual([1, 2, 3, 4]);
	});

	it('tin tạm luôn đứng cuối, theo thứ tự gõ', () => {
		const list = mergeMessages([local('a', 'một'), local('b', 'hai')], [msg(5), msg(4)]);
		expect(list.map(m => m.clientMessageId ?? m.seq)).toEqual([4, 5, 'a', 'b']);
	});

	it('cuộn lên (beforeSeq) chèn tin cũ lên đầu, giữ tin đang có', () => {
		const list = mergeMessages(mergeMessages([], [msg(51), msg(52)]), [msg(49), msg(50)]);
		expect(list.map(m => m.seq)).toEqual([49, 50, 51, 52]);
	});
});

describe('resolveLocalMessage — response của lần gửi', () => {
	it('thay tin tạm bằng tin thật', () => {
		const list = resolveLocalMessage([msg(1), local('x', 'chào')], 'x', msg(2, LAN, { body: 'chào' }));
		expect(list).toHaveLength(2);
		expect(list[1]?.id).toBe(102);
		expect(list[1]?.localState).toBeUndefined();
	});

	it('[EDGE] tin thật đã về trước qua socket: vẫn chỉ một bong bóng', () => {
		const withSocket = mergeMessages([msg(1), local('x', 'chào')], [msg(2, LAN, { body: 'chào' })]);
		const list = resolveLocalMessage(withSocket, 'x', msg(2, LAN, { body: 'chào' }));
		expect(list.map(m => m.id)).toEqual([101, 102]);
	});

	it('[EDGE] gửi lại cùng mã nhận 200 tin cũ: vẫn một tin', () => {
		const once = resolveLocalMessage([local('x', 'chào', 'failed')], 'x', msg(7));
		const twice = resolveLocalMessage(once, 'x', msg(7));
		expect(twice).toHaveLength(1);
	});
});

describe('maxServerSeq / minServerSeq', () => {
	it('bỏ qua tin tạm', () => {
		const list = mergeMessages([local('a', 'x')], [msg(4), msg(9)]);
		expect(maxServerSeq(list)).toBe(9);
		expect(minServerSeq(list)).toBe(4);
	});

	it('[EDGE] chưa có tin', () => {
		expect(maxServerSeq([])).toBe(0);
		expect(minServerSeq([local('a', 'x')])).toBeNull();
	});
});

describe('groupMessages — ghép tin theo người gửi', () => {
	const now = new Date('2026-12-24T10:00:00.000Z');

	it('tin liền nhau của một người chung một khối, đổi người thì khối mới', () => {
		const items = groupMessages(mergeMessages([], [msg(1), msg(2), msg(3, BINH), msg(4)]), LAN.id, now);
		const groups = items.filter(i => i.type === 'group');
		expect(groups).toHaveLength(3);
		expect(groups[0]?.type === 'group' && groups[0].messages.map(m => m.seq)).toEqual([1, 2]);
		expect(groups[0]?.type === 'group' && groups[0].mine).toBe(true);
		expect(groups[1]?.type === 'group' && groups[1].mine).toBe(false);
	});

	it('cách nhau quá 5 phút thì tách khối', () => {
		const items = groupMessages(
			mergeMessages([], [msg(1), msg(2, LAN, { createdAt: '2026-12-24T08:20:00.000Z' })]),
			LAN.id,
			now,
		);
		expect(items.filter(i => i.type === 'group')).toHaveLength(2);
	});

	it('chèn vạch ngày, tin hệ thống đứng riêng', () => {
		const items = groupMessages(
			mergeMessages(
				[],
				[
					msg(1, LAN, { createdAt: '2026-12-23T03:00:00.000Z' }),
					msg(2, LAN, { kind: 'SYSTEM', sender: null, body: null, preview: 'Lan đã tạo nhóm' }),
					msg(3),
				],
			),
			LAN.id,
			now,
		);
		expect(items.map(i => i.type)).toEqual(['day', 'group', 'day', 'system', 'group']);
		expect(items[0]?.type === 'day' && items[0].label).toBe('Hôm qua');
		expect(items[2]?.type === 'day' && items[2].label).toBe('Hôm nay');
	});

	it('[EDGE] khoá của tin tạm ổn định theo clientMessageId', () => {
		const items = groupMessages([local('abc', 'x')], LAN.id, now);
		expect(items[1]?.key).toBe('g-c-abc');
	});
});

describe('applyIncomingMessage — tin mới qua socket vào danh sách', () => {
	const list = [conv(1), conv(2), conv(3)];

	it('cuộc có tin mới nhảy lên đầu, chưa đọc +1, tổng +1', () => {
		const res = applyIncomingMessage(
			list,
			{ conversationId: 1, message: msg(4, BINH, { createdAt: '2026-12-24T09:30:00.000Z' }) },
			{ myId: LAN.id, openId: null },
		);
		expect(res.list.map(c => c.id)).toEqual([1, 3, 2]);
		expect(res.list[0]?.unreadCount).toBe(1);
		expect(res.list[0]?.lastMessage?.preview).toBe('tin 4');
		expect(res.unreadDelta).toBe(1);
		expect(res.missing).toBe(false);
	});

	it('tin của chính mình không tính chưa đọc, đẩy lastReadSeq', () => {
		const res = applyIncomingMessage(list, { conversationId: 2, message: msg(4) }, { myId: LAN.id, openId: null });
		expect(res.unreadDelta).toBe(0);
		expect(res.list[0]?.lastReadSeq).toBe(4);
	});

	it('cuộc đang mở và đang xem thì không cộng chưa đọc', () => {
		const res = applyIncomingMessage(list, { conversationId: 2, message: msg(4, BINH) }, { myId: LAN.id, openId: 2 });
		expect(res.unreadDelta).toBe(0);
		expect(res.list.find(c => c.id === 2)?.unreadCount).toBe(0);
	});

	it('[EDGE] cùng tin đến hai lần (socket rồi đồng bộ) chỉ cộng một lần', () => {
		const event = { conversationId: 1, message: msg(4, BINH) };
		const first = applyIncomingMessage(list, event, { myId: LAN.id, openId: null });
		const second = applyIncomingMessage(first.list, event, { myId: LAN.id, openId: null });
		expect(second.unreadDelta).toBe(0);
		expect(second.list.find(c => c.id === 1)?.unreadCount).toBe(1);
	});

	it('[EDGE] cuộc chưa có trong danh sách: báo missing để tải `?ids=`', () => {
		const res = applyIncomingMessage(list, { conversationId: 9, message: msg(1, BINH) }, { myId: LAN.id, openId: null });
		expect(res.missing).toBe(true);
		expect(res.list).toBe(list);
	});

	it('[EDGE] chưa đọc dừng ở 100 (hiện 99+)', () => {
		const res = applyIncomingMessage(
			[conv(1, { unreadCount: 100 })],
			{ conversationId: 1, message: msg(4, BINH) },
			{ myId: LAN.id, openId: null },
		);
		expect(res.list[0]?.unreadCount).toBe(100);
		expect(unreadBadge(100)).toBe('99+');
		expect(unreadBadge(7)).toBe('7');
	});
});

describe('upsertConversations / sortConversations / markConversationRead', () => {
	it('thay dòng cũ, thêm dòng mới, xếp tin mới nhất lên đầu', () => {
		const next = upsertConversations([conv(1), conv(2)], [conv(1, { unreadCount: 5 }), conv(4)]);
		expect(next.map(c => c.id)).toEqual([4, 2, 1]);
		expect(next.find(c => c.id === 1)?.unreadCount).toBe(5);
	});

	it('dòng tạm chưa có tin (vừa mở trò chuyện riêng) đứng đầu', () => {
		expect(sortConversations([conv(1), conv(5, { lastMessage: null })]).map(c => c.id)).toEqual([5, 1]);
	});

	it('đọc hết thì số chưa đọc về 0', () => {
		const read = markConversationRead([conv(1, { unreadCount: 2, lastSeq: 5, lastReadSeq: 3 })], 1, 5);
		expect(read[0]?.unreadCount).toBe(0);
		expect(read[0]?.lastReadSeq).toBe(5);
	});
});

describe('chữ hiện trên giao diện', () => {
	it('tên cuộc, dòng tin cuối', () => {
		expect(conversationTitle(conv(1))).toBe('Nguyễn Hữu Bình');
		expect(conversationTitle(conv(1, { type: 'GROUP', title: 'Dự án CMS', other: null }))).toBe('Dự án CMS');
		expect(conversationPreview(conv(1), LAN.id)).toBe('xin chào');
		const mine = conv(1, { lastMessage: { ...conv(1).lastMessage!, senderId: LAN.id, senderName: LAN.fullName } });
		expect(conversationPreview(mine, LAN.id)).toBe('Bạn: xin chào');
		const group = conv(2, { type: 'GROUP', title: 'Dự án CMS', other: null });
		expect(conversationPreview(group, LAN.id)).toBe('Bình: xin chào');
		expect(conversationPreview(conv(1, { lastMessage: null }), LAN.id)).toBe('Chưa có tin nhắn');
	});

	it('người đã nghỉ: khoá ô soạn kèm câu "… đã nghỉ việc"', () => {
		const c = conv(3, {
			other: { id: 5, fullName: 'Phạm Văn Minh', avatarUrl: null, status: 'INACTIVE' },
			readOnly: true,
			readOnlyReason: 'OTHER_INACTIVE',
		});
		expect(readOnlyNotice(c)).toBe('Phạm Văn Minh đã nghỉ việc');
	});

	it('đang soạn tin', () => {
		expect(chatShortName('Nguyễn Hữu Bình')).toBe('Bình');
		expect(typingLabel(['Bình'])).toBe('Bình đang soạn tin…');
		expect(typingLabel(['Bình', 'Hoa'])).toBe('Bình và Hoa đang soạn tin…');
		expect(typingLabel(['Bình', 'Hoa', 'Lan'])).toBe('Bình và 2 người khác đang soạn tin…');
		expect(typingLabel([])).toBe('');
	});

	it('chữ trong bong bóng: nhắc tên, thu hồi, tin chưa biết hiện', () => {
		expect(messageText(msg(1, LAN, { body: 'Chào @[Nguyễn Hữu Bình](57) nhé' }))).toBe('Chào @Nguyễn Hữu Bình nhé');
		expect(messageText(msg(1, LAN, { recalled: true }))).toBe('Tin nhắn đã được thu hồi');
		expect(messageText(msg(1, LAN, { kind: 'TASK', body: null, preview: 'Đã giao việc' }))).toBe('Đã giao việc');
	});

	it('ô soạn gửi được khi có 1–4000 ký tự sau khi cắt', () => {
		expect(canSendBody('  ')).toBe(false);
		expect(canSendBody(' chào ')).toBe(true);
		expect(canSendBody('a'.repeat(4000))).toBe(true);
		expect(canSendBody('a'.repeat(4001))).toBe(false);
	});

	it('mã tin đúng dạng máy chủ nhận (8–64 ký tự A-Za-z0-9_-), mỗi lần một mã', () => {
		const a = newClientMessageId();
		expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
		expect(newClientMessageId()).not.toBe(a);
	});
});

describe('giờ theo lịch Việt Nam', () => {
	const now = new Date('2026-12-24T10:00:00.000Z'); // 17:00 thứ Năm giờ Việt Nam

	it('giờ trong bong bóng', () => {
		expect(formatChatClock('2026-12-24T01:05:00.000Z')).toBe('08:05');
	});

	it('cột giờ của danh sách', () => {
		expect(formatChatListTime('2026-12-24T01:05:00.000Z', now)).toBe('08:05');
		expect(formatChatListTime('2026-12-23T01:05:00.000Z', now)).toBe('Hôm qua');
		expect(formatChatListTime('2026-12-21T01:05:00.000Z', now)).toBe('T2');
		expect(formatChatListTime('2026-11-02T01:05:00.000Z', now)).toBe('02/11');
		expect(formatChatListTime('2025-11-02T01:05:00.000Z', now)).toBe('02/11/25');
	});

	it('[EDGE] 00:30 giờ Việt Nam là hôm nay dù theo UTC vẫn là ngày hôm trước', () => {
		expect(formatChatListTime('2026-12-23T17:30:00.000Z', now)).toBe('00:30');
		expect(formatChatDayLabel('2026-12-23T17:30:00.000Z', now)).toBe('Hôm nay');
		// 23:30 tối qua giờ Việt Nam thì là hôm qua.
		expect(formatChatListTime('2026-12-23T16:30:00.000Z', now)).toBe('Hôm qua');
	});

	it('vạch ngày xa hơn hôm qua ghi thứ viết tắt và ngày (từ 25/12/2026, mục 23)', () => {
		expect(formatChatDayLabel('2026-12-21T03:00:00.000Z', now)).toBe('T2 21/12/2026');
	});
});
