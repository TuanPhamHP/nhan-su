<script setup lang="ts">
	import type { ChatPickerPerson } from '~/utils/chat-people.utils';

	/**
	 * Một dòng của bộ chọn người (`ChatMemberPicker`, thiết kế mục 23.3): ô tích tròn, ảnh, tên, dòng phụ "phòng · chức vụ".
	 * Bấm cả dòng là chọn hoặc bỏ. Người đã ở nhóm (`locked`) hiện mờ, tích sẵn, ghi "Đã ở nhóm", bấm không làm gì.
	 */
	defineProps<{ person: ChatPickerPerson; checked: boolean; locked: boolean }>();

	const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
	<button
		type="button"
		role="checkbox"
		:aria-checked="checked"
		:aria-disabled="locked ? 'true' : undefined"
		:class="[
			'flex w-full items-center gap-3 px-4 py-1.5 text-left transition sm:px-5',
			locked ? 'cursor-default opacity-60' : 'hover:bg-gray-50 dark:hover:bg-gray-800',
		]"
		:data-chat-picker-person="person.id"
		:data-locked="locked ? 'true' : undefined"
		@click="!locked && emit('toggle')"
	>
		<span
			:class="[
				'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition',
				locked
					? 'border-gray-300 bg-gray-300 text-white dark:border-gray-600 dark:bg-gray-600'
					: checked
						? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-white'
						: 'border-gray-300 dark:border-gray-500',
			]"
			aria-hidden="true"
		>
			<Icon v-if="checked" name="heroicons:check-16-solid" class="h-3.5 w-3.5" />
		</span>
		<CommonAppAvatar :src="person.avatarUrl" :name="person.fullName" size="md" />
		<span class="min-w-0 flex-1">
			<span class="block truncate text-sm font-medium text-gray-800 dark:text-gray-100">{{ person.fullName }}</span>
			<span class="block truncate text-xs text-gray-500 dark:text-gray-400">{{ locked ? 'Đã ở nhóm' : person.hint }}</span>
		</span>
	</button>
</template>
