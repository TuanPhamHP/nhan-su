<script setup lang="ts">
	import { ConnectionMode, Handle, Position, VueFlow, useVueFlow } from '@vue-flow/core';
	import type { Connection, EdgeMouseEvent, NodeDragEvent, NodeMouseEvent } from '@vue-flow/core';
	import { Background } from '@vue-flow/background';
	import { MiniMap } from '@vue-flow/minimap';
	import '@vue-flow/core/dist/style.css';
	import '@vue-flow/core/dist/theme-default.css';
	import '@vue-flow/minimap/dist/style.css';
	import type { GraphEdge, GraphNode } from '~/utils/task-workflow-graph';
	import { START_NODE_ID } from '~/utils/task-workflow-graph';
	import { STATUS_TONE } from '~/utils/tasks.utils';

	/**
	 * Khung sơ đồ quy trình dùng chung cho hộp Xem quy trình (chỉ xem) và trình sửa kéo thả (`@vue-flow/core`, WF-Q4).
	 * Ô trạng thái tô màu theo nhóm; ô "Bắt đầu" trỏ vào trạng thái đầu; nhãn "Bất kỳ" cạnh trạng thái có bước từ bất kỳ.
	 * Nút phóng to, thu nhỏ, vừa khung tự vẽ để chữ là tiếng Việt. Trình sửa bật `editable`: kéo ô, kéo mũi tên từ chấm
	 * cạnh ô này sang ô khác để thêm bước, bấm ô hay mũi tên để sửa ở panel bên phải.
	 */
	const props = withDefaults(
		defineProps<{
			flowId: string;
			nodes: GraphNode[];
			edges: GraphEdge[];
			editable?: boolean;
			/** Bước đang chọn: mũi tên của nó tô đậm. */
			highlightTransition?: string | null;
			/** Ô đang chọn (trình sửa). */
			highlightStatus?: string | null;
			minimap?: boolean;
		}>(),
		{ editable: false, highlightTransition: null, highlightStatus: null, minimap: false },
	);

	const emit = defineEmits<{
		statusClick: [key: string];
		transitionClick: [transitionKey: string];
		statusMoved: [key: string, x: number, y: number];
		connect: [sourceKey: string, targetKey: string];
		paneClick: [];
	}>();

	const { zoomIn, zoomOut, fitView } = useVueFlow(props.flowId);

	const flowEdges = computed(() =>
		props.edges.map(e => {
			const on = !!props.highlightTransition && e.data.transitionKey === props.highlightTransition;
			return {
				...e,
				animated: on,
				class: on ? 'wf-edge-on' : undefined,
				labelBgPadding: [6, 3] as [number, number],
				labelBgBorderRadius: 4,
			};
		}),
	);

	function onNodeClick(e: NodeMouseEvent) {
		const node = e.node;
		if (node.type === 'status') emit('statusClick', node.id);
		else if (node.type === 'any' && node.data?.transitionKey) emit('transitionClick', String(node.data.transitionKey));
	}

	function onEdgeClick(e: EdgeMouseEvent) {
		const key = (e.edge.data as { transitionKey?: string | null } | undefined)?.transitionKey;
		if (key) emit('transitionClick', key);
	}

	function onDragStop(e: NodeDragEvent) {
		for (const n of e.nodes) {
			if (n.type === 'status') emit('statusMoved', n.id, n.position.x, n.position.y);
		}
	}

	function onConnect(c: Connection) {
		if (c.source && c.target && c.source !== c.target) emit('connect', c.source, c.target);
	}

	const HANDLE = '!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500 dark:!border-gray-900';
	const ZOOM_BTN =
		'flex h-8 w-8 items-center justify-center text-gray-600 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-gray-300 dark:hover:bg-gray-800';

	defineExpose({ fitView: () => fitView({ padding: 0.2 }) });
</script>

<template>
	<div class="relative h-full w-full" data-testid="workflow-diagram">
		<VueFlow
			:id="flowId"
			:nodes="nodes"
			:edges="flowEdges"
			:connection-mode="ConnectionMode.Loose"
			:nodes-draggable="editable"
			:nodes-connectable="editable"
			:elements-selectable="editable"
			:min-zoom="0.2"
			:max-zoom="2"
			:fit-view-on-init="true"
			:delete-key-code="null"
			class="wf-flow"
			@node-click="onNodeClick"
			@edge-click="onEdgeClick"
			@node-drag-stop="onDragStop"
			@connect="onConnect"
			@pane-click="emit('paneClick')"
		>
			<Background :gap="20" pattern-color="#d1d5db" />
			<template #node-status="{ id, data }">
				<div
					class="relative flex min-w-[9rem] max-w-[13rem] items-center justify-center gap-1.5 rounded-md border-2 px-3 py-2 text-xs font-bold uppercase tracking-wide shadow-sm"
					:class="[
						STATUS_TONE[data.category as keyof typeof STATUS_TONE].node,
						data.current ? 'ring-4 ring-amber-400/70' : '',
						highlightStatus === id ? 'ring-4 ring-brand-500/60' : '',
					]"
					:data-testid="`wf-node-${data.name}`"
				>
					<span class="truncate">{{ data.name }}</span>
					<span
						v-if="editable && data.taskCount"
						class="shrink-0 rounded bg-white/70 px-1 text-[10px] font-medium normal-case text-gray-700 dark:bg-gray-900/60 dark:text-gray-200"
						:title="`${data.taskCount} việc đang ở trạng thái này`"
					>
						{{ data.taskCount }} việc
					</span>
					<Handle id="top" type="source" :position="Position.Top" :connectable="editable" :class="[HANDLE, editable ? '' : '!opacity-0']" />
					<Handle id="right" type="source" :position="Position.Right" :connectable="editable" :class="[HANDLE, editable ? '' : '!opacity-0']" />
					<Handle id="bottom" type="source" :position="Position.Bottom" :connectable="editable" :class="[HANDLE, editable ? '' : '!opacity-0']" />
					<Handle id="left" type="source" :position="Position.Left" :connectable="editable" :class="[HANDLE, editable ? '' : '!opacity-0']" />
				</div>
			</template>
			<template #node-start="{ data }">
				<div
					class="relative flex items-center gap-1 rounded-full bg-gray-800 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-gray-200 dark:text-gray-900"
					:title="editable ? 'Kéo mũi tên từ đây sang một trạng thái để đặt làm trạng thái đầu' : 'Việc mới bắt đầu ở trạng thái này'"
					data-testid="wf-node-start"
				>
					{{ data.name }}
					<Handle id="right" type="source" :position="Position.Right" :connectable="editable" :class="[HANDLE, editable ? '' : '!opacity-0']" />
				</div>
			</template>
			<template #node-any="{ data }">
				<div
					class="relative rounded-full border border-dashed border-gray-400 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-500 dark:bg-gray-900 dark:text-gray-300"
					title="Bước này bấm được từ mọi trạng thái khác"
					data-testid="wf-node-any"
				>
					{{ data.name }}
					<Handle id="bottom" type="source" :position="Position.Bottom" :connectable="false" class="!opacity-0" />
				</div>
			</template>
			<MiniMap v-if="minimap" pannable zoomable position="bottom-right" class="!hidden sm:!block" :node-color="(n: { id: string }) => (n.id === START_NODE_ID ? '#1f2937' : '#93c5fd')" />
		</VueFlow>
		<div
			class="absolute left-2 top-2 z-10 flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-900"
			role="group"
			aria-label="Phóng to, thu nhỏ sơ đồ"
		>
			<button type="button" :class="ZOOM_BTN" aria-label="Phóng to" title="Phóng to" data-testid="wf-zoom-in" @click="zoomIn()">
				<Icon name="heroicons:plus" class="h-4 w-4" />
			</button>
			<button type="button" :class="ZOOM_BTN" aria-label="Thu nhỏ" title="Thu nhỏ" data-testid="wf-zoom-out" @click="zoomOut()">
				<Icon name="heroicons:minus" class="h-4 w-4" />
			</button>
			<button type="button" :class="ZOOM_BTN" aria-label="Vừa khung" title="Vừa khung" data-testid="wf-fit" @click="fitView({ padding: 0.2 })">
				<Icon name="heroicons:arrows-pointing-out" class="h-4 w-4" />
			</button>
		</div>
	</div>
</template>

<style scoped>
	/* Ghi đè kiểu của thư viện sơ đồ (được phép theo CLAUDE.md: `:deep()` cho thư viện ngoài). */
	.wf-flow :deep(.vue-flow__edge-path) {
		stroke: #6b7280;
		stroke-width: 1.5;
	}
	.wf-flow :deep(.wf-edge-on .vue-flow__edge-path) {
		stroke: #2563eb;
		stroke-width: 2.5;
	}
	.wf-flow :deep(.vue-flow__edge-textbg) {
		fill: #ffffff;
		stroke: #e5e7eb;
	}
	.wf-flow :deep(.vue-flow__edge-text) {
		font-size: 11px;
		fill: #374151;
	}
	.wf-flow :deep(.vue-flow__node) {
		padding: 0;
		border: 0;
		background: transparent;
		box-shadow: none;
	}
	.dark .wf-flow :deep(.vue-flow__edge-textbg) {
		fill: #111827;
		stroke: #374151;
	}
	.dark .wf-flow :deep(.vue-flow__edge-text) {
		fill: #e5e7eb;
	}
	.dark .wf-flow :deep(.vue-flow__edge-path) {
		stroke: #9ca3af;
	}
</style>
