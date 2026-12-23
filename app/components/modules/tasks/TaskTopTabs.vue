<script setup lang="ts">
	/**
	 * Hai thẻ trên cùng của trang Công việc (bridge tasks mục 22.2, 23/12/2026): **Việc của tôi** (`/cong-viec`) và **Dự án**
	 * (`/cong-viec/du-an`, kể cả trang một dự án). Đặt ngay sau tiêu đề trang bằng slot `after-title` của `UiPageHeader`.
	 *
	 * Thẻ Việc của tôi luôn mang `scope` (phạm vi lần cuối, kể cả `scope=my`): vào `/cong-viec` trần thì trang mở lại chỗ
	 * xem lần trước, có thể là một dự án, còn bấm thẻ này là vào Việc của tôi thật.
	 */
	defineProps<{ active: 'mine' | 'projects' }>();

	const lastPlace = useTaskLastPlace();
	const mineLink = computed(() => lastPlace.myLink());

	const tabClass = (on: boolean) =>
		on
			? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white'
			: 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white';
</script>

<template>
	<nav class="flex shrink-0 rounded-lg bg-gray-100 p-0.5 text-sm dark:bg-gray-800" aria-label="Công việc" data-tour="task-top-tabs">
		<NuxtLink
			:to="mineLink"
			class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
			:class="tabClass(active === 'mine')"
			:aria-current="active === 'mine' ? 'page' : undefined"
			data-testid="task-top-mine"
		>
			<Icon name="heroicons:user-circle" class="h-4 w-4" aria-hidden="true" />Việc của tôi
		</NuxtLink>
		<NuxtLink
			to="/cong-viec/du-an"
			class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
			:class="tabClass(active === 'projects')"
			:aria-current="active === 'projects' ? 'page' : undefined"
			data-testid="task-top-projects"
		>
			<Icon name="heroicons:folder" class="h-4 w-4" aria-hidden="true" />Dự án
		</NuxtLink>
	</nav>
</template>
