<script setup lang="ts">
	import { useEscapeLayer } from '~/composables/useEscapeKey';
	import {
		filterButtonLabel,
		filterButtonTitle,
		joinFilterValues,
		sameFilterValues,
		splitFilterValues,
		toggleFilterValue,
		type FilterOption,
		type FilterQuickPick,
	} from '~/utils/task-filter-values';
	import { matchesSearch } from '~/utils/text-search';

	/**
	 * Ô lọc của thanh lọc Công việc (bridge tasks mục 38), chỉ dùng ở đây; `UiSelect` dùng chung toàn web giữ nguyên.
	 *
	 * - Chọn nhiều (mặc định): giá trị là chuỗi cách nhau dấu phẩy. Bấm một lựa chọn không đóng danh sách; dòng "Mọi …" ở đầu
	 *   bỏ chọn hết; lối chọn nhanh (`quick`, VD "Chưa xong") chọn đúng một bộ giá trị. Esc, bấm ra ngoài thì đóng.
	 * - Chọn một (`single`, ô Nhóm theo): bấm là chọn và đóng, cùng kiểu danh sách cho đồng bộ.
	 * - Ô đóng: không chọn gì ghi "Mọi …", chọn một ghi tên, chọn nhiều ghi "Tên đầu +n" (`title` liệt kê đủ).
	 * - Danh sách rộng theo chữ, tối thiểu bằng ô, tối đa 600px từ màn `lg`; dưới `lg` không vượt bề rộng màn (chừa 8px mỗi
	 *   bên). Chữ dài xuống dòng, không cắt. Lựa chọn đã chọn: nền màu chính nhạt, chữ đậm màu chính, ô đánh dấu đặc.
	 * - Đặt trong khay lọc của điện thoại (`TaskFilterSheet`) vẫn dùng được: danh sách nổi trên khay, Esc chỉ đóng danh sách.
	 */
	const props = withDefaults(
		defineProps<{
			modelValue: string;
			options: ReadonlyArray<FilterOption>;
			/** Dòng đầu, cũng là chữ của ô khi chưa chọn gì: "Mọi người thực hiện", "Mọi trạng thái"… */
			allLabel: string;
			/** Tên ô cho trình đọc màn hình: "Người thực hiện", "Trạng thái"… */
			label: string;
			single?: boolean;
			searchable?: boolean;
			quick?: ReadonlyArray<FilterQuickPick>;
		}>(),
		{ single: false, searchable: false, quick: () => [] },
	);
	const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

	/** Bề rộng tối đa của danh sách từ màn `lg` (1024px). */
	const LIST_MAX_LG = 600;
	const LG = 1024;
	const EDGE = 8;

	const open = ref(false);
	const query = ref('');
	const triggerRef = ref<HTMLButtonElement | null>(null);
	const panelRef = ref<HTMLElement | null>(null);
	const searchRef = ref<HTMLInputElement | null>(null);
	const panelStyle = ref<Record<string, string>>({});
	const listId = `task-filter-${Math.random().toString(36).slice(2)}`;

	const selected = computed(() => splitFilterValues(props.modelValue));
	const isOn = (v: string) => selected.value.includes(v);
	const buttonText = computed(() => filterButtonLabel(props.modelValue, props.options, props.allLabel, props.quick));
	const buttonTitle = computed(() => filterButtonTitle(props.modelValue, props.options, props.allLabel));
	const visible = computed(() => (props.searchable && query.value.trim() ? props.options.filter(o => matchesSearch(o.label, query.value)) : props.options));
	const quickOn = (q: FilterQuickPick) => sameFilterValues(q.values, selected.value);

	function place() {
		const t = triggerRef.value;
		if (!t) return;
		const r = t.getBoundingClientRect();
		const vw = window.innerWidth;
		const maxWidth = Math.min(vw >= LG ? LIST_MAX_LG : vw - EDGE * 2, vw - EDGE * 2);
		const minWidth = Math.min(r.width, maxWidth);
		const below = window.innerHeight - r.bottom - EDGE;
		const above = r.top - EDGE;
		const up = below < 220 && above > below;
		panelStyle.value = {
			position: 'fixed',
			left: `${Math.max(EDGE, r.left)}px`,
			minWidth: `${minWidth}px`,
			maxWidth: `${maxWidth}px`,
			maxHeight: `${Math.max(160, Math.min(384, (up ? above : below) - 4))}px`,
			zIndex: '9999',
			...(up ? { bottom: `${window.innerHeight - r.top + 4}px` } : { top: `${r.bottom + 4}px` }),
		};
		// Rộng theo chữ nên chỉ biết bề rộng sau khi vẽ: tràn mép phải thì dời sang trái.
		nextTick(() => {
			const p = panelRef.value;
			if (!p) return;
			const w = p.getBoundingClientRect().width;
			const left = Math.max(EDGE, Math.min(r.left, vw - EDGE - w));
			panelStyle.value = { ...panelStyle.value, left: `${left}px` };
		});
	}

	function show() {
		if (open.value) return;
		query.value = '';
		open.value = true;
		place();
		nextTick(() => (props.searchable ? searchRef.value : panelRef.value?.querySelector<HTMLElement>('[role="option"]'))?.focus());
	}
	function hide(focusTrigger = false) {
		if (!open.value) return;
		open.value = false;
		query.value = '';
		if (focusTrigger) triggerRef.value?.focus();
	}
	function toggleOpen() {
		if (open.value) hide();
		else show();
	}

	function pick(value: string) {
		if (props.single) {
			emit('update:modelValue', value);
			hide(true);
			return;
		}
		emit('update:modelValue', toggleFilterValue(props.modelValue, value));
	}
	function pickAll() {
		emit('update:modelValue', '');
	}
	function pickQuick(q: FilterQuickPick) {
		emit('update:modelValue', joinFilterValues([...q.values]));
	}

	useEscapeLayer(() => open.value, () => hide(true));
	function onDocPointer(e: MouseEvent) {
		const t = e.target as Node;
		if (open.value && !triggerRef.value?.contains(t) && !panelRef.value?.contains(t)) hide();
	}
	function onViewport() {
		if (open.value) place();
	}
	onMounted(() => {
		document.addEventListener('mousedown', onDocPointer);
		window.addEventListener('resize', onViewport);
		window.addEventListener('scroll', onViewport, true);
	});
	onBeforeUnmount(() => {
		document.removeEventListener('mousedown', onDocPointer);
		window.removeEventListener('resize', onViewport);
		window.removeEventListener('scroll', onViewport, true);
	});

	/** Phím mũi tên đi giữa các dòng của danh sách. */
	function onListKey(e: KeyboardEvent) {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		const items = [...(panelRef.value?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
		if (!items.length) return;
		e.preventDefault();
		const i = items.indexOf(document.activeElement as HTMLElement);
		const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
		items[next]?.focus();
	}

	const ROW = 'flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
	const rowTone = (on: boolean) =>
		on
			? 'bg-brand-100 font-semibold text-brand-800 hover:bg-brand-100 dark:bg-brand-900/60 dark:text-brand-100'
			: 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/60';
	const boxTone = (on: boolean) =>
		on ? 'border-brand-600 bg-brand-600 text-white dark:border-brand-400 dark:bg-brand-500' : 'border-gray-300 bg-white dark:border-gray-500 dark:bg-gray-900';
</script>

<template>
	<div class="relative" :data-filter-count="selected.length">
		<button
			ref="triggerRef"
			type="button"
			class="flex h-9 w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
			:class="
				selected.length && !single
					? 'border-brand-400 bg-brand-50 font-medium text-brand-800 dark:border-brand-600 dark:bg-brand-900/30 dark:text-brand-200'
					: open
						? 'border-brand-500 bg-white text-gray-900 ring-2 ring-brand-200 dark:bg-gray-800 dark:text-gray-100 dark:ring-brand-800'
						: 'border-gray-300 bg-white text-gray-900 hover:border-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100'
			"
			:title="buttonTitle"
			:aria-label="`${label}: ${buttonTitle}`"
			aria-haspopup="listbox"
			:aria-expanded="open"
			:aria-controls="open ? listId : undefined"
			@click="toggleOpen"
		>
			<span class="truncate">{{ buttonText }}</span>
			<Icon name="heroicons:chevron-down" class="h-4 w-4 shrink-0 text-gray-400 transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
		</button>

		<Teleport to="body">
			<div
				v-if="open"
				ref="panelRef"
				:style="panelStyle"
				class="flex w-max flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800"
				data-testid="task-filter-panel"
				@keydown="onListKey"
			>
				<div v-if="searchable" class="border-b border-gray-100 p-2 dark:border-gray-700">
					<input
						ref="searchRef"
						v-model="query"
						type="text"
						autocomplete="off"
						:placeholder="`Tìm ${label.toLowerCase()}`"
						:aria-label="`Tìm ${label.toLowerCase()}`"
						class="block w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 placeholder-gray-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-200 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
					/>
				</div>
				<div
					:id="listId"
					class="min-h-0 flex-1 overflow-y-auto p-1"
					role="listbox"
					:aria-label="label"
					:aria-multiselectable="single ? undefined : 'true'"
				>
					<!-- "Mọi …": bỏ chọn hết, luôn ở đầu kể cả khi đang tìm. Ô chọn một (Nhóm theo) không có dòng này. -->
					<button
						v-if="!single"
						type="button"
						role="option"
						:aria-selected="!selected.length"
						:class="[ROW, rowTone(!selected.length)]"
						data-filter-value=""
						@click="pickAll"
					>
						<span class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border" :class="boxTone(!selected.length)" aria-hidden="true">
							<Icon v-if="!selected.length" name="heroicons:check-20-solid" class="h-3 w-3" />
						</span>
						<span class="min-w-0 whitespace-normal break-words">{{ allLabel }}</span>
					</button>
					<button
						v-for="q in quick"
						:key="q.label"
						type="button"
						role="option"
						:aria-selected="quickOn(q)"
						:class="[ROW, rowTone(quickOn(q))]"
						:data-filter-quick="q.label"
						@click="pickQuick(q)"
					>
						<span class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border" :class="boxTone(quickOn(q))" aria-hidden="true">
							<Icon v-if="quickOn(q)" name="heroicons:check-20-solid" class="h-3 w-3" />
						</span>
						<span class="min-w-0 whitespace-normal break-words">{{ q.label }}</span>
					</button>
					<div v-if="quick.length" class="mx-2 my-1 border-t border-gray-100 dark:border-gray-700" aria-hidden="true" />
					<button
						v-for="o in visible"
						:key="o.value"
						type="button"
						role="option"
						:aria-selected="isOn(o.value)"
						:class="[ROW, rowTone(isOn(o.value))]"
						:data-filter-value="o.value"
						@click="pick(o.value)"
					>
						<span v-if="!single" class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border" :class="boxTone(isOn(o.value))" aria-hidden="true">
							<Icon v-if="isOn(o.value)" name="heroicons:check-20-solid" class="h-3 w-3" />
						</span>
						<Icon v-else name="heroicons:check" class="mt-0.5 h-4 w-4 shrink-0" :class="isOn(o.value) ? 'text-brand-600 dark:text-brand-300' : 'invisible'" aria-hidden="true" />
						<span class="min-w-0 whitespace-normal break-words">{{ o.label }}</span>
					</button>
					<p v-if="!visible.length" class="px-2.5 py-2 text-sm text-gray-500 dark:text-gray-400">Không tìm thấy</p>
				</div>
			</div>
		</Teleport>
	</div>
</template>
