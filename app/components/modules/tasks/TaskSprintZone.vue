<script setup lang="ts">
	import TaskStatusBadge from '~/components/modules/tasks/TaskStatusBadge.vue';
	import type { SortableDropEvent } from '~/composables/useSortableList';
	import type { TaskListItem } from '~/types/tasks.types';
	import { DUE_TONE_CLASS, dueTone, taskDueText, taskPointsText, statusName } from '~/utils/tasks.utils';

	/**
	 * Một vùng thả của màn Việc chờ xếp và Đợt: một đợt, hoặc khối Việc chờ xếp. Mỗi vùng giữ một thể
	 * hiện SortableJS (qua `useSortableList`), cùng nhóm với các vùng khác nên kéo việc qua lại được.
	 * Mọi dòng có menu "Đưa vào đợt" thay cho kéo (bàn phím, màn cảm ứng).
	 *
	 * Việc có việc con có mũi tên và chip "xong/tổng", mặc định gập (kiểu màn Backlog của Jira). Mở thì việc con hiện thụt
	 * lề dưới việc; dòng việc con không có `data-sortable-id` nên không kéo được, không có menu Đưa vào đợt (việc con theo
	 * đợt của việc cha). Trạng thái mở, việc con đã tải do trang giữ theo id việc cha, nên kéo việc cha sang khối khác thì
	 * phần đã mở đi theo.
	 */
	const props = withDefaults(
		defineProps<{
			/** `backlog` hoặc `s-<id đợt>`. */
			zone: string;
			tasks: TaskListItem[];
			group: string;
			today: string;
			/** Nơi chuyển tới được (đợt chưa đóng, Việc chờ xếp), trừ chính vùng này. */
			targets: Array<{ key: string; label: string }>;
			disabled?: boolean;
			activeCode?: string | null;
			emptyText: string;
			/** Việc cha đang mở việc con, việc con đã tải, đang tải, tải hỏng (theo id việc cha). */
			openKids?: ReadonlySet<number>;
			kids?: ReadonlyMap<number, TaskListItem[]>;
			kidsLoading?: ReadonlySet<number>;
			kidsError?: ReadonlySet<number>;
		}>(),
		{ disabled: false, activeCode: null, openKids: () => new Set(), kids: () => new Map(), kidsLoading: () => new Set(), kidsError: () => new Set() },
	);
	const emit = defineEmits<{
		drop: [event: SortableDropEvent];
		open: [task: TaskListItem];
		moveTo: [task: TaskListItem, key: string];
		toggleKids: [task: TaskListItem];
		retryKids: [task: TaskListItem];
	}>();
	const KIDS_CHIP =
		'inline-flex shrink-0 items-center gap-0.5 rounded bg-gray-100 px-1 text-[11px] font-medium leading-4 text-gray-600 dark:bg-gray-800 dark:text-gray-300';

	const listRef = ref<HTMLElement | null>(null);
	useSortableList(listRef, {
		group: props.group,
		disabled: () => props.disabled,
		onDrop: e => emit('drop', e),
	});

	const menuFor = ref<number | null>(null);
	const menuTargets = computed(() => props.targets.filter(x => x.key !== props.zone));
	function pick(t: TaskListItem, key: string) {
		menuFor.value = null;
		emit('moveTo', t, key);
	}
	function onDocPointer(e: PointerEvent) {
		if (menuFor.value == null) return;
		if (!(e.target as HTMLElement).closest?.('[data-sprint-menu]')) menuFor.value = null;
	}
	onMounted(() => document.addEventListener('pointerdown', onDocPointer));
	onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointer));
</script>

<template>
	<div ref="listRef" :data-sortable-zone="zone" class="flex min-h-[3rem] flex-col gap-1.5 p-2" :data-testid="`sprint-zone-${zone}`">
		<template v-for="t in tasks" :key="t.id">
			<div
				:data-sortable-id="t.id"
				:data-task-code="t.code"
				class="flex items-center gap-2 rounded-lg border bg-white py-2 pl-1 pr-2.5 text-sm shadow-sm dark:bg-gray-900"
				:class="[activeCode === t.code ? 'border-brand-500 ring-1 ring-brand-500' : 'border-gray-200 dark:border-gray-700', disabled ? '' : 'cursor-grab']"
			>
				<!--
					Mũi tên mở việc con: 32px cho ngón tay. Việc không có việc con giữ chỗ để các dòng thẳng hàng ở màn rộng; điện
					thoại chỉ chừa một khoảng nhỏ, nhường bề ngang cho tên việc.
				-->
				<button
					v-if="t.subtasks.total > 0"
					type="button"
					class="flex h-8 w-8 shrink-0 items-center justify-center rounded text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
					:aria-expanded="openKids.has(t.id)"
					:aria-label="`${openKids.has(t.id) ? 'Gập' : 'Mở'} việc con của ${t.code}`"
					data-no-drag
					data-testid="sprint-subtask-toggle"
					@click="emit('toggleKids', t)"
				>
					<Icon name="heroicons:chevron-down" class="h-5 w-5 transition-transform" :class="openKids.has(t.id) ? '' : '-rotate-90'" aria-hidden="true" />
				</button>
				<span v-else class="w-0.5 shrink-0 sm:w-8" aria-hidden="true" />
				<span v-if="t.dependencies?.late" class="h-2 w-2 shrink-0 rounded-full bg-rose-500" title="Việc này đang chờ một việc bị trễ" />
				<button
					type="button"
					class="min-w-0 flex-1 text-left focus:outline-none focus:ring-2 focus:ring-brand-500"
					@click="emit('open', t)"
				>
					<span class="mr-1 text-xs font-semibold text-gray-500 dark:text-gray-400">{{ t.code }}</span>
					<span class="text-gray-900 dark:text-gray-100">{{ t.title }}</span>
					<span class="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px]">
						<span
							v-if="t.subtasks.total > 0"
							:class="KIDS_CHIP"
							:title="`${t.subtasks.done}/${t.subtasks.total} việc con đã xong`"
							data-testid="sprint-subtask-count"
						>
							<Icon name="heroicons:arrow-turn-down-right" class="h-3 w-3" aria-hidden="true" />{{ t.subtasks.done }}/{{ t.subtasks.total }}<span class="sr-only"> việc con đã xong</span>
						</span>
						<span :class="DUE_TONE_CLASS[dueTone(t, today)]">{{ taskDueText(t, today) }}</span>
						<span v-if="t.group" class="text-gray-500">{{ t.group.name }}</span>
						<span v-if="t.sprintMoveCount" class="text-orange-700 dark:text-orange-400" data-testid="task-sprint-moves">chuyển đợt {{ t.sprintMoveCount }} lần</span>
						<span v-if="t.addedAfterSprintStart" class="text-gray-500">thêm khi đợt đã chạy</span>
					</span>
				</button>
				<TaskStatusBadge class="hidden sm:inline-flex" :status="t.status" :label="statusName(t)" />
				<span class="w-14 shrink-0 whitespace-nowrap text-right text-xs font-medium text-gray-600 dark:text-gray-300" :title="t.points == null ? 'Chưa có điểm, tính 0 điểm' : `${t.points} điểm`">{{ taskPointsText(t.points) }}</span>
				<CommonAppAvatar :src="t.assignee.avatarUrl" :name="t.assignee.fullName" size="xs" :title="t.assignee.fullName" />
				<div v-if="!disabled && menuTargets.length" class="relative" data-no-drag data-sprint-menu>
					<button
						type="button"
						class="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
						:aria-label="`Đưa ${t.code} vào đợt`"
						aria-haspopup="menu"
						:aria-expanded="menuFor === t.id"
						:data-testid="`sprint-menu-${t.code}`"
						@click="menuFor = menuFor === t.id ? null : t.id"
					>
						<Icon name="heroicons:arrows-right-left" class="h-4 w-4" />
					</button>
					<div
						v-if="menuFor === t.id"
						role="menu"
						class="absolute right-0 top-full z-30 mt-1 w-56 rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900"
					>
						<p class="px-3 py-1 text-xs text-gray-500">Đưa vào đợt</p>
						<button
							v-for="x in menuTargets"
							:key="x.key"
							type="button"
							role="menuitem"
							class="block w-full px-3 py-2 text-left text-gray-700 hover:bg-gray-50 focus:bg-gray-100 focus:outline-none dark:text-gray-200 dark:hover:bg-gray-800"
							@click="pick(t, x.key)"
						>
							{{ x.label }}
						</button>
					</div>
				</div>
			</div>
			<!-- Việc con: không kéo được (không có data-sortable-id, chặn bằng data-no-drag), không có menu Đưa vào đợt. -->
			<div
				v-if="openKids.has(t.id)"
				class="ml-5 flex flex-col gap-1 border-l-2 border-gray-200 pl-2 dark:border-gray-700"
				data-no-drag
				:data-testid="`sprint-kids-${t.code}`"
			>
				<p v-if="kidsError.has(t.id)" class="px-2 py-1.5 text-xs text-rose-700 dark:text-rose-300" data-testid="sprint-kids-error">
					Chưa tải được việc con.
					<button type="button" class="font-medium underline" @click="emit('retryKids', t)">Thử lại</button>
				</p>
				<p v-else-if="!kids.has(t.id)" class="px-2 py-1.5 text-xs text-gray-500 dark:text-gray-400" aria-busy="true">Đang tải việc con…</p>
				<p v-else-if="!kids.get(t.id)!.length" class="px-2 py-1.5 text-xs text-gray-500 dark:text-gray-400">Không có việc con.</p>
				<div
					v-for="k in kids.get(t.id) ?? []"
					:key="k.id"
					:data-kid-code="k.code"
					class="flex items-center gap-2 rounded-md border bg-white px-2 py-1.5 text-sm dark:bg-gray-900"
					:class="activeCode === k.code ? 'border-brand-500 ring-1 ring-brand-500' : 'border-gray-100 dark:border-gray-800'"
					data-testid="sprint-kid-row"
				>
					<Icon name="heroicons:arrow-turn-down-right" class="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
					<button type="button" class="min-w-0 flex-1 text-left focus:outline-none focus:ring-2 focus:ring-brand-500" @click="emit('open', k)">
						<span class="mr-1 text-xs font-semibold text-gray-500 dark:text-gray-400">{{ k.code }}</span>
						<span class="text-gray-800 dark:text-gray-200">{{ k.title }}</span>
					</button>
					<TaskStatusBadge class="hidden sm:inline-flex" :status="k.status" :label="statusName(k)" />
					<span class="w-14 shrink-0 whitespace-nowrap text-right text-xs font-medium text-gray-600 dark:text-gray-300">{{ taskPointsText(k.points) }}</span>
					<CommonAppAvatar :src="k.assignee.avatarUrl" :name="k.assignee.fullName" size="xs" :title="k.assignee.fullName" />
				</div>
			</div>
		</template>
		<p v-if="!tasks.length" class="py-3 text-center text-xs text-gray-400 dark:text-gray-500" data-no-drag>{{ emptyText }}</p>
	</div>
</template>
