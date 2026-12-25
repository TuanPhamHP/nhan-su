import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse } from '~/types/api.types';
import type {
	AddChatMembersBody,
	ChatAttachmentKind,
	ChatAttachmentUrls,
	ChatConversationDetail,
	ChatConversationItem,
	ChatConversationsPage,
	ChatConversationsQuery,
	ChatEraseCounts,
	ChatGalleryItem,
	ChatGalleryPage,
	ChatLinkPreview,
	ChatMentionCandidate,
	ChatMessage,
	ChatMessagesQuery,
	ChatParticipantRole,
	ChatReactionKey,
	ChatSettingsBody,
	ChatSettingsResult,
	ChatStickerPack,
	ChatTaskCard,
	ChatUnreadCount,
	ChatUploadedAttachment,
	CreateChatGroupBody,
	CreateChatTaskBody,
	SendChatMessageBody,
} from '~/types/chat.types';

interface ConversationsResponse {
	success: boolean;
	data: ChatConversationItem[];
	meta: { nextCursor: string | null };
}

interface GalleryResponse {
	success: boolean;
	data: ChatGalleryItem[];
	meta?: { nextCursor: string | null };
}

/** Bỏ ô trống để query không mang `?search=&cursor=`; `ids` gửi dạng `41,42` như bridge mục 2.1. */
function conversationsParams(query: ChatConversationsQuery): Record<string, string | number> {
	const out: Record<string, string | number> = {};
	if (query.limit) out.limit = query.limit;
	if (query.cursor) out.cursor = query.cursor;
	if (query.search?.trim()) out.search = query.search.trim();
	if (query.unread) out.unread = 'true';
	if (query.updatedSince) out.updatedSince = query.updatedSince;
	if (query.ids?.length) out.ids = query.ids.join(',');
	return out;
}

function messagesParams(query: ChatMessagesQuery): Record<string, number> {
	const out: Record<string, number> = {};
	for (const [key, value] of Object.entries(query)) {
		if (typeof value === 'number') out[key] = value;
	}
	return out;
}

/**
 * Module Nhắn tin lô 1A, 1B, 1C (`docs/backend/bridges/chat.md` mục 2). Người ngoài cuộc gọi bất kỳ API nào của cuộc đó
 * nhận 404 `CHAT_NOT_FOUND`, kể cả ADMIN.
 */
export const useChatService = () => {
	const authFetch = useAuthFetch();

	return {
		/** Danh sách cuộc, tin mới nhất lên đầu; trang sau theo `nextCursor`. */
		async listConversations(query: ChatConversationsQuery = {}): Promise<ChatConversationsPage> {
			const res = await authFetch<ConversationsResponse>('/v1/chat/conversations', {
				params: conversationsParams(query),
			});
			return { data: res.data, nextCursor: res.meta?.nextCursor ?? null };
		},

		/** Mở trò chuyện riêng; đã có thì trả cuộc cũ (`created: false`). Cuộc mới chưa có tin chưa nằm trong danh sách. */
		async openDirect(employeeId: number): Promise<{ id: number; created: boolean }> {
			const res = await authFetch<ApiResponse<{ id: number; created: boolean }>>('/v1/chat/conversations/direct', {
				method: 'POST',
				body: { employeeId },
			});
			return res.data;
		},

		/** Tạo nhóm: `memberIds` là người ngoài chính mình, nhóm 3–500 người (lỗi `CHAT_GROUP_SIZE_INVALID`). */
		async createGroup(body: CreateChatGroupBody): Promise<{ id: number }> {
			const res = await authFetch<ApiResponse<{ id: number }>>('/v1/chat/conversations/group', {
				method: 'POST',
				body,
			});
			return res.data;
		},

		async getConversation(id: number): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(`/v1/chat/conversations/${id}`);
			return res.data;
		},

		/**
		 * Tin theo `seq` tăng dần: mới nhất, `beforeSeq` (cuộn lên), `afterSeq` (đồng bộ khi nối lại), `aroundSeq` (mở tới
		 * một tin).
		 */
		async listMessages(id: number, query: ChatMessagesQuery = {}): Promise<ChatMessage[]> {
			const res = await authFetch<ApiResponse<ChatMessage[]>>(`/v1/chat/conversations/${id}/messages`, {
				params: messagesParams(query),
			});
			return res.data;
		},

		/**
		 * Gửi tin: chữ và/hoặc `attachmentIds` (file đã tải lên), `replyToId`. Gửi lại cùng `clientMessageId` thì máy chủ trả
		 * tin cũ (200), không ra hai tin.
		 */
		async sendMessage(id: number, body: SendChatMessageBody): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/conversations/${id}/messages`, {
				method: 'POST',
				body,
			});
			return res.data;
		},

		/**
		 * Xem trước link cho ô soạn (bridge mục 2.13): `null` khi trang không đọc được. Quá 30 lần một phút thì 429
		 * `CHAT_LINK_PREVIEW_RATE_LIMIT`; nơi gọi bỏ khung, không báo lỗi.
		 */
		async linkPreview(url: string): Promise<ChatLinkPreview | null> {
			const res = await authFetch<ApiResponse<ChatLinkPreview | null>>('/v1/chat/link-preview', { params: { url } });
			return res.data ?? null;
		},

		/** Đã đọc tới `seq`, chỉ tăng. Nơi gọi giới hạn tối đa một lần mỗi 2 giây. */
		async markRead(id: number, seq: number): Promise<{ lastReadSeq: number }> {
			const res = await authFetch<ApiResponse<{ lastReadSeq: number }>>(`/v1/chat/conversations/${id}/read`, {
				method: 'POST',
				body: { seq },
			});
			return res.data;
		},

		/** Số trên biểu tượng Nhắn tin ở thanh trên cùng. */
		async unreadCount(): Promise<ChatUnreadCount> {
			const res = await authFetch<ApiResponse<ChatUnreadCount>>('/v1/chat/unread-count');
			return res.data;
		},

		// ─── Thao tác trên một tin (lô 1B, bridge mục 2.7) ────────────────────

		/** Sửa tin chữ của mình trong 24 giờ; trả tin sau khi sửa. */
		async editMessage(messageId: number, body: string): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}`, {
				method: 'PATCH',
				body: { body },
			});
			return res.data;
		},

		/** Thu hồi tin của mình trong 24 giờ: file bị gỡ, tin bỏ ghim, cảm xúc bị xoá. */
		async recallMessage(messageId: number): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}/recall`, {
				method: 'POST',
			});
			return res.data;
		},

		/** Thả cảm xúc; mỗi người một cảm xúc mỗi tin, thả khoá khác là thay. */
		async react(messageId: number, key: ChatReactionKey): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}/reaction`, {
				method: 'PUT',
				body: { key },
			});
			return res.data;
		},

		async unreact(messageId: number): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}/reaction`, {
				method: 'DELETE',
			});
			return res.data;
		},

		/** Ghim tin: nhóm chỉ trưởng, phó; trò chuyện riêng cả hai. Tối đa 5 tin (`CHAT_PIN_LIMIT`). */
		async pinMessage(messageId: number): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}/pin`, {
				method: 'POST',
			});
			return res.data;
		},

		async unpinMessage(messageId: number): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/messages/${messageId}/pin`, {
				method: 'DELETE',
			});
			return res.data;
		},

		/** Tin đang ghim, ghim mới nhất trước. */
		async listPins(conversationId: number): Promise<ChatMessage[]> {
			const res = await authFetch<ApiResponse<ChatMessage[]>>(`/v1/chat/conversations/${conversationId}/pins`);
			return res.data;
		},

		/** Tìm trong cuộc: tối đa 50 tin chữ mới nhất khớp `q` (từ 2 ký tự, không dấu). */
		async searchMessages(conversationId: number, q: string): Promise<ChatMessage[]> {
			const res = await authFetch<ApiResponse<ChatMessage[]>>(`/v1/chat/conversations/${conversationId}/search`, {
				params: { q },
			});
			return res.data;
		},

		/** Gợi ý khi gõ `@`: thành viên đang làm, trừ mình, tối đa 20. */
		async mentionable(conversationId: number, q: string): Promise<ChatMentionCandidate[]> {
			const res = await authFetch<ApiResponse<ChatMentionCandidate[]>>(
				`/v1/chat/conversations/${conversationId}/mentionable`,
				{ params: q ? { q } : {} },
			);
			return res.data;
		},

		// ─── Ảnh, file (lô 1B, bridge mục 2.8) ────────────────────────────────

		/** Tải file lên trước (1–10 file, 20 MB mỗi file), gửi tin sau bằng `attachmentIds`. */
		async uploadAttachments(conversationId: number, files: File[]): Promise<ChatUploadedAttachment[]> {
			const form = new FormData();
			for (const f of files) form.append('files', f);
			const res = await authFetch<ApiResponse<ChatUploadedAttachment[]>>(
				`/v1/chat/conversations/${conversationId}/attachments`,
				{ method: 'POST', body: form },
			);
			return res.data;
		},

		/** Link của nhiều file một lần (ảnh thu nhỏ của tin vừa đến qua socket). */
		async attachmentUrls(ids: number[], variant: 'thumb' | 'original' = 'thumb'): Promise<ChatAttachmentUrls> {
			const res = await authFetch<ApiResponse<ChatAttachmentUrls>>('/v1/chat/attachments/urls', {
				params: { ids: ids.join(','), variant },
			});
			return res.data;
		},

		/** Link file gốc (xem ảnh lớn, tải file), sống 1 giờ. */
		async attachmentUrl(attachmentId: number): Promise<{ url: string; expiresIn: number }> {
			const res = await authFetch<ApiResponse<{ url: string; expiresIn: number }>>(
				`/v1/chat/attachments/${attachmentId}/url`,
			);
			return res.data;
		},

		/** Kho ảnh, file của cuộc, 30 mỗi trang, mới nhất trước. */
		async listAttachments(
			conversationId: number,
			kind: ChatAttachmentKind,
			cursor?: string | null,
		): Promise<ChatGalleryPage> {
			const params: Record<string, string> = { kind };
			if (cursor) params.cursor = cursor;
			const res = await authFetch<GalleryResponse>(`/v1/chat/conversations/${conversationId}/attachments`, {
				params,
			});
			return { data: res.data, nextCursor: res.meta?.nextCursor ?? null };
		},

		// ─── Cài đặt riêng (lô 1B, bridge mục 2.9) ────────────────────────────

		/** Gửi trường nào đổi trường đó: `mute: null` là bật lại thông báo; ghim tối đa 5 cuộc. */
		async updateSettings(conversationId: number, body: ChatSettingsBody): Promise<ChatSettingsResult> {
			const res = await authFetch<ApiResponse<ChatSettingsResult>>(
				`/v1/chat/conversations/${conversationId}/settings`,
				{ method: 'PATCH', body },
			);
			return res.data;
		},

		// ─── Quản lý nhóm (lô 1B, bridge mục 2.10). Mọi route trả chi tiết nhóm, trừ `leave`. ──

		async renameGroup(conversationId: number, title: string): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(`/v1/chat/conversations/${conversationId}`, {
				method: 'PATCH',
				body: { title },
			});
			return res.data;
		},

		/** JPG hoặc PNG tối đa 2 MB; máy chủ thu về 256 px. */
		async setGroupAvatar(conversationId: number, file: File): Promise<ChatConversationDetail> {
			const form = new FormData();
			form.append('file', file);
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/avatar`,
				{ method: 'POST', body: form },
			);
			return res.data;
		},

		async addMembers(conversationId: number, body: AddChatMembersBody): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/members`,
				{ method: 'POST', body },
			);
			return res.data;
		},

		async removeMember(conversationId: number, employeeId: number): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/members/${employeeId}`,
				{ method: 'DELETE' },
			);
			return res.data;
		},

		/** Chỉ trưởng nhóm: cho làm phó, bỏ phó. */
		async setMemberRole(
			conversationId: number,
			employeeId: number,
			role: Exclude<ChatParticipantRole, 'OWNER'>,
		): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/members/${employeeId}`,
				{ method: 'PATCH', body: { role } },
			);
			return res.data;
		},

		/** Người nhận thành trưởng nhóm, mình thành thành viên thường. */
		async transferOwner(conversationId: number, employeeId: number): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/transfer-owner`,
				{ method: 'POST', body: { employeeId } },
			);
			return res.data;
		},

		/** 204. Trưởng nhóm còn người khác thì phải chuyển quyền trước (`CHAT_OWNER_MUST_TRANSFER`). */
		async leaveGroup(conversationId: number): Promise<void> {
			await authFetch<unknown>(`/v1/chat/conversations/${conversationId}/leave`, { method: 'POST' });
		},

		/** Chỉ trưởng nhóm: nhóm thành chỉ đọc, vẫn xem tin cũ. */
		async dissolveGroup(conversationId: number): Promise<ChatConversationDetail> {
			const res = await authFetch<ApiResponse<ChatConversationDetail>>(
				`/v1/chat/conversations/${conversationId}/dissolve`,
				{ method: 'POST' },
			);
			return res.data;
		},

		// ─── Giao việc trong chat (lô 1C, bridge mục 2.11). Cần module Công việc, không có thì 403. ──

		/**
		 * Tạo việc thật ở module Công việc rồi đăng thẻ (tin `TASK`). 201 mới, 200 khi gửi lại cùng `clientMessageId`. Lỗi
		 * của module Công việc (người làm đã nghỉ, dự án) trả nguyên mã; 500 `CHAT_TASK_CARD_FAILED` là việc đã tạo, đừng tạo lại.
		 */
		async createTask(conversationId: number, body: CreateChatTaskBody): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/conversations/${conversationId}/tasks`, {
				method: 'POST',
				body,
			});
			return res.data;
		},

		/** Trạng thái mới nhất của các việc giao trong cuộc này (làm mới sau khi mất kết nối), tối đa 100 việc một lần. */
		async taskCards(conversationId: number, taskIds: number[]): Promise<ChatTaskCard[]> {
			const res = await authFetch<ApiResponse<ChatTaskCard[]>>(`/v1/chat/conversations/${conversationId}/task-cards`, {
				params: { taskIds: taskIds.join(',') },
			});
			return res.data;
		},

		// ─── Sticker (25/12/2026, bridge mục 2.14) ──────────────────────────

		/** Các bộ sticker công ty mình được dùng, theo thứ tự bảng chọn; rỗng khi chưa có bộ nào. */
		async stickerPacks(): Promise<ChatStickerPack[]> {
			const res = await authFetch<ApiResponse<{ packs: ChatStickerPack[] }>>('/v1/chat/stickers');
			return res.data.packs ?? [];
		},

		// ─── Xoá tin của người đã nghỉ (lô 1C, bridge mục 2.12, quyền `chat:erase`) ──

		/** Số tin, số file, số cuộc sẽ bị xoá; không có nội dung. Người còn làm thì 409 `CHAT_ERASE_ACTIVE_EMPLOYEE`. */
		async erasePreview(employeeId: number): Promise<ChatEraseCounts> {
			const res = await authFetch<ApiResponse<ChatEraseCounts>>(`/v1/chat/admin/erase-preview/${employeeId}`);
			return res.data;
		},

		/** Xoá hẳn nội dung và file của mọi tin người đó gửi. Không hoàn tác được. */
		async eraseMessages(employeeId: number, reason: string): Promise<ChatEraseCounts> {
			const res = await authFetch<ApiResponse<ChatEraseCounts>>(`/v1/chat/admin/erase/${employeeId}`, {
				method: 'POST',
				body: { confirm: true, reason },
			});
			return res.data;
		},
	};
};
