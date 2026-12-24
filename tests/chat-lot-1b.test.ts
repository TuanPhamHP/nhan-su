/**
 * ============================================================
 * Test suite: Nhắn tin lô 1B, hàm thuần
 * (`app/utils/chat.utils.ts`, `chat-mention.utils.ts`, `chat-permissions.utils.ts`)
 * ============================================================
 *
 * Vì sao cần: lô 1B thêm những chỗ sai một ly là người dùng thấy ngay: token nhắc tên chèn sai thì máy chủ không nhận ra
 * người được nhắc; xếp cuộc ghim sai thì cuộc ghim tụt xuống khi có tin mới; gộp cảm xúc theo id sai thì tô nhầm "của
 * mình"; nút theo vai sai thì thành viên thường thấy nút bấm vào là lỗi. Kiểm từng trường hợp ở mức hàm thuần.
 *
 * Ký hiệu: [EDGE] trường hợp biên
 * ============================================================
 */

import { describe, expect, it } from 'vitest';
import type {
	ChatConversationDetail,
	ChatConversationItem,
	ChatMessage,
	ChatMessageView,
	ChatReaction,
} from '~/types/chat.types';
import {
	activeMentionQuery,
	countMentions,
	decodeMentions,
	encodeMentions,
	insertMention,
	mentionSegments,
} from '~/utils/chat-mention.utils';
import {
	canPinMessages,
	groupPermissions,
	memberActions,
	messageActions,
	roleLabel,
	withinEditWindow,
} from '~/utils/chat-permissions.utils';
import {
	applyConversationSettings,
	applyIncomingMessage,
	applyMyReaction,
	applyPinChange,
	applyQuotedChange,
	applyThumbnailUrls,
	applyUpdatedMessage,
	attachmentsPreview,
	checkChatFile,
	countsTowardBadge,
	hasLocalCopy,
	imagesMissingUrl,
	isMuted,
	keepAttachmentUrls,
	markConversationRead,
	mergeMessages,
	messageText,
	muteStatusLabel,
	myReaction,
	reactionChips,
	replyQuote,
	resolveLocalMessage,
	seenInfo,
	sortConversations,
	thumbnailBox,
} from '~/utils/chat.utils';

const LAN = { id: 2, fullName: 'Trần Thị Lan' };
const BINH = { id: 3, fullName: 'Nguyễn Hữu Bình' };
const HOA = { id: 4, fullName: 'Lê Thu Hoa' };
const NOW = new Date('2026-12-24T10:00:00.000Z');

function msg(seq: number, sender: { id: number; fullName: string } | null = LAN, over: Partial<ChatMessage> = {}): ChatMessage {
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
		replyTo: null,
		attachments: [],
		reactions: [],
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

function conv(id: number, over: Partial<ChatConversationItem> = {}): ChatConversationItem {
	return {
		id,
		type: 'GROUP',
		title: `Nhóm ${id}`,
		avatarUrl: null,
		other: null,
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
		memberCount: 3,
		readOnly: false,
		readOnlyReason: null,
		lastSeq: 3,
		lastReadSeq: 3,
		...over,
	};
}

const IMG = { id: 77, kind: 'IMAGE' as const, fileName: 'loi.png', mimeType: 'image/png', size: 81234, width: 1280, height: 720 };

// ─── Nhắc tên ────────────────────────────────────────────────────────────────

describe('activeMentionQuery — đang gõ @ ở đâu', () => {
	it('bắt chữ sau @ ở đầu ô hoặc sau khoảng trắng', () => {
		expect(activeMentionQuery('@bi', 3)).toEqual({ start: 0, query: 'bi' });
		expect(activeMentionQuery('chào @bi', 8)).toEqual({ start: 5, query: 'bi' });
		expect(activeMentionQuery('chào @', 6)).toEqual({ start: 5, query: '' });
	});

	it('[EDGE] không bắt địa chỉ thư, không bắt khi đã gõ khoảng trắng', () => {
		expect(activeMentionQuery('lan@cty.vn', 10)).toBeNull();
		expect(activeMentionQuery('@bi nh', 6)).toBeNull();
		expect(activeMentionQuery('chào', 4)).toBeNull();
	});

	it('[EDGE] con trỏ ở giữa câu: chỉ xét phần trước con trỏ', () => {
		expect(activeMentionQuery('@bi xem giúp', 3)).toEqual({ start: 0, query: 'bi' });
	});
});

describe('insertMention / encodeMentions / decodeMentions — chèn token nhắc tên', () => {
	it('chọn người thì ô hiện @Tên, con trỏ ngay sau dấu cách', () => {
		const r = insertMention('chào @bi xem giúp', 5, 8, { id: 3, name: 'Nguyễn Hữu Bình' });
		expect(r.text).toBe('chào @Nguyễn Hữu Bình xem giúp');
		expect(r.caret).toBe('chào @Nguyễn Hữu Bình '.length);
	});

	it('gửi đi thì @Tên thành @[Tên](id)', () => {
		expect(encodeMentions('@Nguyễn Hữu Bình xem giúp', [{ id: 3, name: 'Nguyễn Hữu Bình' }])).toBe(
			'@[Nguyễn Hữu Bình](3) xem giúp',
		);
	});

	it('[EDGE] tên dài khớp trước tên ngắn, tên dính chữ khác không bị bắt', () => {
		const mentions = [
			{ id: 1, name: 'Lan' },
			{ id: 2, name: 'Lan Anh' },
		];
		expect(encodeMentions('@Lan Anh và @Lan', mentions)).toBe('@[Lan Anh](2) và @[Lan](1)');
		expect(encodeMentions('@Lanh', [{ id: 1, name: 'Lan' }])).toBe('@Lanh');
	});

	it('[EDGE] xoá chữ @Tên trong ô là bỏ nhắc người đó', () => {
		expect(encodeMentions('xem giúp', [{ id: 3, name: 'Bình' }])).toBe('xem giúp');
	});

	it('đem tin ra sửa: token thành @Tên, giữ danh sách người', () => {
		const d = decodeMentions('@[Nguyễn Hữu Bình](3) và @[Lê Thu Hoa](4) xem');
		expect(d.text).toBe('@Nguyễn Hữu Bình và @Lê Thu Hoa xem');
		expect(d.mentions).toEqual([
			{ id: 3, name: 'Nguyễn Hữu Bình' },
			{ id: 4, name: 'Lê Thu Hoa' },
		]);
		expect(encodeMentions(d.text, d.mentions)).toBe('@[Nguyễn Hữu Bình](3) và @[Lê Thu Hoa](4) xem');
	});

	it('đếm người được nhắc (trùng một người tính một)', () => {
		expect(countMentions('@[A](1) @[B](2) @[A](1)')).toBe(2);
	});

	it('cắt đoạn để tô màu tên trong bong bóng', () => {
		expect(mentionSegments('Chào @[Bình](3) nhé')).toEqual([
			{ type: 'text', text: 'Chào ' },
			{ type: 'mention', id: 3, name: 'Bình' },
			{ type: 'text', text: ' nhé' },
		]);
	});
});

// ─── Danh sách: cuộc ghim, tắt thông báo, nhắc tên ───────────────────────────

describe('sortConversations — cuộc ghim đứng đầu', () => {
	it('cuộc ghim lên trước, trong mỗi nhóm tin mới nhất trước', () => {
		const list = sortConversations([
			conv(1, { pinnedAt: '2026-12-20T00:00:00.000Z' }),
			conv(5),
			conv(3, { pinnedAt: '2026-12-21T00:00:00.000Z' }),
			conv(4),
		]);
		expect(list.map(c => c.id)).toEqual([3, 1, 5, 4]);
	});

	it('có tin mới ở cuộc không ghim: cuộc ghim vẫn đứng đầu', () => {
		const list = [conv(1, { pinnedAt: '2026-12-20T00:00:00.000Z' }), conv(2, { pinnedAt: '2026-12-20T00:00:00.000Z' }), conv(3)];
		const res = applyIncomingMessage(
			list,
			{ conversationId: 3, message: msg(9, BINH, { conversationId: 3, createdAt: '2026-12-24T09:59:00.000Z' }) },
			{ myId: LAN.id, openId: null, now: NOW },
		);
		expect(res.list.map(c => c.id)).toEqual([2, 1, 3]);
	});

	it('ghim, bỏ ghim từ cài đặt riêng thì xếp lại ngay', () => {
		const list = [conv(5), conv(4), conv(1)];
		const pinned = applyConversationSettings(list, 1, { mutedUntil: null, pinnedAt: '2026-12-24T09:00:00.000Z' });
		expect(pinned.map(c => c.id)).toEqual([1, 5, 4]);
		const unpinned = applyConversationSettings(pinned, 1, { mutedUntil: null, pinnedAt: null });
		expect(unpinned.map(c => c.id)).toEqual([5, 4, 1]);
	});
});

describe('tắt thông báo, nhắc tên', () => {
	const muted = conv(1, { mutedUntil: '2026-12-24T11:00:00.000Z' });

	it('isMuted theo mốc mutedUntil', () => {
		expect(isMuted(muted, NOW)).toBe(true);
		expect(isMuted(conv(1, { mutedUntil: '2026-12-24T09:00:00.000Z' }), NOW)).toBe(false);
		expect(isMuted(conv(1), NOW)).toBe(false);
	});

	it('cuộc tắt thông báo: tin thường không cộng vào biểu tượng, tin nhắc mình thì cộng', () => {
		expect(countsTowardBadge(muted, { mentionIds: [] }, BINH.id, NOW)).toBe(false);
		expect(countsTowardBadge(muted, { mentionIds: [BINH.id] }, BINH.id, NOW)).toBe(true);
		expect(countsTowardBadge(conv(1), { mentionIds: [] }, BINH.id, NOW)).toBe(true);
	});

	it('tin thường ở cuộc tắt thông báo: dòng vẫn +1 nhưng tổng không cộng', () => {
		const res = applyIncomingMessage([muted], { conversationId: 1, message: msg(4, LAN) }, { myId: BINH.id, openId: null, now: NOW });
		expect(res.list[0]?.unreadCount).toBe(1);
		expect(res.unreadDelta).toBe(0);
		expect(res.list[0]?.mentionedMe).toBe(false);
	});

	it('tin nhắc mình: tổng +1 và dòng có dấu @', () => {
		const res = applyIncomingMessage(
			[muted],
			{ conversationId: 1, message: msg(4, LAN, { mentionIds: [BINH.id] }) },
			{ myId: BINH.id, openId: null, now: NOW },
		);
		expect(res.unreadDelta).toBe(1);
		expect(res.list[0]?.mentionedMe).toBe(true);
	});

	it('đọc hết thì tắt dấu @', () => {
		const read = markConversationRead([conv(1, { mentionedMe: true, unreadCount: 2, lastSeq: 5, lastReadSeq: 3 })], 1, 5);
		expect(read[0]?.mentionedMe).toBe(false);
	});

	it('dòng nhỏ ở khung thông tin', () => {
		expect(muteStatusLabel('9999-12-31T00:00:00.000Z', NOW)).toBe('Đã tắt thông báo đến khi bật lại');
		expect(muteStatusLabel('2026-12-24T11:00:00.000Z', NOW)).toBe('Đã tắt thông báo tới 18:00');
		expect(muteStatusLabel('2026-12-24T20:00:00.000Z', NOW)).toBe('Đã tắt thông báo tới 03:00 ngày 25/12');
		expect(muteStatusLabel(null, NOW)).toBe('');
	});

	it('sửa, thu hồi tin cuối thì dòng tin cuối đổi theo', () => {
		const list = [conv(1, { lastMessage: { ...conv(1).lastMessage!, id: 104 } })];
		const next = applyUpdatedMessage(list, { conversationId: 1, message: msg(4, BINH, { recalled: true, preview: 'Tin nhắn đã được thu hồi' }) });
		expect(next[0]?.lastMessage?.preview).toBe('Tin nhắn đã được thu hồi');
		const other = applyUpdatedMessage(list, { conversationId: 1, message: msg(2, BINH, { preview: 'khác' }) });
		expect(other[0]?.lastMessage?.preview).toBe('xin chào');
	});
});

// ─── Cảm xúc ─────────────────────────────────────────────────────────────────

describe('cảm xúc — gộp theo id của mình', () => {
	const reactions: ChatReaction[] = [
		{ key: 'thumbsup', count: 2, employeeIds: [BINH.id, HOA.id] },
		{ key: 'heart', count: 1, employeeIds: [LAN.id] },
	];

	it('myReaction tìm theo id của mình', () => {
		expect(myReaction(reactions, BINH.id)).toBe('thumbsup');
		expect(myReaction(reactions, 99)).toBeNull();
		expect(myReaction(undefined, BINH.id)).toBeNull();
	});

	it('hàng cảm xúc xếp theo bảng tin, tô khoá của mình', () => {
		const chips = reactionChips(reactions, BINH.id);
		expect(chips.map(c => [c.key, c.count, c.mine])).toEqual([
			['heart', 1, false],
			['thumbsup', 2, true],
		]);
	});

	it('thả mới, đổi, gỡ: mỗi người một cảm xúc mỗi tin', () => {
		const added = applyMyReaction([], BINH.id, 'heart');
		expect(added).toEqual([{ key: 'heart', count: 1, employeeIds: [BINH.id] }]);
		const changed = applyMyReaction(reactions, BINH.id, 'heart');
		expect(changed).toEqual([
			{ key: 'thumbsup', count: 1, employeeIds: [HOA.id] },
			{ key: 'heart', count: 2, employeeIds: [LAN.id, BINH.id] },
		]);
		const removed = applyMyReaction(reactions, BINH.id, null);
		expect(removed).toEqual([
			{ key: 'thumbsup', count: 1, employeeIds: [HOA.id] },
			{ key: 'heart', count: 1, employeeIds: [LAN.id] },
		]);
	});

	it('[EDGE] gỡ cảm xúc cuối của một khoá thì khoá đó biến mất', () => {
		expect(applyMyReaction([{ key: 'wow', count: 1, employeeIds: [BINH.id] }], BINH.id, null)).toEqual([]);
	});
});

// ─── Quyền hiện nút theo vai ────────────────────────────────────────────────

describe('messageActions — menu của một tin', () => {
	const group = { myId: LAN.id, type: 'GROUP' as const, myRole: 'MEMBER' as const, readOnly: false };

	it('tin của mình trong 24 giờ: sửa, thu hồi được', () => {
		const a = messageActions(msg(1, LAN, { createdAt: '2026-12-24T09:00:00.000Z' }), group, NOW);
		expect(a).toMatchObject({ reply: true, react: true, copy: true, edit: true, recall: true });
	});

	it('quá 24 giờ thì không còn Sửa, Thu hồi', () => {
		const a = messageActions(msg(1, LAN, { createdAt: '2026-12-23T09:59:00.000Z' }), group, NOW);
		expect(a.edit).toBe(false);
		expect(a.recall).toBe(false);
		expect(withinEditWindow('2026-12-23T10:00:01.000Z', NOW)).toBe(true);
	});

	it('tin người khác: không sửa, không thu hồi', () => {
		const a = messageActions(msg(1, BINH), group, NOW);
		expect(a.edit || a.recall).toBe(false);
	});

	it('ghim trong nhóm: thành viên thường không, trưởng và phó được; trò chuyện riêng cả hai', () => {
		expect(messageActions(msg(1, BINH), group, NOW).pin).toBe(false);
		expect(messageActions(msg(1, BINH), { ...group, myRole: 'DEPUTY' }, NOW).pin).toBe(true);
		expect(messageActions(msg(1, BINH), { ...group, myRole: 'OWNER' }, NOW).pin).toBe(true);
		expect(messageActions(msg(1, BINH), { ...group, type: 'DIRECT' }, NOW).pin).toBe(true);
		expect(canPinMessages({ type: 'GROUP', myRole: 'MEMBER' })).toBe(false);
		const pinned = messageActions(msg(1, BINH, { pinnedAt: '2026-12-24T09:30:00.000Z' }), { ...group, myRole: 'OWNER' }, NOW);
		expect([pinned.pin, pinned.unpin]).toEqual([false, true]);
	});

	it('[EDGE] tin chỉ có ảnh: không Sửa, không Sao chép, vẫn Thu hồi', () => {
		const a = messageActions(msg(1, LAN, { body: null, attachments: [{ ...IMG, thumbnailUrl: null }] }), group, NOW);
		expect([a.edit, a.copy, a.recall]).toEqual([false, false, true]);
	});

	it('[EDGE] cuộc chỉ đọc: chỉ còn Sao chép và Thu hồi tin mình', () => {
		const a = messageActions(msg(1, LAN), { ...group, myRole: 'OWNER', readOnly: true }, NOW);
		expect(a).toEqual({ reply: false, react: false, copy: true, edit: false, recall: true, pin: false, unpin: false });
	});

	it('[EDGE] tin hệ thống, tin thu hồi, tin đang gửi: không có gì', () => {
		const none = { reply: false, react: false, copy: false, edit: false, recall: false, pin: false, unpin: false };
		expect(messageActions(msg(1, null, { kind: 'SYSTEM' }), group, NOW)).toEqual(none);
		expect(messageActions(msg(1, LAN, { recalled: true, body: null }), group, NOW)).toEqual(none);
		expect(messageActions({ ...msg(1, LAN), localState: 'sending' }, group, NOW)).toEqual(none);
	});
});

describe('groupPermissions, memberActions — khung thông tin', () => {
	const ctx = { myId: LAN.id, type: 'GROUP' as const, readOnly: false };

	it('trưởng nhóm có đủ nút; phó không giải tán; thành viên chỉ thêm người và rời', () => {
		expect(groupPermissions({ ...ctx, myRole: 'OWNER' })).toEqual({
			rename: true,
			changeAvatar: true,
			addMembers: true,
			showHistoryOption: true,
			leave: true,
			dissolve: true,
		});
		expect(groupPermissions({ ...ctx, myRole: 'DEPUTY' }).dissolve).toBe(false);
		expect(groupPermissions({ ...ctx, myRole: 'MEMBER' })).toEqual({
			rename: false,
			changeAvatar: false,
			addMembers: true,
			showHistoryOption: false,
			leave: true,
			dissolve: false,
		});
	});

	it('trò chuyện riêng không có nút quản lý nhóm; nhóm giải tán chỉ còn Rời nhóm', () => {
		expect(Object.values(groupPermissions({ ...ctx, type: 'DIRECT', myRole: 'MEMBER' })).some(Boolean)).toBe(false);
		const dissolved = groupPermissions({ ...ctx, myRole: 'OWNER', readOnly: true });
		expect(Object.entries(dissolved).filter(([, v]) => v).map(([k]) => k)).toEqual(['leave']);
	});

	it('menu từng người theo vai', () => {
		expect(memberActions('OWNER', { employeeId: BINH.id, role: 'MEMBER' }, ctx)).toEqual({
			makeDeputy: true,
			removeDeputy: false,
			transferOwner: true,
			remove: true,
		});
		expect(memberActions('OWNER', { employeeId: HOA.id, role: 'DEPUTY' }, ctx)).toMatchObject({ makeDeputy: false, removeDeputy: true });
		// Phó nhóm: chỉ mời ra thành viên thường.
		expect(memberActions('DEPUTY', { employeeId: BINH.id, role: 'MEMBER' }, ctx)).toEqual({
			makeDeputy: false,
			removeDeputy: false,
			transferOwner: false,
			remove: true,
		});
		expect(Object.values(memberActions('DEPUTY', { employeeId: HOA.id, role: 'DEPUTY' }, ctx)).some(Boolean)).toBe(false);
		expect(Object.values(memberActions('MEMBER', { employeeId: BINH.id, role: 'MEMBER' }, ctx)).some(Boolean)).toBe(false);
	});

	it('[EDGE] không ai có nút với chính mình hay với trưởng nhóm; người đã nghỉ không nhận được quyền trưởng nhóm', () => {
		expect(Object.values(memberActions('OWNER', { employeeId: LAN.id, role: 'OWNER' }, ctx)).some(Boolean)).toBe(false);
		expect(Object.values(memberActions('DEPUTY', { employeeId: 9, role: 'OWNER' }, ctx)).some(Boolean)).toBe(false);
		expect(memberActions('OWNER', { employeeId: BINH.id, role: 'MEMBER', active: false }, ctx).transferOwner).toBe(false);
	});

	it('nhãn vai', () => {
		expect(roleLabel('OWNER')).toBe('Trưởng nhóm');
		expect(roleLabel('DEPUTY')).toBe('Phó nhóm');
		expect(roleLabel('MEMBER')).toBe('');
	});
});

// ─── Tin: ảnh, trả lời, ghim, thu hồi ────────────────────────────────────────

describe('ảnh, file trong tin', () => {
	it('payload socket không có link: giữ link thu nhỏ đã có của cùng file', () => {
		const prev = msg(1, LAN, { attachments: [{ ...IMG, thumbnailUrl: 'https://x/thumb' }] });
		const next = keepAttachmentUrls(prev, msg(1, LAN, { attachments: [{ ...IMG, thumbnailUrl: null }], editedAt: 'x' }));
		expect(next.attachments?.[0]?.thumbnailUrl).toBe('https://x/thumb');
		const merged = mergeMessages([prev], [msg(1, LAN, { attachments: [{ ...IMG, thumbnailUrl: null }] })]);
		expect(merged[0]?.attachments?.[0]?.thumbnailUrl).toBe('https://x/thumb');
	});

	it('ảnh thiếu link thì xin một lần, rồi gắn vào tin', () => {
		const m = msg(1, LAN, { attachments: [{ ...IMG, thumbnailUrl: null }, { ...IMG, id: 78, kind: 'FILE', thumbnailUrl: null }] });
		expect(imagesMissingUrl([m])).toEqual([77]);
		const list = applyThumbnailUrls([m], { '77': 'https://x/t77' });
		expect(list[0]?.attachments?.[0]?.thumbnailUrl).toBe('https://x/t77');
		const untouched = [msg(2)];
		expect(applyThumbnailUrls(untouched, { '77': 'u' })[0]).toBe(untouched[0]);
	});

	it('tin của mình về qua socket trước response: thay tin tạm theo clientMessageId, giữ ảnh xem trước', () => {
		const local: ChatMessageView = {
			...msg(0, LAN, { attachments: [{ ...IMG, thumbnailUrl: 'blob:abc' }] }),
			id: -1,
			seq: Number.MAX_SAFE_INTEGER,
			clientMessageId: 'cm-1',
			localState: 'sending',
		};
		expect(hasLocalCopy([local], 'cm-1')).toBe(true);
		expect(hasLocalCopy([local], null)).toBe(false);
		const socket = msg(5, LAN, { clientMessageId: 'cm-1', attachments: [{ ...IMG, thumbnailUrl: null }] });
		const list = resolveLocalMessage([local], 'cm-1', socket);
		expect(list).toHaveLength(1);
		expect(list[0]?.id).toBe(105);
		expect(list[0]?.attachments?.[0]?.thumbnailUrl).toBe('blob:abc');
	});

	it('khung ảnh giữ tỉ lệ, kẹp trong khoảng cho phép', () => {
		expect(thumbnailBox(1280, 720, { max: 240 })).toEqual({ width: 240, height: 135 });
		expect(thumbnailBox(720, 1280, { max: 240 })).toEqual({ width: 135, height: 240 });
		expect(thumbnailBox(100, 50, { max: 240 })).toEqual({ width: 160, height: 80 });
		expect(thumbnailBox(null, null, { max: 120 })).toEqual({ width: 120, height: 120 });
		// Ảnh rất dẹt không thành một sợi chỉ.
		expect(thumbnailBox(4000, 100, { max: 240, min: 80 })).toEqual({ width: 240, height: 80 });
	});

	it('kiểm sớm file: quá 20 MB, đuôi không gửi được', () => {
		expect(checkChatFile({ name: 'bao-gia.pdf', size: 1000 })).toBeNull();
		expect(checkChatFile({ name: 'video.mp4', size: 1000 })).toContain('không gửi được');
		expect(checkChatFile({ name: 'lon.pdf', size: 21 * 1024 * 1024 })).toContain('vượt mức 20 MB');
		expect(checkChatFile({ name: 'ANH.PNG', size: 10 })).toBeNull();
	});

	it('dòng tin cuối của tin chỉ có file', () => {
		expect(attachmentsPreview([{ kind: 'IMAGE', fileName: 'a.png' }])).toBe('[Hình ảnh]');
		expect(attachmentsPreview([{ kind: 'IMAGE', fileName: 'a.png' }, { kind: 'IMAGE', fileName: 'b.png' }, { kind: 'IMAGE', fileName: 'c.png' }])).toBe('[3 hình ảnh]');
		expect(attachmentsPreview([{ kind: 'FILE', fileName: 'bao-gia.pdf' }])).toBe('[Tệp] bao-gia.pdf');
	});

	it('bong bóng tin chỉ có ảnh không có chữ', () => {
		expect(messageText(msg(1, LAN, { body: null, preview: '[Hình ảnh]', attachments: [{ ...IMG, thumbnailUrl: null }] }))).toBe('');
	});
});

describe('trả lời, ghim, thu hồi', () => {
	it('khung trích: tên người gửi, chữ; tin gốc không còn thì "Tin nhắn không còn"', () => {
		expect(replyQuote({ id: 1, seq: 1, senderName: 'Trần Thị Lan', preview: '[Hình ảnh]', unavailable: false })).toEqual({
			name: 'Trần Thị Lan',
			text: '[Hình ảnh]',
		});
		expect(replyQuote({ id: 1, seq: 1, senderName: null, preview: null, unavailable: true })).toEqual({
			name: '',
			text: 'Tin nhắn không còn',
		});
	});

	it('tin gốc bị thu hồi: tin trả lời nó đổi thành "Tin nhắn không còn"', () => {
		const reply = msg(5, BINH, { replyTo: { id: 101, seq: 1, senderName: 'Trần Thị Lan', preview: 'gốc', unavailable: false } });
		const list = applyQuotedChange([msg(1), reply], msg(1, LAN, { recalled: true, body: null }));
		expect(list[1]?.replyTo).toEqual({ id: 101, seq: 1, senderName: null, preview: null, unavailable: true });
		const edited = applyQuotedChange([reply], msg(1, LAN, { preview: 'gốc đã sửa' }));
		expect(edited[0]?.replyTo?.preview).toBe('gốc đã sửa');
	});

	it('danh sách tin ghim: ghim mới nhất trước, thu hồi thì bỏ ra', () => {
		const a = msg(1, LAN, { pinnedAt: '2026-12-24T08:00:00.000Z' });
		const b = msg(2, LAN, { pinnedAt: '2026-12-24T09:00:00.000Z' });
		const pins = applyPinChange(applyPinChange([], a), b);
		expect(pins.map(p => p.id)).toEqual([102, 101]);
		expect(applyPinChange(pins, { ...b, recalled: true, pinnedAt: null }).map(p => p.id)).toEqual([101]);
		expect(applyPinChange(pins, { ...a, pinnedAt: null }).map(p => p.id)).toEqual([102]);
	});
});

describe('seenInfo — "Đã xem"', () => {
	function detail(type: 'DIRECT' | 'GROUP', reads: number[]): Pick<ChatConversationDetail, 'type' | 'members'> {
		return {
			type,
			members: reads.map((lastReadSeq, i) => ({
				employee: { id: i + 1, fullName: `Người ${i + 1}`, avatarUrl: null, status: 'ACTIVE' },
				role: 'MEMBER',
				lastReadSeq,
				joinedAt: '2026-12-01T00:00:00.000Z',
			})),
		};
	}

	it('trò chuyện riêng: người kia đọc tới tin đó thì "Đã xem"', () => {
		expect(seenInfo(detail('DIRECT', [10, 10]), 10, 1)).toEqual({ kind: 'direct' });
		expect(seenInfo(detail('DIRECT', [10, 9]), 10, 1)).toBeNull();
	});

	it('nhóm tới 20 người: ảnh nhỏ người đã xem; nhóm lớn: số người', () => {
		const small = seenInfo(detail('GROUP', [10, 10, 4, 12]), 10, 1);
		expect(small?.kind === 'avatars' && small.people.map(p => p.id)).toEqual([2, 4]);
		const big = seenInfo(detail('GROUP', Array.from({ length: 25 }, (_, i) => (i % 2 ? 10 : 0))), 10, 1);
		expect(big).toEqual({ kind: 'count', count: 12 });
	});
});
