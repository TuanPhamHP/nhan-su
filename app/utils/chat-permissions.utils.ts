import type { ChatConversationType, ChatMessageView, ChatParticipantRole } from '~/types/chat.types';

/**
 * Nút nào hiện theo vai trong nhóm và loại cuộc (lô 1B, `docs/backend/bridges/chat.md` mục 1, 2.7, 2.10). Máy chủ vẫn kiểm
 * lại mọi thao tác; ở đây chỉ để không bày ra nút bấm vào là lỗi. Hàm thuần, có test ở `tests/chat-lot-1b.test.ts`.
 */

/** Sửa, thu hồi trong 24 giờ kể từ lúc gửi. */
export const CHAT_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ChatConversationContext {
	myId: number | null;
	type: ChatConversationType;
	myRole: ChatParticipantRole;
	/** Nhóm đã giải tán hoặc người kia đã nghỉ việc. */
	readOnly: boolean;
}

export interface ChatMessageActions {
	reply: boolean;
	react: boolean;
	copy: boolean;
	edit: boolean;
	recall: boolean;
	pin: boolean;
	unpin: boolean;
}

const NONE: ChatMessageActions = {
	reply: false,
	react: false,
	copy: false,
	edit: false,
	recall: false,
	pin: false,
	unpin: false,
};

/** Còn trong 24 giờ để sửa, thu hồi. */
export function withinEditWindow(createdAt: string, now: Date = new Date()): boolean {
	return now.getTime() - new Date(createdAt).getTime() < CHAT_EDIT_WINDOW_MS;
}

/** Ghim tin: nhóm chỉ trưởng, phó; trò chuyện riêng cả hai người. */
export function canPinMessages(ctx: Pick<ChatConversationContext, 'type' | 'myRole'>): boolean {
	return ctx.type === 'DIRECT' || ctx.myRole === 'OWNER' || ctx.myRole === 'DEPUTY';
}

/**
 * Menu của một tin. Tin đang gửi, tin hệ thống, tin đã thu hồi hay đã xoá không có thao tác nào. Cuộc chỉ đọc chỉ còn Sao
 * chép và Thu hồi (máy chủ cho người gửi rút lại tin vừa gửi nhầm cả khi cuộc đã chỉ đọc).
 */
export function messageActions(
	m: Pick<ChatMessageView, 'kind' | 'sender' | 'body' | 'recalled' | 'erased' | 'pinnedAt' | 'createdAt' | 'localState'>,
	ctx: ChatConversationContext,
	now: Date = new Date(),
): ChatMessageActions {
	if (m.localState || m.recalled || m.erased || m.kind === 'SYSTEM' || !m.sender) return { ...NONE };
	const mine = ctx.myId != null && m.sender.id === ctx.myId;
	const recent = withinEditWindow(m.createdAt, now);
	const hasText = !!m.body?.trim();
	const writable = !ctx.readOnly;
	const pinRole = writable && canPinMessages(ctx);
	return {
		reply: writable,
		react: writable,
		copy: hasText,
		edit: writable && mine && recent && m.kind === 'TEXT' && hasText,
		recall: mine && recent,
		pin: pinRole && !m.pinnedAt,
		unpin: pinRole && !!m.pinnedAt,
	};
}

export interface ChatGroupPermissions {
	rename: boolean;
	changeAvatar: boolean;
	addMembers: boolean;
	/** Ô "Cho người mới xem tin cũ" khi thêm người. */
	showHistoryOption: boolean;
	leave: boolean;
	dissolve: boolean;
}

/** Nút của khung thông tin nhóm. Trò chuyện riêng không có nút nào trong số này. */
export function groupPermissions(ctx: Pick<ChatConversationContext, 'type' | 'myRole' | 'readOnly'>): ChatGroupPermissions {
	if (ctx.type !== 'GROUP') {
		return { rename: false, changeAvatar: false, addMembers: false, showHistoryOption: false, leave: false, dissolve: false };
	}
	const manager = ctx.myRole === 'OWNER' || ctx.myRole === 'DEPUTY';
	const writable = !ctx.readOnly;
	return {
		rename: writable && manager,
		changeAvatar: writable && manager,
		addMembers: writable,
		showHistoryOption: writable && manager,
		// Nhóm đã giải tán vẫn rời được để bỏ khỏi danh sách.
		leave: true,
		dissolve: writable && ctx.myRole === 'OWNER',
	};
}

export interface ChatMemberActions {
	makeDeputy: boolean;
	removeDeputy: boolean;
	transferOwner: boolean;
	remove: boolean;
}

/**
 * Menu của một thành viên trong khung thông tin. Trưởng nhóm làm được hết với người khác; phó nhóm chỉ mời ra thành viên
 * thường (không mời ra phó nhóm khác, không đụng trưởng nhóm); thành viên thường không có gì. Chính mình thì dùng Rời nhóm.
 */
export function memberActions(
	myRole: ChatParticipantRole,
	target: { employeeId: number; role: ChatParticipantRole; active?: boolean },
	ctx: Pick<ChatConversationContext, 'myId' | 'type' | 'readOnly'>,
): ChatMemberActions {
	const none = { makeDeputy: false, removeDeputy: false, transferOwner: false, remove: false };
	if (ctx.type !== 'GROUP' || ctx.readOnly || target.employeeId === ctx.myId || target.role === 'OWNER') return none;
	if (myRole === 'OWNER') {
		return {
			makeDeputy: target.role === 'MEMBER',
			removeDeputy: target.role === 'DEPUTY',
			// Chuyển cho người đã nghỉ thì máy chủ trả `CHAT_RECIPIENT_INACTIVE`.
			transferOwner: target.active !== false,
			remove: true,
		};
	}
	if (myRole === 'DEPUTY') return { ...none, remove: target.role === 'MEMBER' };
	return none;
}

/** Nhãn vai: `OWNER` Trưởng nhóm, `DEPUTY` Phó nhóm, `MEMBER` không ghi gì (như Zalo). */
export function roleLabel(role: ChatParticipantRole): string {
	if (role === 'OWNER') return 'Trưởng nhóm';
	if (role === 'DEPUTY') return 'Phó nhóm';
	return '';
}
