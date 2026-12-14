<script setup lang="ts">
	import TaskBoardColumn from '~/components/modules/tasks/TaskBoardColumn.vue';
	import TaskQuickCreate from '~/components/modules/tasks/TaskQuickCreate.vue';
	import type { SortableDropEvent } from '~/composables/useSortableList';
	import type { TaskActionResult } from '~/composables/useTaskActions';
	import type {
		TaskBoard,
		TaskDetail,
		TaskListItem,
		TaskStatus,
		TaskTransitionOption,
		TaskWipLimits,
	} from '~/types/tasks.types';
	import { BOARD_STATUSES, STATUS_LABELS, vnToday } from '~/utils/tasks.utils';

	/**
	 * Bảng việc. Bảng của một dự án (`view=project`): một cột mỗi trạng thái của quy trình dự án, theo thứ tự quy trình,
	 * luật thả đọc `statusRules` (bridge mục 34.4). Bảng trộn nhiều dự án (Việc của tôi…): năm cột theo nhóm, luật đọc
	 * `columnRules`, thẻ hiện tên trạng thái quy trình của việc. Cột nhóm Đã huỷ ẩn mặc định, trang bật bằng công tắc.
	 *
	 * Kéo thẻ: bắt đầu kéo thì cột không thả được mờ đi kèm câu lý do; thả vào cột đó thì thẻ về chỗ
	 * cũ kèm thông báo. Cột có nhiều bước sang (hỏi chọn bước), cột cần thông tin (lý do, điểm) mở hộp trước, chỉ đổi
	 * sau khi xác nhận. Cột không cần hộp thì thẻ sang ngay (cập nhật lạc quan), máy chủ từ chối thì về chỗ
	 * cũ kèm câu máy chủ gửi; lệch phiên bản thì trang tải lại để thẻ về đúng cột mới.
	 */
	const props = withDefaults(
		defineProps<{
			board: TaskBoard | null;
			/** `my`: thứ tự riêng ở Việc của tôi; `shared`: thứ tự chung của dự án. */
			boardKind: 'my' | 'shared';
			/** Được đổi thứ tự trong cột (thành viên dự án, hoặc bảng của tôi). */
			reorder: boolean;
			showCancelled?: boolean;
			/** Có thì hiện dòng tạo nhanh cuối cột đầu tiên nhóm Chưa làm. */
			quickCreate?: { projectId?: number | null; defaultAssigneeId?: number | null } | null;
			activeCode?: string | null;
			disabled?: boolean;
			/** Giới hạn số thẻ mỗi cột của dự án, khoá là id trạng thái; chỉ để cảnh báo. */
			wipLimits?: TaskWipLimits | null;
		}>(),
		{ showCancelled: false, quickCreate: null, activeCode: null, disabled: false, wipLimits: null },
	);

	const emit = defineEmits<{
		open: [task: TaskListItem];
		/** Một việc vừa đổi (đã có bản mới của máy chủ). */
		changed: [task: TaskDetail];
		created: [task: TaskDetail];
		/** Cần tải lại cả bảng (lệch phiên bản, lỗi không rõ chỗ). */
		reload: [];
		moreDone: [];
	}>();

	const actions = useTaskActions();
	const today = vnToday();
	const group = `task-board-${Math.random().toString(36).slice(2)}`;

	interface Col {
		/** Vùng thả: mã nhóm, hay `ws-<id>` khi cột là trạng thái quy trình. */
		key: string;
		/** Nhóm của cột. */
		status: TaskStatus;
		/** Id trạng thái quy trình; `null` ở bảng trộn (cột là nhóm). */
		workflowStatusId: number | null;
		label: string;
		total: number;
		tasks: TaskListItem[];
	}

	/** Bảng của một dự án: máy chủ trả cột theo trạng thái quy trình. */
	const byWorkflow = computed(() => !!props.board?.columns.some(c => c.workflowStatus));

	const cols = ref<Col[]>([]);

	watch(
		() => [props.board, props.showCancelled] as const,
		([b]) => {
			if (b?.columns.some(c => c.workflowStatus)) {
				cols.value = b.columns
					.filter(c => c.workflowStatus && (c.status !== 'CANCELLED' || props.showCancelled))
					.map(c => ({
						key: `ws-${c.workflowStatus!.id}`,
						status: c.status,
						workflowStatusId: c.workflowStatus!.id,
						label: c.workflowStatus!.name || c.label,
						total: c.total,
						tasks: [...c.tasks],
					}));
				return;
			}
			const byStatus = new Map((b?.columns ?? []).map(c => [c.status, c]));
			cols.value = BOARD_STATUSES.filter(s => s !== 'CANCELLED' || props.showCancelled).map(s => {
				const c = byStatus.get(s);
				return {
					key: s,
					status: s,
					workflowStatusId: null,
					label: c?.label ?? STATUS_LABELS[s],
					total: c?.total ?? 0,
					tasks: [...(c?.tasks ?? [])],
				};
			});
		},
		{ immediate: true },
	);

	/** Cột đầu tiên nhóm Chưa làm: chỗ đặt dòng tạo nhanh (bảng dự án thường là trạng thái đầu). */
	const quickCol = computed(() => cols.value.find(c => c.status === 'TODO')?.key ?? cols.value[0]?.key ?? null);

	const dragging = ref<TaskListItem | null>(null);

	function findTask(id: number): { col: Col; index: number; task: TaskListItem } | null {
		for (const col of cols.value) {
			const index = col.tasks.findIndex(t => t.id === id);
			if (index >= 0) return { col, index, task: col.tasks[index]! };
		}
		return null;
	}

	/** Cột đang chứa việc này theo bản đang có (trạng thái quy trình hay nhóm). */
	function colOf(task: Pick<TaskListItem, 'status' | 'workflowStatus'>): Col | undefined {
		if (byWorkflow.value) return cols.value.find(c => c.workflowStatusId === task.workflowStatus?.id);
		return cols.value.find(c => c.status === task.status);
	}

	function isSameColumn(task: TaskListItem, col: Col): boolean {
		return col.workflowStatusId != null ? task.workflowStatus?.id === col.workflowStatusId : task.status === col.status;
	}

	function blockedReason(col: Col): string | null {
		const t = dragging.value;
		if (!t || isSameColumn(t, col)) return null;
		const rule = col.workflowStatusId != null ? t.statusRules?.[String(col.workflowStatusId)] : t.columnRules[col.status];
		if (rule?.allowed) return null;
		return rule?.reason ?? `Không chuyển được sang ${col.label}.`;
	}

	function onDragStart(id: number) {
		dragging.value = findTask(id)?.task ?? null;
	}

	/** Chụp lại cả bảng trước khi đổi lạc quan, để máy chủ từ chối thì trả về đúng như cũ. */
	function snapshot() {
		return cols.value.map(c => ({ ...c, tasks: [...c.tasks] }));
	}

	function placeLocal(task: TaskListItem, to: Col, beforeId: number | null, afterId: number | null) {
		const found = findTask(task.id);
		if (!found) return;
		found.col.tasks.splice(found.index, 1);
		if (found.col !== to) {
			found.col.total = Math.max(0, found.col.total - 1);
			to.total += 1;
		}
		let index = to.tasks.length;
		if (beforeId != null) {
			const i = to.tasks.findIndex(t => t.id === beforeId);
			if (i >= 0) index = i + 1;
		} else if (afterId != null) {
			const i = to.tasks.findIndex(t => t.id === afterId);
			if (i >= 0) index = i;
		}
		to.tasks.splice(index, 0, { ...task, status: to.status });
	}

	/** Thay thẻ bằng bản mới của máy chủ; trạng thái khác cột đang đứng thì dời sang cột đúng. */
	function applyServer(updated: TaskListItem) {
		const found = findTask(updated.id);
		if (!found) return;
		const to = colOf(updated);
		if (to === found.col) {
			found.col.tasks.splice(found.index, 1, updated);
			return;
		}
		found.col.tasks.splice(found.index, 1);
		found.col.total = Math.max(0, found.col.total - 1);
		if (to) {
			to.tasks.push(updated);
			to.total += 1;
		}
	}

	function afterResult(result: TaskActionResult, before: Col[] | null) {
		if (result.ok) {
			applyServer(result.task);
			emit('changed', result.task);
			return;
		}
		if (before) cols.value = before;
		if (result.conflict || result.stale) emit('reload');
	}

	async function move(task: TaskListItem, to: Col, beforeId: number | null, afterId: number | null) {
		const changingColumn = !isSameColumn(task, to);
		const rule = changingColumn
			? to.workflowStatusId != null
				? task.statusRules?.[String(to.workflowStatusId)]
				: task.columnRules[to.status]
			: null;
		// Đổi thứ tự trên bảng chung mà không được quyền thì không gửi thẻ cạnh: máy chủ đặt cuối cột.
		const withNeighbors = props.reorder;
		if (!changingColumn && !props.reorder) return;
		// Cột sẽ mở hộp (chọn bước, lý do, điểm): đợi xác nhận rồi mới dời thẻ.
		const needsDialog =
			!!rule?.allowed && (rule.needsReason || rule.action === 'accept' || (rule.transitionIds?.length ?? 0) > 1);
		let before: Col[] | null = null;
		if (!needsDialog && (!changingColumn || rule?.allowed)) {
			before = snapshot();
			placeLocal(task, to, beforeId, afterId);
		}
		const target =
			to.workflowStatusId != null
				? { workflowStatusId: changingColumn ? to.workflowStatusId : undefined }
				: { status: changingColumn ? to.status : undefined };
		const result = await actions.moveTask(task, {
			...target,
			beforeId: withNeighbors ? (beforeId ?? undefined) : undefined,
			afterId: withNeighbors ? (afterId ?? undefined) : undefined,
			board: props.boardKind,
		});
		if (result.ok && needsDialog) placeLocal(task, to, beforeId, afterId);
		afterResult(result, before);
	}

	function onDrop(e: SortableDropEvent) {
		const found = findTask(e.id);
		dragging.value = null;
		if (!found) return;
		const to = cols.value.find(c => c.key === e.toZone);
		if (!to) return;
		if (to === found.col) {
			// Thả về đúng chỗ cũ thì thôi.
			const prev = found.col.tasks[found.index - 1]?.id ?? null;
			const next = found.col.tasks[found.index + 1]?.id ?? null;
			if (prev === e.beforeId && next === e.afterId) return;
		}
		move(found.task, to, e.beforeId, e.afterId);
	}

	function moveTop(task: TaskListItem) {
		const col = findTask(task.id)?.col;
		const first = col?.tasks[0];
		if (!col || !first || first.id === task.id) return;
		move(task, col, null, first.id);
	}

	function moveBottom(task: TaskListItem) {
		const col = findTask(task.id)?.col;
		const last = col?.tasks[col.tasks.length - 1];
		if (!col || !last || last.id === task.id) return;
		move(task, col, last.id, null);
	}

	/** Bấm một bước trong menu của thẻ (thay cho kéo thả). */
	async function runTransition(task: TaskListItem, tr: TaskTransitionOption) {
		afterResult(await actions.runTransition(task, tr), null);
	}

	async function changeDue(task: TaskListItem) {
		afterResult(await actions.changeDue(task), null);
	}

	async function reassign(task: TaskListItem) {
		afterResult(await actions.reassign(task), null);
	}

	function onCreated(task: TaskDetail) {
		const todo = colOf(task);
		if (todo) {
			todo.tasks.push(task);
			todo.total += 1;
		}
		emit('created', task);
	}

	// ─── Cao vừa khung, mỗi cột tự cuộn ─────────────────────────────────────
	/**
	 * Màn rộng: bảng cao đúng phần còn lại của khung cuộn trang (`main` của layout) tính từ mép trên bảng,
	 * nên kéo dài một cột chỉ cuộn cột đó, tiêu đề cột và thanh lọc đứng yên. Đo lại khi đổi cỡ cửa sổ
	 * hoặc khi phần phía trên đổi cao (khối nghiệm thu hiện ra, hàng lọc xuống dòng). Điện thoại để bảng
	 * cao theo nội dung như cũ, vuốt ngang từng cột.
	 */
	const rootRef = ref<HTMLElement | null>(null);
	const fitHeight = ref<number | null>(null);
	const MIN_BOARD_HEIGHT = 320;
	let frame = 0;
	let observer: ResizeObserver | null = null;

	function fit() {
		const el = rootRef.value;
		if (!el || !window.matchMedia('(min-width: 640px)').matches) {
			fitHeight.value = null;
			return;
		}
		const main = el.closest('main');
		if (!main) return;
		const mainTop = main.getBoundingClientRect().top;
		const top = el.getBoundingClientRect().top - mainTop + main.scrollTop;
		const padBottom = parseFloat(getComputedStyle(main).paddingBottom) || 0;
		fitHeight.value = Math.max(MIN_BOARD_HEIGHT, Math.floor(main.clientHeight - top - padBottom));
	}
	function scheduleFit() {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(fit);
	}
	onMounted(() => {
		nextTick(fit);
		window.addEventListener('resize', scheduleFit);
		// Trang chứa đổi cao phía trên bảng thì mép trên bảng dời: đo lại. Đo xong chiều cao bảng đổi nhưng
		// mép trên giữ nguyên nên lần đo sau ra cùng số, không lặp vô hạn.
		const page = rootRef.value?.closest('main')?.firstElementChild;
		if (page && typeof ResizeObserver !== 'undefined') {
			observer = new ResizeObserver(scheduleFit);
			observer.observe(page);
		}
	});
	onBeforeUnmount(() => {
		window.removeEventListener('resize', scheduleFit);
		observer?.disconnect();
		cancelAnimationFrame(frame);
	});

	defineExpose({ applyServer });
</script>

<template>
	<!--
		Điện thoại: cột bắt dính khi vuốt, nhưng tắt bắt dính lúc đang kéo thẻ, không thì bảng tự cuộn tới
		mép (để thấy cột bên cạnh) lại bị kéo ngược về cột cũ và không thả sang cột khác được. Bảng tràn sát
		hai mép màn (`-mx-4 px-4`): ngón tay kéo tới mép màn vẫn nằm trong bảng nên bảng mới tự cuộn ngang.
	-->
	<div
		ref="rootRef"
		class="-mx-4 flex scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:snap-none sm:px-0"
		:class="dragging ? 'snap-none' : 'snap-x snap-mandatory'"
		:style="fitHeight ? { height: `${fitHeight}px` } : undefined"
		data-testid="task-board"
		data-tour="task-board"
	>
		<TaskBoardColumn
			v-for="col in cols"
			:key="col.key"
			:column-key="col.key"
			:status="col.status"
			:show-status="!byWorkflow"
			:label="col.label"
			:total="col.total"
			:tasks="col.tasks"
			:today="today"
			:group="group"
			:blocked-reason="blockedReason(col)"
			:is-source="!!dragging && isSameColumn(dragging, col)"
			:reorder="reorder"
			:active-code="activeCode"
			:disabled="disabled"
			:wip-limit="col.workflowStatusId != null ? (wipLimits?.[String(col.workflowStatusId)] ?? null) : null"
			@drag-start="onDragStart"
			@drag-end="dragging = null"
			@drop="onDrop"
			@open="t => emit('open', t)"
			@transition="runTransition"
			@move-top="moveTop"
			@move-bottom="moveBottom"
			@change-due="changeDue"
			@reassign="reassign"
		>
			<template #footer>
				<p
					v-if="col.total > col.tasks.length"
					data-no-drag
					class="text-center text-xs text-gray-500 dark:text-gray-400"
				>
					<button
						v-if="col.status === 'DONE'"
						type="button"
						class="text-brand-600 hover:underline focus:outline-none focus:ring-2 focus:ring-brand-500 dark:text-brand-400"
						@click="emit('moreDone')"
					>
						Xem thêm việc đã hoàn thành
					</button>
					<template v-else>Còn {{ col.total - col.tasks.length }} việc, lọc bớt để xem</template>
				</p>
				<TaskQuickCreate
					v-if="quickCreate && col.key === quickCol && !disabled"
					:project-id="quickCreate.projectId"
					:default-assignee-id="quickCreate.defaultAssigneeId"
					@created="onCreated"
				/>
			</template>
		</TaskBoardColumn>
	</div>
</template>
