<script setup lang="ts">
	import type { TaskDetail, TaskListItem, TaskTransitionOption } from '~/types/tasks.types';
	import { STATUS_TONE, transitionLabel } from '~/utils/tasks.utils';

	/**
	 * Menu ba chấm của một việc, cũng mở bằng chuột phải. Đây là cách làm thay cho kéo thả
	 * (WCAG 2.5.7): mọi chuyển trạng thái, đổi thứ tự, đổi hạn đều có ở đây.
	 *
	 * Chuyển trạng thái là các bước của quy trình người xem bấm được ngay (`transitions`, bridge mục 34.2), ghi
	 * "tên bước → trạng thái đích" như nút trạng thái. Bước có trên quy trình mà người xem không bấm được thì hiện mờ kèm câu
	 * lý do máy chủ trả trong `statusRules` (T-04: người thực hiện thấy vì sao không có Nghiệm thu). Cuối là "Xem quy trình".
	 */
	const props = defineProps<{
		task: TaskListItem;
		/** Bảng việc cho đổi thứ tự trong cột. */
		reorder?: boolean;
		/** Nút nhỏ (thẻ bảng việc) hay vừa (dòng danh sách). */
		compact?: boolean;
		/** Bước đang bày thành nút chính cạnh menu (đầu khung chi tiết): không hiện lại trong menu. */
		hideTransitionIds?: number[];
		/** Menu nằm trong khung chi tiết của chính việc này: bỏ dòng "Mở việc". */
		inDetail?: boolean;
	}>();

	const emit = defineEmits<{
		open: [];
		transition: [tr: TaskTransitionOption];
		moveTop: [];
		moveBottom: [];
		changeDue: [];
		reassign: [];
		/** Đã gửi phiếu xin dời hạn từ menu (menu tự mở hộp và gọi API): nơi gọi thay bản mới nếu cần. */
		dueRequested: [task: TaskDetail];
	}>();

	const actions = useTaskActions();
	async function requestDue() {
		const result = await actions.requestDue(props.task);
		if (result.ok) emit('dueRequested', result.task);
	}

	const toast = useToast();
	const open = ref(false);
	const pos = ref({ x: 0, y: 0 });
	const triggerRef = ref<HTMLButtonElement | null>(null);
	const menuRef = ref<HTMLElement | null>(null);

	interface MenuEntry {
		key: string;
		label: string;
		/** Trạng thái đích của bước, hiện thành nhãn màu theo nhóm sau mũi tên. */
		to?: TaskTransitionOption['to'];
		disabled?: boolean;
		reason?: string | null;
		danger?: boolean;
		run?: () => void;
	}

	/** Mã lỗi trong `statusRules` cho biết bước có trên quy trình nhưng người xem không bấm được: hiện mờ kèm lý do. */
	const EXPLAIN_CODES = new Set(['TASK_ACTION_NOT_ALLOWED', 'TASK_SUBTASKS_OPEN', 'TASK_PARENT_CLOSED']);

	const statusEntries = computed<MenuEntry[]>(() => {
		const hidden = new Set(props.hideTransitionIds ?? []);
		const list: MenuEntry[] = (props.task.transitions ?? [])
			.filter(tr => !hidden.has(tr.id))
			.map(tr => ({
				key: `t-${tr.id}`,
				label: transitionLabel(tr).name,
				to: tr.to,
				danger: tr.to.category === 'CANCELLED',
				run: () => emit('transition', tr),
			}));
		const reasons = new Set<string>();
		for (const rule of Object.values(props.task.statusRules ?? {})) {
			if (!rule.allowed && rule.reason && rule.code && EXPLAIN_CODES.has(rule.code)) reasons.add(rule.reason);
		}
		for (const reason of reasons) list.push({ key: `r-${reason}`, label: '', disabled: true, reason });
		return list;
	});

	const otherEntries = computed<MenuEntry[]>(() => {
		const list: MenuEntry[] = [];
		if (props.reorder) {
			list.push({ key: 'top', label: 'Đưa lên đầu cột', run: () => emit('moveTop') });
			list.push({ key: 'bottom', label: 'Đưa xuống cuối cột', run: () => emit('moveBottom') });
		}
		if (props.task.permissions.reassign) list.push({ key: 'reassign', label: 'Đổi người thực hiện', run: () => emit('reassign') });
		if (props.task.permissions.changeDue) list.push({ key: 'due', label: props.task.dueDate ? 'Đổi hạn' : 'Đặt hạn', run: () => emit('changeDue') });
		else if (props.task.permissions.requestDue) list.push({ key: 'request-due', label: 'Xin dời hạn', run: requestDue });
		return list;
	});

	async function copyLink() {
		const url = `${window.location.origin}/cong-viec/${props.task.code}`;
		try {
			await navigator.clipboard.writeText(url);
			toast.success('Đã sao chép đường dẫn');
		} catch {
			toast.info(url);
		}
	}

	function place(x: number, y: number) {
		const width = 288;
		const maxX = window.innerWidth - width - 8;
		pos.value = { x: Math.max(8, Math.min(x, maxX)), y: Math.max(8, y) };
		open.value = true;
		nextTick(() => {
			const el = menuRef.value;
			if (el) {
				const rect = el.getBoundingClientRect();
				if (rect.bottom > window.innerHeight - 8) pos.value.y = Math.max(8, window.innerHeight - rect.height - 8);
				el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
			}
		});
	}

	function toggle() {
		if (open.value) return close();
		const rect = triggerRef.value?.getBoundingClientRect();
		if (rect) place(rect.right - 288, rect.bottom + 4);
	}

	/** Chuột phải trên thẻ: mở menu ngay tại chỗ chuột. */
	function openAt(x: number, y: number) {
		place(x, y);
	}

	function close(returnFocus = true) {
		open.value = false;
		if (returnFocus) triggerRef.value?.focus();
	}

	function pick(entry: MenuEntry) {
		if (entry.disabled || !entry.run) return;
		close();
		entry.run();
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

	/** Một chuỗi lớp cho mọi dòng menu, khỏi lặp ở từng nút. */
	const ITEM =
		'block w-full px-3 py-2 text-left text-gray-700 hover:bg-gray-50 focus:bg-gray-100 focus:outline-none dark:text-gray-200 dark:hover:bg-gray-800 dark:focus:bg-gray-800';

	defineExpose({ openAt });
</script>

<template>
	<button
		ref="triggerRef"
		type="button"
		data-no-drag
		data-testid="task-menu-button"
		class="flex shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800 dark:hover:text-gray-200"
		:class="compact ? 'h-7 w-7' : 'h-8 w-8'"
		:aria-label="`Thao tác với việc ${task.code}`"
		aria-haspopup="menu"
		:aria-expanded="open"
		@click.stop="toggle"
	>
		<Icon name="heroicons:ellipsis-horizontal" class="h-5 w-5" />
	</button>

	<Teleport to="body">
		<div
			v-if="open"
			ref="menuRef"
			role="menu"
			data-testid="task-menu"
			:aria-label="`Thao tác với việc ${task.code}`"
			class="fixed z-[65] max-h-[80vh] w-72 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900"
			:style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
			@keydown="onKeydown"
		>
			<button v-if="!inDetail" type="button" role="menuitem" :class="ITEM" @click="pick({ key: 'open', label: '', run: () => emit('open') })">
				Mở việc
			</button>
			<button type="button" role="menuitem" :class="ITEM" @click="pick({ key: 'copy', label: '', run: copyLink })">
				Sao chép đường dẫn
			</button>
			<div class="my-1 border-t border-gray-100 dark:border-gray-800" />
			<p v-if="statusEntries.some(e => !e.disabled)" class="px-3 pb-0.5 pt-1 text-xs font-medium text-gray-500 dark:text-gray-400">Chuyển sang</p>
			<button
				v-for="entry in statusEntries"
				:key="entry.key"
				type="button"
				role="menuitem"
				:aria-disabled="entry.disabled ? 'true' : undefined"
				:class="[
					ITEM,
					entry.disabled ? 'cursor-not-allowed opacity-60' : '',
					entry.danger ? 'text-rose-600 dark:text-rose-400' : '',
				]"
				:data-testid="entry.disabled ? 'task-menu-reason' : `task-menu-${entry.key}`"
				@click="pick(entry)"
			>
				<span v-if="entry.to" class="flex items-center gap-1.5">
					<span v-if="entry.label" class="min-w-0 truncate">{{ entry.label }}</span>
					<Icon name="heroicons:arrow-right" class="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
					<span
						class="inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-semibold ring-1 ring-inset"
						:class="STATUS_TONE[entry.to.category].badge"
					>
						{{ entry.to.name }}
					</span>
				</span>
				<span v-else-if="entry.label" class="block">{{ entry.label }}</span>
				<span v-if="entry.reason" class="block text-xs font-normal leading-snug text-gray-500 dark:text-gray-400" :class="entry.label ? 'mt-0.5' : ''">
					{{ entry.reason }}
				</span>
			</button>
			<button type="button" role="menuitem" :class="ITEM" data-testid="task-menu-view-workflow" @click="pick({ key: 'wf', label: '', run: () => actions.viewWorkflow(task) })">
				Xem quy trình
			</button>
			<template v-if="otherEntries.length">
				<div class="my-1 border-t border-gray-100 dark:border-gray-800" />
				<button
					v-for="entry in otherEntries"
					:key="entry.key"
					type="button"
					role="menuitem"
					:class="ITEM"
					@click="pick(entry)"
				>
					{{ entry.label }}
				</button>
			</template>
		</div>
	</Teleport>
</template>

