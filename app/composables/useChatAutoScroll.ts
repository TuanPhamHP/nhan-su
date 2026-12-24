/**
 * Cuộn khung tin nhắn theo nội dung mới, dùng chung cho khung Trợ lý (`useAgentAutoScroll`) và màn Nhắn tin.
 *
 * Luật: nội dung đổi mà người dùng đang ở sát đáy (hoặc chính họ vừa hành động, `forceScroll`) thì kéo xuống đáy; đang
 * đọc lại đoạn trên thì để yên. Gắn `scroller` vào phần tử cuộn bằng `ref="scroller"` và `onScroll` vào sự kiện
 * `scroll`.
 *
 * @param trigger Giá trị đổi mỗi khi khung có thêm nội dung (tin mới, mảnh stream, form, bảng…).
 * @param hasContent Khung có tin nào chưa, để ẩn nút "xuống cuối" khi trống.
 */
export function useChatAutoScroll(trigger: () => unknown, hasContent: () => boolean) {
	const scroller = ref<HTMLElement | null>(null);
	/** Bật khi chính người dùng vừa hành động → luôn kéo xuống đáy dù đang đọc ở trên. */
	const forceScroll = ref(false);

	/**
	 * Đang ở sát đáy hay không — quyết định có hiện nút "xuống cuối".
	 *
	 * Ngưỡng RỘNG HƠN `nearBottom()` (240 vs 120): dùng chung một ngưỡng thì nút nhấp nháy
	 * ở đúng vùng ranh giới, cuộn nhẹ một chút là nó hiện rồi lại biến mất.
	 */
	const atBottom = ref(true);

	/** Đo TRƯỚC khi DOM cập nhật — sau khi thêm nội dung thì không còn ở đáy nữa. */
	function nearBottom(): boolean {
		const el = scroller.value;
		if (!el) return true;
		return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
	}

	// Đang đọc lại đoạn trên mà bị kéo xuống theo từng tin mới hay từng mảnh stream thì rất khó chịu.
	watch(trigger, async () => {
		const stick = forceScroll.value || nearBottom();
		await nextTick();
		if (!stick) return;
		forceScroll.value = false;
		if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight;
	});

	function onScroll(): void {
		const el = scroller.value;
		if (!el) return;
		atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 240;
	}

	const showScrollDown = computed(() => !atBottom.value && hasContent());

	function scrollToBottom(smooth = true): void {
		const el = scroller.value;
		if (!el) return;
		el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
		atBottom.value = true;
	}

	/**
	 * Chạm vào ô nhập là kéo thẳng xuống tin mới nhất.
	 *
	 * Trên điện thoại, bàn phím bật lên ăn mất nửa màn hình; đang đọc lại đoạn cũ mà gõ
	 * tiếp thì câu trả lời mới chảy ra ngoài tầm nhìn. `false` = không cuộn mượt: lúc này
	 * viewport đang co lại vì bàn phím, animation mượt sẽ chạy đua với nó và dừng sai chỗ.
	 */
	function onComposerFocus(): void {
		void nextTick(() => scrollToBottom(false));
	}

	/**
	 * Chèn nội dung lên ĐẦU khung (tải tin cũ khi cuộn lên) mà không nhảy vị trí: giữ khoảng cách từ chỗ đang đọc tới
	 * đáy khung, nên tin người dùng đang nhìn vẫn đứng yên dưới ngón tay.
	 */
	async function prependKeepingPosition(run: () => Promise<void> | void): Promise<void> {
		const el = scroller.value;
		const fromBottom = el ? el.scrollHeight - el.scrollTop : 0;
		await run();
		await nextTick();
		if (el) el.scrollTop = el.scrollHeight - fromBottom;
	}

	return {
		scroller,
		forceScroll,
		atBottom,
		nearBottom,
		onScroll,
		showScrollDown,
		scrollToBottom,
		onComposerFocus,
		prependKeepingPosition,
	};
}
