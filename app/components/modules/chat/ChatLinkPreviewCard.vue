<script setup lang="ts">
	import type { ChatLinkPreview } from '~/types/chat.types';

	/**
	 * Khung xem trước link trong bong bóng, dưới chữ (bridge mục 2.13, như Zalo): ảnh to phía trên (`object-cover`, giữ sẵn chỗ
	 * theo tỉ lệ 1,91:1 của ảnh xem trước thường gặp, cao tối đa 200px, nên khung không nhảy khi ảnh tải xong), rồi tiêu đề đậm
	 * tối đa hai dòng, mô tả tối đa hai dòng, tên trang màu link. Bấm khung mở `url` ở tab mới. Khung rộng hết bong bóng; bong
	 * bóng của tin có xem trước rộng cố định 360px, tối đa bằng chỗ còn lại (`ChatMessageItem`).
	 *
	 * Ảnh lấy thẳng từ trang gốc (máy chủ không tải về, chỗ chốt 60) với `referrerpolicy="no-referrer"`; ảnh lỗi thì bỏ phần
	 * ảnh, giữ chữ. Tiêu đề, mô tả là chữ thuần, hiện bằng nội suy, không dùng `v-html`. Tin của mình (bong bóng xanh nhạt) và
	 * tin người khác có nền khung riêng để đọc rõ, cả chế độ tối.
	 */
	const props = defineProps<{ preview: ChatLinkPreview; mine: boolean }>();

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
	<a
		:href="preview.url"
		target="_blank"
		rel="noopener noreferrer"
		:class="[
			'mt-2 block w-full overflow-hidden rounded-xl border transition hover:brightness-[0.98]',
			mine
				? 'border-blue-200 bg-white/80 dark:border-blue-800 dark:bg-blue-950/50'
				: 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/50',
		]"
		:title="preview.url"
		data-chat-link-preview
	>
		<img
			v-if="preview.imageUrl && !imageFailed"
			:src="preview.imageUrl"
			alt=""
			referrerpolicy="no-referrer"
			loading="lazy"
			class="block aspect-[1.91/1] max-h-[200px] w-full bg-gray-100 object-cover dark:bg-gray-800"
			data-chat-link-preview-image
			@error="imageFailed = true"
		/>
		<span class="block space-y-0.5 px-3 py-2">
			<!-- `line-clamp-2` tự đặt `display: -webkit-box`; thêm `block` là mất cắt dòng. -->
			<span v-if="preview.title" class="line-clamp-2 text-sm font-semibold text-gray-900 dark:text-gray-50" data-chat-link-preview-title>
				{{ preview.title }}
			</span>
			<span v-if="preview.description" class="line-clamp-2 text-xs text-gray-600 dark:text-gray-300" data-chat-link-preview-description>
				{{ preview.description }}
			</span>
			<span class="block truncate text-xs text-blue-600 dark:text-blue-300">{{ preview.siteName || host }}</span>
		</span>
	</a>
</template>
