<script setup lang="ts">
	import TaskCard from '~/components/modules/tasks/TaskCard.vue';
	import type { SortableDropEvent } from '~/composables/useSortableList';
	import type { TaskListItem, TaskStatus, TaskTransitionOption } from '~/types/tasks.types';
	import { STATUS_TONE } from '~/utils/tasks.utils';

	/**
	 * Một cột của bảng việc. Mỗi cột giữ một thể hiện SortableJS riêng (qua `useSortableList`), cùng
	 * nhóm với các cột khác nên kéo qua lại được.
	 *
	 * `blockedReason` có giá trị khi đang kéo một thẻ không thả được vào cột này: cột mờ đi và hiện
	 * câu lý do ngay trong cột (lấy từ `columnRules` của thẻ đang kéo).
	 */
	const props = defineProps<{
		/**
		 * Khoá cột: mã nhóm (`TODO`…) ở bảng trộn, `ws-<id trạng thái>` ở bảng của một dự án (mỗi cột một trạng thái quy
		 * trình, bridge mục 34.4). Là vùng thả của SortableJS.
		 */
		columnKey: string;
		/** Nhóm của cột: quyết màu đầu cột. */
		status: TaskStatus;
		label: string;
		/** Thẻ hiện tên trạng thái quy trình (bảng trộn, cột là nhóm). */
		showStatus?: boolean;
		total: number;
		tasks: TaskListItem[];
		today: string;
		group: string;
		blockedReason: string | null;
		/** Đang kéo một thẻ từ chính cột này. */
		isSource: boolean;
		reorder: boolean;
		activeCode?: string | null;
		disabled?: boolean;
		/** Giới hạn số thẻ của cột (lô 2); vượt thì đầu cột báo đỏ, vẫn thả được. */
		wipLimit?: number | null;
	}>();

	const overLimit = computed(() => props.wipLimit != null && props.total > props.wipLimit);

	const emit = defineEmits<{
		dragStart: [id: number];
		dragEnd: [];
		drop: [event: SortableDropEvent];
		open: [task: TaskListItem];
		transition: [task: TaskListItem, tr: TaskTransitionOption];
		moveTop: [task: TaskListItem];
		moveBottom: [task: TaskListItem];
		changeDue: [task: TaskListItem];
		reassign: [task: TaskListItem];
	}>();

	const listRef = ref<HTMLElement | null>(null);

	useSortableList(listRef, {
		group: props.group,
		disabled: () => !!props.disabled,
		onStart: id => emit('dragStart', id),
		onEnd: () => emit('dragEnd'),
		onDrop: e => emit('drop', e),
	});
</script>

<template>
	<section
		class="relative flex w-[78vw] max-w-[20rem] shrink-0 snap-start flex-col border-x border-gray-200/70 bg-gray-50 transition-opacity sm:min-h-0 sm:w-auto sm:min-w-[16rem] sm:max-w-none sm:flex-1 sm:basis-0 dark:border-gray-700/50 dark:bg-gray-800/40"
		:class="blockedReason ? 'opacity-50' : ''"
		:aria-label="`Cột ${label}, ${total} việc`"
		:data-column="columnKey"
	>
		<header class="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
			<h3
				class="inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-semibold ring-1 ring-inset"
				:class="STATUS_TONE[status].badge"
				:data-testid="`column-title-${columnKey}`"
			>
				<span class="h-2 w-2 rounded-full" :class="STATUS_TONE[status].dot" aria-hidden="true" />
				{{ label }}
			</h3>
			<span
				class="rounded-full px-2 py-0.5 text-xs font-medium"
				:class="
					overLimit
						? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
						: 'bg-white border text-gray-600 dark:bg-gray-900 dark:text-gray-300'
				"
				:title="wipLimit != null ? `Giới hạn ${wipLimit} thẻ` : undefined"
				:data-testid="`column-count-${columnKey}`"
			>
				{{ total }}<template v-if="wipLimit != null">/{{ wipLimit }}</template>
			</span>
		</header>
		<p v-if="overLimit" class="mx-3 mb-2 text-xs text-rose-600 dark:text-rose-400" data-testid="column-wip-over">
			Vượt giới hạn {{ wipLimit }} thẻ, nên làm xong bớt trước khi nhận thêm.
		</p>

		<p
			v-if="blockedReason"
			data-testid="column-blocked-reason"
			class="mx-3 mb-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs leading-snug text-rose-700 dark:border-rose-800 dark:bg-rose-900/30 dark:text-rose-300"
		>
			{{ blockedReason }}
		</p>

		<div
			ref="listRef"
			:data-sortable-zone="columnKey"
			class="flex min-h-[4rem] flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3 sm:min-h-0"
		>
			<TaskCard
				v-for="t in tasks"
				:key="t.id"
				:task="t"
				:today="today"
				:active="activeCode === t.code"
				:reorder="reorder"
				@open="emit('open', t)"
				:show-status="showStatus"
				@transition="tr => emit('transition', t, tr)"
				@move-top="emit('moveTop', t)"
				@move-bottom="emit('moveBottom', t)"
				@change-due="emit('changeDue', t)"
				@reassign="emit('reassign', t)"
			/>
			<p
				v-if="!tasks.length && !isSource"
				class="py-4 text-center text-xs text-gray-400 dark:text-gray-500"
				data-no-drag
			>
				Chưa có việc
			</p>
			<!--
				Chân cột (ô Thêm việc, "Còn n việc") dính đáy khung cuộn của cột: cột dài thì luôn thấy ô thêm việc
				mà không phải cuộn hết, cột ngắn thì nằm ngay dưới thẻ cuối. Nền cùng màu cột để thẻ cuộn qua sau
				không lộ ra. Không có gì để hiện thì ẩn hẳn (`empty:hidden`), khỏi chừa một khoảng trống.
				`-bottom-3`: trình duyệt tính mép dính trừ phần đệm dưới `pb-3` của khung cuộn, `bottom-0` thì chân
				cột dừng cách đáy 12px và thẻ lộ ra ở khe đó.
			-->
			<div
				data-no-drag
				class="sticky -bottom-3 z-10 -mx-3 -mb-3 space-y-2 bg-gray-50 px-3 pb-3 pt-1 empty:hidden dark:bg-gray-900"
			>
				<slot name="footer" />
			</div>
		</div>
	</section>
</template>
