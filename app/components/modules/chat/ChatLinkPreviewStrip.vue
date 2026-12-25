<script setup lang="ts">
	import type { ChatLinkPreview } from '~/types/chat.types';

	/**
	 * Khung xem trước link trong ô soạn (bridge mục 2.13, như Zalo): ảnh nhỏ bên trái (nếu có), tiêu đề đậm một dòng, mô tả
	 * tối đa hai dòng, tên trang màu link, nút x bên phải. Bấm x thì tin gửi đi không kèm xem trước. Chữ hiện bằng nội suy,
	 * ảnh lấy thẳng từ trang gốc (`referrerpolicy="no-referrer"`), ảnh lỗi thì bỏ phần ảnh.
	 */
	const props = defineProps<{ preview: ChatLinkPreview }>();
	const emit = defineEmits<{ dismiss: [] }>();

	const imageFailed = ref(false);
	watch(
		() => props.preview.imageUrl,
		() => (imageFailed.value = false),
	);
	const host = computed(() => {
		try {
			return new URL(props.preview.url).hostname;
		} catch {
			return props.preview.url;
		}
	});
</script>

<template>
	<div
		class="flex items-start gap-2.5 rounded-xl border border-gray-200 bg-gray-50 p-2 dark:border-gray-700 dark:bg-gray-900/60"
		data-chat-composer-link-preview
	>
		<img
			v-if="preview.imageUrl && !imageFailed"
			:src="preview.imageUrl"
			alt=""
			referrerpolicy="no-referrer"
			loading="lazy"
			class="h-12 w-12 shrink-0 rounded-lg object-cover"
			data-chat-link-preview-image
			@error="imageFailed = true"
		/>
		<div class="min-w-0 flex-1">
			<p v-if="preview.title" class="truncate text-sm font-semibold text-gray-900 dark:text-gray-50">{{ preview.title }}</p>
			<p v-if="preview.description" class="line-clamp-2 text-xs text-gray-600 dark:text-gray-300">{{ preview.description }}</p>
			<p class="truncate text-xs text-blue-600 dark:text-blue-300">{{ preview.siteName || host }}</p>
		</div>
		<button
			type="button"
			class="shrink-0 rounded-full p-1 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
			title="Không kèm xem trước link"
			aria-label="Không kèm xem trước link"
			data-chat-link-preview-dismiss
			@click="emit('dismiss')"
		>
			<Icon name="heroicons:x-mark" class="h-4 w-4" />
		</button>
	</div>
</template>
