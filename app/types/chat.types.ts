/**
 * Module Nhắn tin lô 1A (`docs/backend/bridges/chat.md`). Mỗi kiểu khớp đúng response của BE.
 */

export type ChatConversationType = 'DIRECT' | 'GROUP';

/** `OWNER` Trưởng nhóm, `DEPUTY` Phó nhóm, `MEMBER` Thành viên. */
export type ChatParticipantRole = 'OWNER' | 'DEPUTY' | 'MEMBER';

/** `DISSOLVED`: nhóm đã giải tán (lô 1B). `OTHER_INACTIVE`: người kia trong trò chuyện riêng đã nghỉ việc. */
export type ChatReadOnlyReason = 'DISSOLVED' | 'OTHER_INACTIVE';

/** `TASK`, `ASSISTANT` có ở lô 1C, đợt 3; web lô 1A hiện chúng như tin chữ bằng `preview`. */
export type ChatMessageKind = 'TEXT' | 'SYSTEM' | 'TASK' | 'ASSISTANT';

export type ChatEmployeeStatus = 'ACTIVE' | 'INACTIVE' | string;

export interface ChatPerson {
	id: number;
	fullName: string;
	/** Link đã ký, sống 1 giờ; `null` khi chưa có ảnh. */
	avatarUrl: string | null;
	status: ChatEmployeeStatus;
}

export interface ChatLastMessage {
	id: number;
	seq: number;
	kind: ChatMessageKind;
	/** Không kèm tên người gửi: nhóm thì web tự ghép `{senderName}: {preview}`. */
	preview: string;
	senderId: number | null;
	senderName: string | null;
	createdAt: string;
}

/** Một dòng của `GET /v1/chat/conversations`. */
export interface ChatConversationItem {
	id: number;
	type: ChatConversationType;
	/** `null` ở trò chuyện riêng: hiện `other.fullName`. */
	title: string | null;
	/** Trò chuyện riêng là ảnh của người kia. */
	avatarUrl: string | null;
	other: ChatPerson | null;
	lastMessage: ChatLastMessage | null;
	/** Tối đa 100, hiện "99+". Tin hệ thống và tin của chính mình không tính. */
	unreadCount: number;
	mentionedMe: boolean;
	mutedUntil: string | null;
	pinnedAt: string | null;
	myRole: ChatParticipantRole;
	memberCount: number;
	readOnly: boolean;
	readOnlyReason: ChatReadOnlyReason | null;
	lastSeq: number;
	lastReadSeq: number;
}

export interface ChatConversationsQuery {
	limit?: number;
	cursor?: string | null;
	search?: string;
	unread?: boolean;
	updatedSince?: string;
	ids?: number[];
}

export interface ChatConversationsPage {
	data: ChatConversationItem[];
	/** `null` là hết. */
	nextCursor: string | null;
}

export interface ChatMember {
	employee: ChatPerson;
	role: ChatParticipantRole;
	/** Dùng cho "Đã xem" (lô 1B làm giao diện). */
	lastReadSeq: number;
	joinedAt: string;
}

/** `GET /v1/chat/conversations/:id`. */
export interface ChatConversationDetail {
	id: number;
	type: ChatConversationType;
	title: string | null;
	avatarUrl: string | null;
	lastSeq: number;
	dissolvedAt: string | null;
	myRole: ChatParticipantRole;
	historyFromSeq: number;
	members: ChatMember[];
}

export interface ChatSystemInfo {
	event: string;
	actorId?: number | null;
	actorName?: string | null;
	title?: string | null;
}

/** Một tin, theo `seq` tăng dần. */
export interface ChatMessage {
	id: number;
	conversationId: number;
	seq: number;
	kind: ChatMessageKind;
	/** `null` ở tin hệ thống. */
	sender: { id: number; fullName: string } | null;
	/** Chữ thuần, giữ xuống dòng; `null` ở tin hệ thống. Token `@[Tên](id)` hiện thành `@Tên`. */
	body: string | null;
	mentionIds: number[];
	preview: string;
	system: ChatSystemInfo | null;
	sentVia: string;
	editedAt: string | null;
	recalled: boolean;
	erased: boolean;
	pinnedAt: string | null;
	createdAt: string;
}

/**
 * Tin đang hiện trên màn hình: tin của máy chủ, hoặc tin tạm vừa gõ (chưa có `id` thật, `id` âm).
 *
 * `clientMessageId` sinh TRƯỚC khi gửi; gửi lại sau lỗi mạng dùng đúng mã đó nên máy chủ không bao giờ ra hai tin.
 */
export interface ChatMessageView extends ChatMessage {
	clientMessageId?: string;
	/** `sending` đang gửi, `failed` gửi lỗi (bấm gửi lại). Không có là tin đã lên máy chủ. */
	localState?: 'sending' | 'failed';
	/** Câu lỗi của lần gửi hỏng, hiện dưới bong bóng. */
	localError?: string;
}

export interface ChatMessagesQuery {
	beforeSeq?: number;
	afterSeq?: number;
	aroundSeq?: number;
	limit?: number;
}

export interface SendChatMessageBody {
	clientMessageId: string;
	body: string;
}

export interface CreateChatGroupBody {
	title: string;
	memberIds: number[];
}

export interface ChatUnreadCount {
	total: number;
	conversations: number;
}

// ─── Kênh `/chat` ─────────────────────────────────────────────────────────────

export interface ChatMessageCreatedEvent {
	conversationId: number;
	message: ChatMessage;
}

export interface ChatConversationUpdatedEvent {
	conversationId: number;
}

export interface ChatReadUpdatedEvent {
	conversationId: number;
	employeeId: number;
	lastReadSeq: number;
}

export interface ChatUnreadChangedEvent {
	total: number;
}

export interface ChatTypingEvent {
	conversationId: number;
	employeeId: number;
}

export interface ChatSocketError {
	code: 'UNAUTHENTICATED' | 'RATE_LIMITED' | 'MODULE_SUSPENDED' | string;
	message?: string;
}
