<script setup lang="ts">
	import { clearLegacyTaskLastPlace } from '~/utils/task-nav';

	/**
	 * Hai thẻ trên cùng của trang Công việc (bridge tasks mục 22.2): **Dự án** (`/cong-viec/du-an`, kể cả trang một dự án)
	 * đứng trước, **Việc của tôi** (`/cong-viec`) đứng sau. Đặt ngay sau tiêu đề trang bằng slot `after-title` của
	 * `UiPageHeader`. Mục Công việc ở thanh bên mở thẻ Dự án.
	 */
	defineProps<{ active: 'mine' | 'projects' }>();

	// Bản đầu (23/12/2026) nhớ chỗ xem lần trước trong `localStorage`; đã bỏ, dọn khoá còn sót trên máy người dùng.
	onMounted(() => clearLegacyTaskLastPlace(typeof localStorage === 'undefined' ? null : localStorage));

	const tabClass = (on: boolean) =>
		on
			? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white'
			: 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white';
</script>

<template>
	<nav class="flex shrink-0 rounded-lg bg-gray-100 p-0.5 text-sm dark:bg-gray-800" aria-label="Công việc" data-tour="task-top-tabs">
		<NuxtLink
			to="/cong-viec/du-an"
			class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
			:class="tabClass(active === 'projects')"
			:aria-current="active === 'projects' ? 'page' : undefined"
			data-testid="task-top-projects"
		>
			<Icon name="heroicons:folder" class="h-4 w-4" aria-hidden="true" />Dự án
		</NuxtLink>
		<NuxtLink
			to="/cong-viec"
			class="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
			:class="tabClass(active === 'mine')"
			:aria-current="active === 'mine' ? 'page' : undefined"
			data-testid="task-top-mine"
		>
			<Icon name="heroicons:user-circle" class="h-4 w-4" aria-hidden="true" />Việc của tôi
		</NuxtLink>
	</nav>
</template>
