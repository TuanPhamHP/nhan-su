<script setup lang="ts">
	import type { ChatDirectoryPerson } from '~/utils/chat-people.utils';

	/**
	 * Một người trong danh bạ của Nhắn tin (mục "Đồng nghiệp" ở màn Nhắn tin và khung nhắn nhanh): ảnh, tên, chức vụ hoặc mã
	 * nhân viên. Bấm là nhắn riêng; `busy` là dòng đang mở cuộc, hiện vòng xoay thay cho biểu tượng nhắn.
	 */
	defineProps<{ person: ChatDirectoryPerson; busy?: boolean }>();
</script>

<template>
	<button
		type="button"
		class="group/person flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-gray-50 dark:hover:bg-gray-700/40"
		:aria-label="`Nhắn tin cho ${person.fullName}`"
		:aria-busy="busy ? 'true' : undefined"
		:data-chat-person="person.id"
	>
		<CommonAppAvatar :src="person.avatarUrl" :name="person.fullName" size="sm" />
		<span class="min-w-0 flex-1">
			<span class="block truncate text-sm font-medium text-gray-800 dark:text-gray-100">{{ person.fullName }}</span>
			<span class="block truncate text-xs text-gray-500 dark:text-gray-400">{{ person.hint }}</span>
		</span>
		<Icon v-if="busy" name="heroicons:arrow-path" class="h-4 w-4 shrink-0 animate-spin text-gray-400" data-chat-person-busy />
		<Icon
			v-else
			name="heroicons:chat-bubble-left-right"
			class="h-4 w-4 shrink-0 text-gray-300 transition group-hover/person:text-[var(--color-accent)] dark:text-gray-600"
		/>
	</button>
</template>
