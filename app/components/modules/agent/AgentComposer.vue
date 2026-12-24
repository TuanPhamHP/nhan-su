<script setup lang="ts">
	import ChatComposer from '~/components/modules/chat/ChatComposer.vue';

	/**
	 * Ô hỏi trợ lý: ô soạn dùng chung (`ChatComposer`, cũng dùng ở màn Nhắn tin) cộng hai thứ riêng của trợ lý: nút Dừng
	 * thay nút gửi khi đang trả lời, và dòng nhắc độ tin cậy dưới ô.
	 */
	defineProps<{
		modelValue: string;
		sending: boolean;
		canSend: boolean;
	}>();

	const emit = defineEmits<{
		'update:modelValue': [value: string];
		send: [];
		stop: [];
		/** Khung chat lắng nghe để kéo xuống đáy — xem AgentChatPanel. */
		focus: [];
	}>();
</script>

<template>
	<ChatComposer
		:model-value="modelValue"
		:can-send="canSend"
		placeholder="Nhập câu hỏi cho trợ lý…"
		send-title="Gửi câu hỏi"
		@update:model-value="emit('update:modelValue', $event)"
		@send="emit('send')"
		@focus="emit('focus')"
	>
		<template v-if="sending" #trailing>
			<button
				type="button"
				title="Dừng trả lời"
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gray-200 text-gray-700 transition hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
				@click="emit('stop')"
			>
				<Icon name="heroicons:stop-solid" class="h-4 w-4" />
			</button>
		</template>

		<!--
			Chỉ giữ dòng cảnh báo độ tin cậy. Phần hướng dẫn phím (Enter / Shift+Enter) đã bỏ:
			trên điện thoại nó vô nghĩa mà vẫn chiếm hai dòng, đẩy ô nhập lên sát mép màn hình.
		-->
		<template #footer>
			<p class="mt-1.5 px-1 text-[11px] text-gray-400 dark:text-gray-500">
				Trợ lý có thể nhầm, hãy đối chiếu số liệu quan trọng.
			</p>
		</template>
	</ChatComposer>
</template>
