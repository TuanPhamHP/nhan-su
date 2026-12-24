import { useChatService } from '~/services';
import type { ChatConversationItem } from '~/types/chat.types';

/**
 * Nút "Nhắn tin" ở danh bạ, hồ sơ nhân viên, người làm trong chi tiết việc (F-25, `docs/backend/bridges/chat.md` mục 2.2,
 * 2.11): mở (hoặc tạo) trò chuyện riêng rồi chuyển tới `/nhan-tin/{id}`. Lỗi của máy chủ (người đã nghỉ và chưa có cuộc
 * nào, `CHAT_RECIPIENT_INACTIVE`) hiện bằng toast với câu của máy chủ.
 */
export function useChatDirect() {
	const router = useRouter();
	const toast = useToast();
	/** Id người đang mở cuộc, để nút đó hiện đang chờ và không bấm hai lần. */
	const opening = ref<number | null>(null);

	async function openDirectChat(employeeId: number): Promise<void> {
		if (opening.value !== null) return;
		opening.value = employeeId;
		try {
			const { id } = await useChatService().openDirect(employeeId);
			await router.push(`/nhan-tin/${id}`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Chưa mở được cuộc trò chuyện. Bạn thử lại sau.');
		} finally {
			opening.value = null;
		}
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

	return { opening, openDirectChat, hasDirectWith };
}
