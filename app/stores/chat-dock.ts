import { defineStore } from 'pinia';

/**
 * Cửa sổ chat nổi ở góc dưới màn hình (thiết kế `20-chat.md` mục 22, chỗ chốt 35–41): nhắn được mà không rời trang đang
 * làm. Mỗi lúc chỉ một cửa sổ, mở người khác thì thay, vì store Nhắn tin chỉ giữ một cuộc đang mở.
 *
 * Store chỉ giữ cuộc nào đang ở cửa sổ và cửa sổ có đang thu nhỏ không. Ẩn cửa sổ ở màn Nhắn tin và màn hẹp là việc của
 * `ChatDock.vue`; ẩn như vậy không xoá trạng thái ở đây, nên rời màn Nhắn tin thì cửa sổ hiện lại đúng cuộc cũ.
 *
 * Dữ liệu theo người, nên `reset()` chạy cùng lúc với `useChatStore().reset()` (đăng xuất, đăng nhập người khác, đổi
 * công ty): người sau không thấy cửa sổ của người trước.
 */
export const useChatDockStore = defineStore('chat-dock', () => {
	const conversationId = ref<number | null>(null);
	const minimized = ref(false);

	/** Mở cuộc `id` ở cửa sổ (thay cuộc đang có), mở to ra nếu đang thu nhỏ. */
	function open(id: number): void {
		conversationId.value = id;
		minimized.value = false;
	}

	/** Thu nhỏ còn thanh tên; khung cuộc được gỡ nên cuộc đóng trong store Nhắn tin, tin đến tính chưa đọc như thường. */
	function minimize(): void {
		if (conversationId.value !== null) minimized.value = true;
	}

	function restore(): void {
		minimized.value = false;
	}

	function close(): void {
		conversationId.value = null;
		minimized.value = false;
	}

	function reset(): void {
		close();
	}

	return { conversationId, minimized, open, minimize, restore, close, reset };
});
