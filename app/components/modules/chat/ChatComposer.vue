<script setup lang="ts">
	/**
	 * Ô soạn dùng chung cho khung Trợ lý (`AgentComposer`) và màn Nhắn tin.
	 *
	 * Enter gửi, Shift+Enter xuống dòng, ô tự cao theo chữ tới 160px. Đang gõ dở bằng bộ gõ (IME) thì Enter chỉ chốt chữ,
	 * không gửi. Nút gửi nằm trong slot `trailing` để nơi dùng thay bằng nút khác (trợ lý đổi thành nút Dừng khi đang trả
	 * lời); slot `footer` cho dòng chữ nhỏ dưới ô.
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
		}>(),
		{ placeholder: '', sendTitle: 'Gửi', maxlength: undefined, disabled: false },
	);

	const emit = defineEmits<{
		'update:modelValue': [value: string];
		send: [];
		/** Khung chat lắng nghe để kéo xuống đáy. */
		focus: [];
	}>();

	const MAX_HEIGHT = 160;

	const field = ref<HTMLTextAreaElement | null>(null);

	function autoGrow(): void {
		const node = field.value;
		if (!node) return;
		node.style.height = 'auto';
		node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`;
	}

	function onInput(e: Event): void {
		emit('update:modelValue', (e.target as HTMLTextAreaElement).value);
	}

	function onEnter(e: KeyboardEvent): void {
		if (e.shiftKey || e.isComposing) return; // Shift+Enter xuống dòng; Enter của bộ gõ chỉ chốt chữ
		e.preventDefault();
		emit('send');
	}

	/** Đưa con trỏ vào ô, ví dụ khi vừa mở một cuộc trò chuyện. */
	function focus(): void {
		field.value?.focus();
	}

	defineExpose({ focus });

	onMounted(autoGrow);

	// Chiều cao phải co lại khi nơi dùng xoá ô sau lúc gửi, không chỉ khi gõ
	watch(
		() => props.modelValue,
		() => nextTick(autoGrow),
	);
</script>

<template>
	<div class="border-t border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800">
		<div
			class="flex items-end gap-2 rounded-2xl border border-gray-300 bg-gray-50 p-2 pl-3 transition focus-within:border-[var(--color-accent)] focus-within:bg-white focus-within:shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:focus-within:bg-gray-900"
		>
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
				@keydown.enter="onEnter"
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
