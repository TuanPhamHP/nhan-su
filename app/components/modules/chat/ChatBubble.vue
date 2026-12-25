<script setup lang="ts">
	/**
	 * Vỏ bong bóng chat dùng chung cho khung Trợ lý (`AgentMessageBubble`) và màn Nhắn tin (`ChatMessageGroup`).
	 *
	 * Chỉ lo hình dáng: căn góc, màu theo người gửi, cỡ chữ và đệm. Nội dung (markdown của trợ lý, chữ thuần của tin
	 * nhắn) do nơi dùng truyền vào slot.
	 *
	 * `max-w-full min-w-0` KHÔNG thừa: cột chứa bong bóng thường `items-start`, nên bong bóng co theo nội dung chứ không
	 * theo cột, và bảng markdown `width: max-content` sẽ đẩy bong bóng vượt khỏi khung (đã thấy thật trên iPhone 13).
	 */
	const props = withDefaults(
		defineProps<{
			/** Tin của chính người đang xem: nền màu thương hiệu, nằm bên phải. */
			mine?: boolean;
			/** `error`: viền đỏ, dùng cho câu báo lỗi của trợ lý. */
			tone?: 'default' | 'error';
			/**
			 * `lg`: trang Trợ lý (khung rộng). `sm`: cửa sổ chat nhanh 400px. `md`: màn Nhắn tin, đệm gọn như Zalo để
			 * một màn hình đọc được nhiều tin.
			 */
			size?: 'sm' | 'md' | 'lg';
			/**
			 * Tin của mình ở màn Nhắn tin (chủ dự án yêu cầu 25/12/2026, như Zalo): nền xanh nhạt, viền mảnh cùng tông, chữ đậm
			 * như tin người khác, để link xanh và tên được nhắc đọc rõ. Khung Trợ lý không bật nên giữ nền màu thương hiệu.
			 */
			soft?: boolean;
		}>(),
		{ mine: false, tone: 'default', size: 'lg', soft: false },
	);

	const sizeClass = computed(
		() =>
			({
				sm: 'px-3 py-2 text-[13px] leading-normal',
				md: 'px-3 py-2 text-sm leading-relaxed',
				lg: 'px-4 py-3 text-sm leading-relaxed',
			})[props.size],
	);

	const toneClass = computed(() => {
		if (props.mine && props.soft) {
			return 'rounded-2xl rounded-br-md border border-blue-200 bg-blue-100 text-gray-800 dark:border-blue-800 dark:bg-blue-900/60 dark:text-gray-50';
		}
		if (props.mine) return 'rounded-2xl rounded-br-md bg-[var(--color-accent)] text-white';
		if (props.tone === 'error') {
			return 'rounded-2xl rounded-tl-md border border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300';
		}
		return 'rounded-2xl rounded-tl-md border border-gray-200 bg-white text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100';
	});
</script>

<template>
	<div :class="['min-w-0 max-w-full break-words shadow-sm', sizeClass, toneClass]">
		<slot />
	</div>
</template>
