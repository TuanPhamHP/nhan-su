import { useAuthFetch } from './http/auth.fetch';
import type { ApiResponse } from '~/types/api.types';
import type {
	ChatConversationDetail,
	ChatConversationItem,
	ChatConversationsPage,
	ChatConversationsQuery,
	ChatMessage,
	ChatMessagesQuery,
	ChatUnreadCount,
	CreateChatGroupBody,
	SendChatMessageBody,
} from '~/types/chat.types';

interface ConversationsResponse {
	success: boolean;
	data: ChatConversationItem[];
	meta: { nextCursor: string | null };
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
 * Module Nhắn tin lô 1A (`docs/backend/bridges/chat.md` mục 2). Người ngoài cuộc gọi bất kỳ API nào của cuộc đó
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

		/** Tin theo `seq` tăng dần: mới nhất, `beforeSeq` (cuộn lên), `afterSeq` (đồng bộ khi nối lại). */
		async listMessages(id: number, query: ChatMessagesQuery = {}): Promise<ChatMessage[]> {
			const res = await authFetch<ApiResponse<ChatMessage[]>>(`/v1/chat/conversations/${id}/messages`, {
				params: messagesParams(query),
			});
			return res.data;
		},

		/** Gửi tin chữ. Gửi lại cùng `clientMessageId` thì máy chủ trả tin cũ (200), không ra hai tin. */
		async sendMessage(id: number, body: SendChatMessageBody): Promise<ChatMessage> {
			const res = await authFetch<ApiResponse<ChatMessage>>(`/v1/chat/conversations/${id}/messages`, {
				method: 'POST',
				body,
			});
			return res.data;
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
	};
};
