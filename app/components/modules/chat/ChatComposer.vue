<script setup lang="ts">
	/**
	 * Ô soạn dùng chung cho khung Trợ lý (`AgentComposer`) và màn Nhắn tin.
	 *
	 * Enter gửi, Shift+Enter xuống dòng, ô tự cao theo chữ tới 160px. Đang gõ dở bằng bộ gõ (IME) thì Enter chỉ chốt chữ,
	 * không gửi. Nút gửi nằm trong slot `trailing` để nơi dùng thay bằng nút khác (trợ lý đổi thành nút Dừng khi đang trả
	 * lời); slot `footer` cho dòng chữ nhỏ dưới ô.
	 *
	 * Màn Nhắn tin lô 1B dùng thêm: slot `header` (thanh trả lời, sửa tin, file đính kèm phía trên ô), slot `leading` (nút
	 * đính kèm), sự kiện `keydown` (chạy trước Enter: ô gợi ý nhắc tên `preventDefault` để Enter chọn người thay vì gửi),
	 * `paste`, `caret` (vị trí con trỏ). Khung Trợ lý không dùng chúng nên giữ nguyên giao diện.
	 *
	 * `flat` (màn Nhắn tin, chủ dự án yêu cầu 25/12/2026, như Zalo): ô nhập là một dải phẳng sát hai mép khung, không bo góc,
	 * có đường kẻ mảnh phía trên ngăn với phần `header` (thanh công cụ, khung xem trước link); nút gửi vẫn ở bên phải dải.
	 * `header` tự lo lề của mình. Khung Trợ lý không bật nên giữ ô bo tròn như cũ.
	 */
	const props = withDefaults(
		defineProps<{
			modelValue: string;
			canSend: boolean;
			placeholder?: string;
			/** `title` của nút gửi. */
			sendTitle?: string;
			/** Giới hạn ký tự của ô (tin nhắn 4000). */
			maxlength?: number;
			disabled?: boolean;
			flat?: boolean;
		}>(),
		{ placeholder: '', sendTitle: 'Gửi', maxlength: undefined, disabled: false, flat: false },
	);

	const emit = defineEmits<{
		'update:modelValue': [value: string];
		send: [];
		/** Khung chat lắng nghe để kéo xuống đáy. */
		focus: [];
		/** Mọi phím, phát TRƯỚC khi xử lý Enter; nơi dùng `preventDefault()` thì Enter không gửi. */
		keydown: [event: KeyboardEvent];
		paste: [event: ClipboardEvent];
		/** Vị trí con trỏ sau khi gõ, bấm hay di chuyển trong ô. */
		caret: [position: number];
	}>();

	const MAX_HEIGHT = 160;

	const field = ref<HTMLTextAreaElement | null>(null);

	function autoGrow(): void {
		const node = field.value;
		if (!node) return;
		node.style.height = 'auto';
		node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`;
	}

	function emitCaret(): void {
		const node = field.value;
		if (node) emit('caret', node.selectionStart ?? node.value.length);
	}

	function onInput(e: Event): void {
		emit('update:modelValue', (e.target as HTMLTextAreaElement).value);
		emitCaret();
	}

	function onKeydown(e: KeyboardEvent): void {
		emit('keydown', e);
		if (e.key !== 'Enter' || e.defaultPrevented) return;
		if (e.shiftKey || e.isComposing) return; // Shift+Enter xuống dòng; Enter của bộ gõ chỉ chốt chữ
		e.preventDefault();
		emit('send');
	}

	/** Đưa con trỏ vào ô, ví dụ khi vừa mở một cuộc trò chuyện. */
	function focus(): void {
		field.value?.focus();
	}

	/** Đặt con trỏ tại `position` (sau khi chèn tên được nhắc). */
	function setCaret(position: number): void {
		void nextTick(() => {
			const node = field.value;
			if (!node) return;
			node.focus();
			node.setSelectionRange(position, position);
			emitCaret();
		});
	}

	defineExpose({ focus, setCaret });

	onMounted(autoGrow);

	// Chiều cao phải co lại khi nơi dùng xoá ô sau lúc gửi, không chỉ khi gõ
	watch(
		() => props.modelValue,
		() => nextTick(autoGrow),
	);
</script>

<template>
	<div :class="['border-t border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800', flat ? '' : 'p-3']" data-chat-composer>
		<slot name="header" />
		<div
			:class="
				flat
					? 'flex items-end gap-2 border-t border-gray-200 px-3 py-2 dark:border-gray-700'
					: 'flex items-end gap-2 rounded-2xl border border-gray-300 bg-gray-50 p-2 pl-3 transition focus-within:border-[var(--color-accent)] focus-within:bg-white focus-within:shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:focus-within:bg-gray-900'
			"
			data-chat-input-row
		>
			<slot name="leading" />
			<!--
				`text-base` (16px) trên mobile, `sm:text-sm` từ 640px trở lên.

				Safari iOS TỰ PHÓNG TO trang khi focus vào ô nhập có font nhỏ hơn 16px — đó là
				nguyên nhân màn hình bị zoom lúc bấm vào ô chat, không phải lỗi layout. Cách sửa
				đúng là nâng cỡ chữ, KHÔNG phải thêm `maximum-scale=1` vào thẻ viewport: làm thế
				là chặn luôn cả thao tác pinch-zoom của người dùng.
			-->
			<textarea
				ref="field"
				:value="modelValue"
				rows="1"
				:placeholder="placeholder"
				:maxlength="maxlength"
				:disabled="disabled"
				class="max-h-40 min-h-[26px] flex-1 resize-none border-0 bg-transparent py-1.5 text-base text-gray-800 placeholder-gray-400 focus:ring-0 focus:outline-none sm:text-sm dark:text-gray-100 dark:placeholder-gray-500"
				@input="onInput"
				@keydown="onKeydown"
				@keyup="emitCaret"
				@click="emitCaret"
				@paste="emit('paste', $event)"
				@focus="emit('focus')"
			/>

			<slot name="trailing">
				<button
					type="button"
					:title="sendTitle"
					:aria-label="sendTitle"
					:disabled="!canSend || disabled"
					class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-accent)] text-white shadow-sm transition hover:brightness-95 active:scale-95 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:shadow-none dark:disabled:bg-gray-700"
					@click="emit('send')"
				>
					<Icon name="heroicons:paper-airplane-solid" class="h-4 w-4 -rotate-45" />
				</button>
			</slot>
		</div>

		<slot name="footer" />
	</div>
</template>
