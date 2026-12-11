<script setup lang="ts">
	import type { TaskListItem, TaskTransitionOption } from '~/types/tasks.types';
	import { STATUS_TONE, TASK_BADGE, statusName, transitionLabel } from '~/utils/tasks.utils';

	/**
	 * Nút trạng thái của việc (ảnh 1 của người dùng, menu Jira): nhãn tên trạng thái quy trình tô màu theo nhóm, bấm mở menu
	 * các bước người xem bấm được ngay ("Bắt đầu làm việc → IN PROGRESS"), cuối menu "Xem quy trình". Danh sách bước lấy
	 * nguyên `transitions` máy chủ trả, giao diện không tự tính ai được bấm.
	 *
	 * `readOnly` (module chỉ xem): menu chỉ còn "Xem quy trình".
	 */
	const props = withDefaults(
		defineProps<{
			task: TaskListItem;
			readOnly?: boolean;
			/** Rộng bằng ô chứa (cột Trạng thái của Danh sách). */
			fill?: boolean;
			/** Thấp 20px trong bảng Danh sách. */
			mini?: boolean;
		}>(),
		{ readOnly: false, fill: false, mini: false },
	);
	const emit = defineEmits<{ transition: [tr: TaskTransitionOption] }>();

	const actions = useTaskActions();
	const open = ref(false);
	const pos = ref({ x: 0, y: 0 });
	const triggerRef = ref<HTMLButtonElement | null>(null);
	const menuRef = ref<HTMLElement | null>(null);
	const MENU_W = 300;

	const options = computed(() => (props.readOnly ? [] : (props.task.transitions ?? [])));
	const tone = computed(() => STATUS_TONE[props.task.status] ?? STATUS_TONE.TODO);

	function toggle() {
		if (open.value) return close();
		const rect = triggerRef.value?.getBoundingClientRect();
		if (!rect) return;
		const maxX = window.innerWidth - MENU_W - 8;
		pos.value = { x: Math.max(8, Math.min(rect.left, maxX)), y: rect.bottom + 4 };
		open.value = true;
		nextTick(() => {
			const el = menuRef.value;
			if (!el) return;
			const box = el.getBoundingClientRect();
			if (box.bottom > window.innerHeight - 8) pos.value.y = Math.max(8, rect.top - box.height - 4);
			el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
		});
	}

	function close(returnFocus = true) {
		open.value = false;
		if (returnFocus) triggerRef.value?.focus();
	}

	function pick(tr: TaskTransitionOption) {
		close();
		emit('transition', tr);
	}

	function viewWorkflow() {
		close(false);
		actions.viewWorkflow(props.task);
	}

	function onKeydown(e: KeyboardEvent) {
		const items = Array.from(menuRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
		const idx = items.indexOf(document.activeElement as HTMLElement);
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close();
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			items[(idx + 1) % items.length]?.focus();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			items[(idx - 1 + items.length) % items.length]?.focus();
		} else if (e.key === 'Tab') {
			close(false);
		}
	}

	function onDocPointer(e: PointerEvent) {
		if (!open.value) return;
		const t = e.target as Node;
		if (menuRef.value?.contains(t) || triggerRef.value?.contains(t)) return;
		close(false);
	}
	onMounted(() => document.addEventListener('pointerdown', onDocPointer));
	onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointer));
	useEscapeLayer(() => open.value, () => close());

	const ITEM =
		'flex w-full items-center gap-1.5 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 focus:bg-gray-100 focus:outline-none dark:text-gray-200 dark:hover:bg-gray-800 dark:focus:bg-gray-800';
</script>

<template>
	<button
		ref="triggerRef"
		type="button"
		data-no-drag
		:class="[TASK_BADGE, tone.badge, fill ? 'w-full' : '', mini ? '!h-5' : '', 'cursor-pointer hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-brand-500']"
		:aria-label="`Trạng thái ${task.code}: ${statusName(task)}. Bấm để chuyển trạng thái`"
		aria-haspopup="menu"
		:aria-expanded="open"
		data-testid="task-status-button"
		@click.stop="toggle"
	>
		<Icon v-if="task.status === 'DONE'" name="heroicons:check" class="h-3 w-3" aria-hidden="true" />
		<span v-else class="h-1.5 w-1.5 shrink-0 rounded-full" :class="tone.dot" aria-hidden="true" />
		<span class="truncate">{{ statusName(task) }}</span>
		<Icon name="heroicons:chevron-down" class="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
	</button>

	<Teleport to="body">
		<div
			v-if="open"
			ref="menuRef"
			role="menu"
			data-testid="task-status-menu"
			:aria-label="`Chuyển trạng thái ${task.code}`"
			class="fixed z-[65] max-h-[70vh] overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900"
			:style="{ left: `${pos.x}px`, top: `${pos.y}px`, width: `min(${MENU_W}px, calc(100vw - 16px))` }"
			@keydown="onKeydown"
		>
			<p class="px-3 pb-1 pt-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">Chuyển sang</p>
			<button
				v-for="tr in options"
				:key="tr.id"
				type="button"
				role="menuitem"
				:class="ITEM"
				:data-testid="`task-transition-${tr.id}`"
				@click="pick(tr)"
			>
				<span v-if="transitionLabel(tr).name" class="min-w-0 truncate">{{ transitionLabel(tr).name }}</span>
				<Icon name="heroicons:arrow-right" class="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
				<span
					class="inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-semibold ring-1 ring-inset"
					:class="STATUS_TONE[tr.to.category].badge"
				>
					{{ transitionLabel(tr).to }}
				</span>
			</button>
			<p v-if="!options.length" class="px-3 py-2 text-xs leading-snug text-gray-500 dark:text-gray-400" data-testid="task-status-menu-empty">
				{{ readOnly ? 'Bạn chỉ xem được việc này.' : 'Bạn không có bước chuyển nào từ trạng thái này.' }}
			</p>
			<div class="my-1 border-t border-gray-100 dark:border-gray-800" />
			<button type="button" role="menuitem" :class="ITEM" data-testid="task-view-workflow" @click="viewWorkflow">
				<Icon name="heroicons:share" class="h-4 w-4 text-gray-400" aria-hidden="true" />
				Xem quy trình
			</button>
		</div>
	</Teleport>
</template>
