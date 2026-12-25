import { useChatService } from '~/services';
import type { ChatConversationItem } from '~/types/chat.types';

/**
 * Nút "Nhắn tin" ở danh bạ, hồ sơ nhân viên, người làm trong chi tiết việc (F-25, `docs/backend/bridges/chat.md` mục 2.2,
 * 2.11), và mục "Đồng nghiệp" ở màn Nhắn tin, khung nhắn nhanh (mục 22): mở (hoặc tạo) trò chuyện riêng rồi mở cuộc. Lỗi
 * của máy chủ (người đã nghỉ và chưa có cuộc nào `CHAT_RECIPIENT_INACTIVE`, nhắn cho chính mình `CHAT_SELF_DIRECT`) hiện
 * bằng toast với câu của máy chủ, và không mở gì.
 */
export function useChatDirect() {
	const router = useRouter();
	const toast = useToast();
	/** Id người đang mở cuộc, để dòng đó hiện vòng xoay và bấm người khác trong lúc chờ bị bỏ qua. */
	const opening = ref<number | null>(null);

	/**
	 * Mở trò chuyện riêng với `employeeId` rồi gọi `then` với id cuộc (chuyển trang, hay mở cửa sổ chat nổi). Đang mở một
	 * người thì lần bấm khác bị bỏ qua. Trả `false` khi bị bỏ qua hoặc lỗi.
	 */
	async function openDirect(employeeId: number, then: (conversationId: number) => unknown): Promise<boolean> {
		if (opening.value !== null) return false;
		opening.value = employeeId;
		try {
			const { id } = await useChatService().openDirect(employeeId);
			await then(id);
			return true;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa mở được cuộc trò chuyện. Bạn thử lại sau.');
			return false;
		} finally {
			opening.value = null;
		}
	}

	/** Mở trò chuyện riêng rồi chuyển tới `/nhan-tin/{id}`. */
	async function openDirectChat(employeeId: number): Promise<void> {
		await openDirect(employeeId, id => router.push(`/nhan-tin/${id}`));
	}

	/**
	 * Người đã nghỉ chỉ mở lại được cuộc cũ (bridge mục 2.2): tìm trò chuyện riêng đã có với người đó theo tên. Trò chuyện
	 * riêng chưa có tin nào không nằm trong danh sách, nhưng cũng không có gì để đọc lại.
	 */
	async function hasDirectWith(employee: { id: number; fullName: string }): Promise<boolean> {
		try {
			const page = await useChatService().listConversations({ search: employee.fullName, limit: 50 });
			return page.data.some((c: ChatConversationItem) => c.type === 'DIRECT' && c.other?.id === employee.id);
		} catch {
			return false;
		}
	}

	return { opening, openDirect, openDirectChat, hasDirectWith };
}
