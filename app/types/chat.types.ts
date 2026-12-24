/**
 * Module Nhắn tin lô 1A, 1B, 1C (`docs/backend/bridges/chat.md`). Mỗi kiểu khớp đúng response của BE.
 */
import type { TaskStatus } from '~/types/tasks.types';

export type ChatConversationType = 'DIRECT' | 'GROUP';

/** `OWNER` Trưởng nhóm, `DEPUTY` Phó nhóm, `MEMBER` Thành viên. */
export type ChatParticipantRole = 'OWNER' | 'DEPUTY' | 'MEMBER';

/** `DISSOLVED`: nhóm đã giải tán (lô 1B). `OTHER_INACTIVE`: người kia trong trò chuyện riêng đã nghỉ việc. */
export type ChatReadOnlyReason = 'DISSOLVED' | 'OTHER_INACTIVE';

/** `TASK` (lô 1C) hiện thẻ việc từ trường `task`; `ASSISTANT` có ở đợt 3, web hiện như tin chữ bằng `preview`. */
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
	targetNames?: string[] | null;
	title?: string | null;
}

/** `IMAGE` hiện ảnh thu nhỏ; `FILE` hiện dòng tên, dung lượng (lô 1B). */
export type ChatAttachmentKind = 'IMAGE' | 'FILE';

/** File gắn vào một tin (bridge mục 2.5, 2.8). */
export interface ChatAttachment {
	id: number;
	kind: ChatAttachmentKind;
	fileName: string;
	mimeType: string;
	size: number;
	/** Có ở ảnh: giữ chỗ đúng tỉ lệ trước khi ảnh tải xong. */
	width: number | null;
	height: number | null;
	/** Link ảnh thu nhỏ đã ký, sống 1 giờ. Payload socket luôn `null`: gọi `GET /attachments/urls`. */
	thumbnailUrl: string | null;
}

/** `POST /conversations/:id/attachments` trả mảng này; gửi tin bằng `attachmentIds`. */
export interface ChatUploadedAttachment extends ChatAttachment {
	conversationId: number;
	createdAt: string;
}

/** Một dòng kho ảnh, file của cuộc (`GET /conversations/:id/attachments`). */
export interface ChatGalleryItem extends ChatAttachment {
	messageId: number;
	/** Mở tới tin bằng `aroundSeq`. */
	seq: number;
	senderName: string | null;
	createdAt: string;
}

export interface ChatGalleryPage {
	data: ChatGalleryItem[];
	nextCursor: string | null;
}

/** Khung trích của tin trả lời. `unavailable` thì `senderName`, `preview` null: hiện "Tin nhắn không còn". */
export interface ChatReplyTo {
	id: number;
	seq: number;
	senderName: string | null;
	preview: string | null;
	unavailable: boolean;
}

/** 5 khoá cảm xúc của bảng tin. */
export type ChatReactionKey = 'heart' | 'thumbsup' | 'haha' | 'sad' | 'wow';

/** `employeeIds` theo thứ tự thả; "của mình" là khi có id của mình trong đó. */
export interface ChatReaction {
	key: ChatReactionKey;
	count: number;
	employeeIds: number[];
}

/**
 * Thẻ việc của tin `TASK` (lô 1C, bridge mục 2.11): trạng thái mới nhất của việc ở module Công việc, máy chủ phát
 * `message.updated` mỗi khi việc đổi. Việc đã bị xoá thì `deleted` true, chỉ còn `code`, `title` (các trường khác null).
 */
export interface ChatTaskCard {
	id: number;
	code: string;
	title: string;
	/** Nhóm trạng thái (`TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`, `CANCELLED`), tô màu theo nhóm; null khi việc đã bị xoá. */
	status: TaskStatus | null;
	/** Tên trạng thái theo quy trình của dự án ("Đang làm"); null khi việc đã bị xoá hoặc chưa có quy trình. */
	statusName: string | null;
	assignee: { id: number; fullName: string } | null;
	/** `YYYY-MM-DD` theo lịch Việt Nam. */
	dueDate: string | null;
	deleted: boolean;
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
	/** Lô 1B: tin trả lời tin nào. */
	replyTo?: ChatReplyTo | null;
	/** Lô 1B: ảnh, file. Rỗng ở tin thu hồi. */
	attachments?: ChatAttachment[];
	/** Lô 1B: cảm xúc. Rỗng ở tin thu hồi. */
	reactions?: ChatReaction[];
	/** Lô 1C: thẻ việc của tin `TASK`, null với loại tin khác. */
	task?: ChatTaskCard | null;
	/** Mã máy gửi sinh khi gửi; `null` ở tin hệ thống. Thay tin tạm theo mã này. */
	clientMessageId?: string | null;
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
	/** `sending` đang gửi, `failed` gửi lỗi (bấm gửi lại). Không có là tin đã lên máy chủ. */
	localState?: 'sending' | 'failed';
	/** Câu lỗi của lần gửi hỏng, hiện dưới bong bóng. */
	localError?: string;
	/** Tin tạm: id file đã tải lên và id tin được trả lời, để gửi lại đúng như lần đầu. */
	localAttachmentIds?: number[];
	localReplyToId?: number | null;
}

export interface ChatMessagesQuery {
	beforeSeq?: number;
	afterSeq?: number;
	aroundSeq?: number;
	limit?: number;
}

export interface SendChatMessageBody {
	clientMessageId: string;
	/** Không bắt buộc khi có `attachmentIds` (lô 1B). */
	body?: string;
	attachmentIds?: number[];
	replyToId?: number;
}

/**
 * Giao việc trong cuộc (`POST /conversations/:id/tasks`, lô 1C). `clientMessageId` sinh trước khi gửi và giữ nguyên khi
 * gửi lại: máy chủ trả lại đúng thẻ cũ (200), không tạo việc thứ hai.
 */
export interface CreateChatTaskBody {
	clientMessageId: string;
	/** Tối đa 300 ký tự. */
	title: string;
	/** Người làm: đồng nghiệp đang làm, có thể ngoài cuộc. */
	assigneeId: number;
	/** `YYYY-MM-DD`. */
	dueDate?: string;
	/** Trống là việc lẻ (`CV-n`). */
	projectId?: number;
	/** Chữ thuần, tối đa 2000 ký tự. */
	description?: string;
	/** Giao việc từ tin này (F-18): thẻ trả lời tin đó. */
	sourceMessageId?: number;
}

/** Xem trước, kết quả xoá tin của người đã nghỉ (`chat:erase`, lô 1C). Không bao giờ có nội dung tin. */
export interface ChatEraseCounts {
	messageCount: number;
	attachmentCount: number;
	conversationCount: number;
}

/** Người gợi ý khi gõ `@` (`GET /conversations/:id/mentionable`): đang làm, trừ mình, tối đa 20. */
export interface ChatMentionCandidate {
	id: number;
	fullName: string;
	avatarUrl: string | null;
}

/** Tắt thông báo: 1 giờ, 8 giờ, đến khi bật lại; `null` là bật lại. */
export type ChatMuteOption = '1h' | '8h' | 'forever';

export interface ChatSettingsBody {
	mute?: ChatMuteOption | null;
	pinned?: boolean;
}

export interface ChatSettingsResult {
	mutedUntil: string | null;
	pinnedAt: string | null;
}

export interface ChatAttachmentUrls {
	/** Theo id file; file không được xem hoặc không có ảnh thu nhỏ thì không có ở đây. */
	urls: Record<string, string>;
	expiresIn: number;
}

export interface AddChatMembersBody {
	employeeIds: number[];
	/** Chỉ trưởng, phó nhóm gửi được; thành viên thường thêm thì người mới chỉ thấy từ lúc vào. */
	showHistory?: boolean;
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

/** Lô 1B: sửa, thu hồi, cảm xúc, ghim. Ảnh chưa có link. */
export interface ChatMessageUpdatedEvent {
	conversationId: number;
	message: ChatMessage;
}

/** Lô 1B: mình bị mời ra hoặc vừa rời nhóm. */
export interface ChatConversationRemovedEvent {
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
