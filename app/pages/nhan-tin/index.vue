<script setup lang="ts">
	/** `/nhan-tin` chưa chọn cuộc nào: máy tính hiện lời mời ở cột phải, điện thoại chỉ thấy danh sách (trang cha). */
	definePageMeta({ title: 'Nhắn tin' });
</script>

<template>
	<div class="flex flex-1 flex-col items-center justify-center gap-3 bg-gray-50 px-6 text-center dark:bg-gray-900/30">
		<div class="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-nav-active-bg)] text-[var(--color-nav-active-text)] dark:bg-gray-700 dark:text-gray-200">
			<Icon name="heroicons:chat-bubble-left-right" class="h-7 w-7" />
		</div>
		<p class="text-sm font-medium text-gray-700 dark:text-gray-200">Chọn một cuộc trò chuyện để bắt đầu</p>
		<p class="max-w-xs text-xs text-gray-500 dark:text-gray-400">
			Bấm vào một đồng nghiệp ở cột bên trái để nhắn riêng, hoặc tạo nhóm bằng nút ở đầu danh sách.
		</p>
	</div>
</template>
