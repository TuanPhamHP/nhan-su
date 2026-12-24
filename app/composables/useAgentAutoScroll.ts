import type { Ref } from 'vue';
import type { AgentChatMessage } from '~/types/agent.types';
import { useChatAutoScroll } from '~/composables/useChatAutoScroll';

/**
 * Cuộn khung tin nhắn của trợ lý theo câu trả lời đang chảy về.
 *
 * Dùng chung cho trang Trợ lý và cửa sổ chat nhanh: hai khung có cùng luồng stream, cùng thẻ
 * form, biểu đồ và bảng đến sau chữ, nên luật "lúc nào thì tự kéo xuống đáy" phải giống nhau.
 * Luật cuộn nằm ở `useChatAutoScroll` (dùng chung với màn Nhắn tin); ở đây chỉ khai thế nào là
 * "có thêm nội dung" với một câu trả lời của trợ lý.
 */
export function useAgentAutoScroll(messages: Ref<AgentChatMessage[]>) {
	const { scroller, forceScroll, onScroll, showScrollDown, scrollToBottom, onComposerFocus } = useChatAutoScroll(
		// Cuộn theo cả tin nhắn mới lẫn từng mảnh stream. Kèm cả trạng thái form: nó hiện ra sau khi
		// chữ đã chảy xong, không theo dõi thì khung cao thêm cả trăm px mà không tự cuộn, người dùng
		// không thấy nút xác nhận. Cùng lý do với biểu đồ và BẢNG: cả hai đến bằng event riêng SAU khi
		// chữ đã chảy xong, và một bảng 30 dòng cao hơn cả màn hình — không theo dõi số lượng của
		// chúng thì người dùng đọc xong câu trả lời mà không biết dưới còn bảng.
		() =>
			messages.value
				.map((m) => `${m.text}|${m.pending?.state ?? ''}|${m.charts?.length ?? 0}|${m.tables?.length ?? 0}`)
				.join(''),
		() => messages.value.length > 0,
	);

	return { scroller, forceScroll, onScroll, showScrollDown, scrollToBottom, onComposerFocus };
}
