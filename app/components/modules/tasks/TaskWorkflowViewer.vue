<script setup lang="ts">
	import TaskStatusBadge from '~/components/modules/tasks/TaskStatusBadge.vue';
	import TaskWorkflowDiagram from '~/components/modules/tasks/TaskWorkflowDiagram.vue';
	import { useTaskWorkflowsService } from '~/services/task-workflows.service';
	import type { TaskListItem, TaskWorkflowDetail } from '~/types/tasks.types';
	import { buildGraph, editModelOf } from '~/utils/task-workflow-graph';
	import { STATUS_TONE, statusName, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Hộp Xem quy trình (ảnh 2 của người dùng): trạng thái hiện tại của việc, các trạng thái "có thể chuyển sang" (theo
	 * `transitions` máy chủ trả cho người xem), sơ đồ chỉ xem có nhãn tên bước, ô Bắt đầu trỏ vào trạng thái đầu, nhãn
	 * "Bất kỳ" cạnh trạng thái có bước từ bất kỳ. Bật tắt nhãn, phóng to thu nhỏ. Mở từ menu nút trạng thái và khung việc.
	 */
	const props = defineProps<{ workflowId: number; task: TaskListItem | null }>();
	const emit = defineEmits<{ close: [] }>();

	const service = useTaskWorkflowsService();
	const workflow = ref<TaskWorkflowDetail | null>(null);
	const loading = ref(true);
	const error = ref('');
	const showLabels = ref(true);

	async function load() {
		loading.value = true;
		error.value = '';
		try {
			workflow.value = await service.get(props.workflowId);
		} catch (err) {
			error.value = taskErrorInfo(err, 'Chưa tải được quy trình.').message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(load);

	const graph = computed(() => {
		const w = workflow.value;
		if (!w) return { nodes: [], edges: [] };
		return buildGraph(editModelOf(w), {
			showLabels: showLabels.value,
			currentKey: props.task ? String(props.task.workflowStatus?.id ?? '') : null,
		});
	});

	/** Trạng thái đích không trùng nhau của các bước người xem bấm được, theo thứ tự quy trình. */
	const reachable = computed(() => {
		const seen = new Map<number, NonNullable<TaskListItem['transitions']>[number]['to']>();
		for (const tr of props.task?.transitions ?? []) if (!seen.has(tr.to.id)) seen.set(tr.to.id, tr.to);
		return [...seen.values()];
	});

	const boxRef = ref<HTMLElement | null>(null);
	onMounted(() => nextTick(() => boxRef.value?.querySelector<HTMLElement>('button')?.focus()));
</script>

<template>
	<div
		class="fixed inset-0 z-[75] flex items-stretch justify-center bg-black/50 p-0 sm:items-center sm:p-6"
		data-testid="workflow-viewer"
		@click.self="emit('close')"
	>
		<div
			ref="boxRef"
			role="dialog"
			aria-modal="true"
			:aria-label="workflow ? `Quy trình ${workflow.name}` : 'Xem quy trình'"
			class="flex h-full w-full max-w-5xl flex-col bg-white shadow-xl sm:h-[85vh] sm:rounded-2xl dark:bg-gray-900"
		>
			<div class="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-3 dark:border-gray-700">
				<div class="min-w-0">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">
						Quy trình<template v-if="workflow">: {{ workflow.name }}</template>
					</h2>
					<p v-if="task" class="mt-0.5 truncate text-sm text-gray-500 dark:text-gray-400">{{ task.code }} {{ task.title }}</p>
				</div>
				<button
					type="button"
					class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:hover:bg-gray-800"
					aria-label="Đóng"
					data-testid="workflow-viewer-close"
					@click="emit('close')"
				>
					<Icon name="heroicons:x-mark" class="h-5 w-5" />
				</button>
			</div>

			<div v-if="task" class="flex flex-col gap-2 border-b border-gray-100 px-5 py-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 dark:border-gray-800">
				<div class="flex items-center gap-2">
					<span class="text-gray-500 dark:text-gray-400">Trạng thái hiện tại</span>
					<TaskStatusBadge :status="task.status" :label="statusName(task)" data-testid="workflow-viewer-current" />
				</div>
				<div class="flex flex-wrap items-center gap-1.5" data-testid="workflow-viewer-reachable">
					<span class="text-gray-500 dark:text-gray-400">Có thể chuyển sang</span>
					<template v-if="reachable.length">
						<span
							v-for="s in reachable"
							:key="s.id"
							class="inline-flex h-6 items-center rounded-md px-2 text-xs font-medium ring-1 ring-inset"
							:class="STATUS_TONE[s.category].badge"
						>
							{{ s.name }}
						</span>
					</template>
					<span v-else class="text-gray-600 dark:text-gray-300">Bạn không có bước nào từ trạng thái này.</span>
				</div>
			</div>

			<div class="flex items-center justify-between gap-3 px-5 py-2 text-sm">
				<label class="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-300">
					<button
						type="button"
						role="switch"
						:aria-checked="showLabels"
						class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
						:class="showLabels ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'"
						data-testid="workflow-viewer-labels"
						@click="showLabels = !showLabels"
					>
						<span class="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform" :class="showLabels ? 'translate-x-4' : 'translate-x-0.5'" />
					</button>
					Hiện tên bước
				</label>
				<NuxtLink
					:to="`/cong-viec/quy-trinh/${workflowId}`"
					class="font-medium text-brand-700 hover:underline dark:text-brand-300"
					@click="emit('close')"
				>
					Mở trang quy trình
				</NuxtLink>
			</div>

			<div class="relative min-h-0 flex-1 border-t border-gray-100 dark:border-gray-800">
				<div v-if="loading" class="absolute inset-0 animate-pulse bg-gray-50 dark:bg-gray-800/40" aria-busy="true" />
				<div v-else-if="error" class="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm text-rose-600 dark:text-rose-400">
					{{ error }}
					<CommonAppButton size="sm" variant="secondary" @click="load">Thử lại</CommonAppButton>
				</div>
				<TaskWorkflowDiagram v-else :flow-id="`wf-view-${workflowId}`" :nodes="graph.nodes" :edges="graph.edges" />
			</div>
		</div>
	</div>
</template>
