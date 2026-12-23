<script setup lang="ts">
	import type { TaskPersonalScope } from '~/utils/task-nav';

	/**
	 * Thanh phạm vi của Việc của tôi: Tôi làm, Tôi giao, Tôi theo dõi, Tôi nghiệm thu (kèm số việc đang chờ), Phòng của
	 * tôi (người xem được việc của phòng). Nằm đầu hàng lọc của `TaskWorkspace`, cùng hàng với ô tìm và các ô lọc; lúc
	 * phạm vi chưa sẵn sàng (phòng đang tải) thì trang đặt nó đứng riêng.
	 *
	 * Từ 23/12/2026 không còn ô chọn dự án: việc của một dự án nằm ở thẻ Việc của trang dự án (thẻ Dự án trên cùng).
	 */
	defineProps<{
		scope: TaskPersonalScope;
		showDept: boolean;
		deptOptions: Array<{ value: string; label: string }>;
		selectedDept: number | null;
		/** Số việc đang chờ người xem nghiệm thu, hiện cạnh thẻ Tôi nghiệm thu. */
		reviewCount?: number;
	}>();
	const emit = defineEmits<{
		scope: [scope: TaskPersonalScope];
		dept: [value: string | number | undefined];
	}>();

	const PERSONAL: Array<{ key: TaskPersonalScope; label: string }> = [
		{ key: 'my', label: 'Tôi làm' },
		{ key: 'assigned', label: 'Tôi giao' },
		{ key: 'watching', label: 'Tôi theo dõi' },
	];

	const tabClass = (active: boolean) =>
		active
			? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white'
			: 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white';
</script>

<template>
	<div class="flex max-w-full flex-wrap items-center gap-2" data-tour="task-scope">
		<div class="flex max-w-full overflow-x-auto rounded-lg bg-gray-100 p-0.5 text-sm dark:bg-gray-800" role="tablist" aria-label="Phạm vi">
			<button
				v-for="t in PERSONAL"
				:key="t.key"
				type="button"
				role="tab"
				:aria-selected="scope === t.key"
				class="h-8 shrink-0 rounded-md px-3 font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
				:class="tabClass(scope === t.key)"
				:data-testid="`task-scope-${t.key}`"
				@click="emit('scope', t.key)"
			>
				{{ t.label }}
			</button>
			<button
				type="button"
				role="tab"
				:aria-selected="scope === 'review'"
				class="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
				:class="tabClass(scope === 'review')"
				data-testid="task-scope-review"
				@click="emit('scope', 'review')"
			>
				Tôi nghiệm thu
				<span
					v-if="reviewCount"
					class="min-w-[1.25rem] rounded-full bg-violet-600 px-1.5 text-center text-xs leading-5 text-white"
					:aria-label="`${reviewCount} việc đang chờ`"
				>
					{{ reviewCount }}
				</span>
			</button>
			<button
				v-if="showDept"
				type="button"
				role="tab"
				:aria-selected="scope === 'dept'"
				class="flex h-8 shrink-0 items-center gap-1 rounded-md px-3 font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
				:class="tabClass(scope === 'dept')"
				data-testid="task-scope-dept"
				@click="emit('scope', 'dept')"
			>
				<Icon name="heroicons:user-group" class="h-4 w-4" aria-hidden="true" />Phòng của tôi
			</button>
		</div>
		<UiSelect
			v-if="scope === 'dept' && deptOptions.length > 1"
			class="w-48"
			size="sm"
			:model-value="selectedDept ? String(selectedDept) : ''"
			:options="deptOptions"
			searchable
			@update:model-value="v => emit('dept', v)"
		/>
	</div>
</template>
