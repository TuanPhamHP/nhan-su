<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskWorkflowDiagram from '~/components/modules/tasks/TaskWorkflowDiagram.vue';
	import { useTaskWorkflowsService } from '~/services/task-workflows.service';
	import type { TaskStatus, TaskTransitionActor, TaskWorkflowDetail } from '~/types/tasks.types';
	import {
		GRAPH_SCALE,
		START_NODE_ID,
		buildGraph,
		editModelOf,
		nextStatusPosition,
		removeStatus,
		saveBodyOf,
		transitionsOf,
		validateModel,
		type EditModel,
		type EditStatus,
		type EditTransition,
	} from '~/utils/task-workflow-graph';
	import { BOARD_STATUSES, STATUS_LABELS, STATUS_TONE, WORKFLOW_ACTORS, WORKFLOW_ACTOR_LABELS, WORKFLOW_HINTS, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Trình sửa quy trình (ảnh 3 của người dùng, trình sửa Jira; bridge mục 34.5): thanh công cụ Thêm trạng thái, Thêm bước
	 * chuyển; thẻ Sơ đồ (kéo thả bằng `@vue-flow/core`) và Chữ (bảng đọc được trên điện thoại, đổi thứ tự cột); bật tắt
	 * nhãn tên bước; khung thu nhỏ góc dưới; panel bên phải sửa ô hay bước đang chọn; nút Cập nhật quy trình lưu cả sơ
	 * đồ một lần (`PUT`, kèm `version` chống ghi đè).
	 *
	 * Người không có `task-workflow:manage` (`canManage` false), quy trình đã cất, hay màn điện thoại: chỉ xem. Lỗi máy chủ
	 * (400 sai luật, 409 trạng thái đang có việc, 409 người khác vừa lưu) hiện đúng câu máy chủ, không trắng trang.
	 */
	const route = useRoute();
	const router = useRouter();
	const toast = useToast();
	const service = useTaskWorkflowsService();
	const { canUse, canWrite } = useModuleAccess();
	const narrow = useNarrowScreen();
	const id = computed(() => Number(route.params.id));

	const workflow = ref<TaskWorkflowDetail | null>(null);
	const model = ref<EditModel | null>(null);
	/** Bản đã lưu, để biết có thay đổi chưa lưu không. */
	const savedJson = ref('');
	const loading = ref(true);
	const loadError = ref('');
	const notFound = ref(false);

	useHead({ title: () => (workflow.value ? `Quy trình ${workflow.value.name}` : 'Quy trình') });

	function adopt(w: TaskWorkflowDetail) {
		workflow.value = w;
		model.value = editModelOf(w);
		savedJson.value = JSON.stringify(model.value);
		conflict.value = '';
		serverErrors.value = [];
	}

	async function load() {
		loading.value = true;
		loadError.value = '';
		notFound.value = false;
		try {
			adopt(await service.get(id.value));
		} catch (err) {
			const info = taskErrorInfo(err, 'Chưa tải được quy trình.');
			if (info.code === 'TASK_WORKFLOW_NOT_FOUND' || info.status === 404) notFound.value = true;
			else loadError.value = info.message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(() => {
		if (canUse('TASKS') && Number.isFinite(id.value)) load();
		else {
			loading.value = false;
			notFound.value = true;
		}
	});

	/** Sửa được: có quyền, quy trình chưa cất, màn đủ rộng để kéo thả. */
	const canEdit = computed(() => !!workflow.value?.canManage && !workflow.value.archivedAt && canWrite('TASKS'));
	const editable = computed(() => canEdit.value && narrow.value === false);
	const dirty = computed(() => !!model.value && JSON.stringify(model.value) !== savedJson.value);

	type Tab = 'diagram' | 'text';
	const tab = ref<Tab>('diagram');
	watch(narrow, n => {
		if (n) tab.value = 'text';
	});
	const showLabels = ref(true);

	// ─── Chọn ô, bước ────────────────────────────────────────────────────────
	type Selection = { kind: 'status'; key: string } | { kind: 'transition'; key: string } | null;
	const selected = ref<Selection>(null);
	const selStatus = computed<EditStatus | null>(() =>
		selected.value?.kind === 'status' ? (model.value?.statuses.find(s => s.key === selected.value!.key) ?? null) : null,
	);
	const selTransition = computed<EditTransition | null>(() =>
		selected.value?.kind === 'transition' ? (model.value?.transitions.find(t => t.key === selected.value!.key) ?? null) : null,
	);
	function selectStatus(key: string) {
		if (key === START_NODE_ID) return;
		selected.value = { kind: 'status', key };
		deleting.value = null;
	}
	function selectTransition(key: string) {
		selected.value = { kind: 'transition', key };
		deleting.value = null;
	}

	const graph = computed(() =>
		model.value ? buildGraph(model.value, { showLabels: showLabels.value, editable: editable.value }) : { nodes: [], edges: [] },
	);

	const statusName = (key: string) => model.value?.statuses.find(s => s.key === key)?.name || 'Chưa có tên';
	const statusOf = (key: string) => model.value?.statuses.find(s => s.key === key) ?? null;
	const originalCategory = (s: EditStatus) => workflow.value?.statuses.find(x => x.id === s.id)?.category ?? null;

	// ─── Thêm, sửa ───────────────────────────────────────────────────────────
	let seq = 0;
	const newKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++seq}`;

	function addStatus() {
		const m = model.value;
		if (!m) return;
		const pos = nextStatusPosition(m.statuses);
		let name = 'TRẠNG THÁI MỚI';
		for (let i = 2; m.statuses.some(s => s.name.toLowerCase() === name.toLowerCase()); i++) name = `TRẠNG THÁI MỚI ${i}`;
		const s: EditStatus = { key: newKey('new'), name, category: 'IN_PROGRESS', posX: pos.posX, posY: pos.posY, taskCount: 0 };
		m.statuses.push(s);
		selectStatus(s.key);
		focusPanel();
	}

	function addTransition(fromKey?: string, toKey?: string) {
		const m = model.value;
		if (!m || !m.statuses.length) return;
		const to = toKey ?? m.statuses.find(s => s.key !== fromKey)?.key ?? m.statuses[0]!.key;
		const t: EditTransition = {
			key: newKey('nt'),
			name: toKey ? statusName(toKey) : 'Bước mới',
			fromAny: false,
			fromKeys: fromKey ? [fromKey] : [],
			toKey: to,
			actors: ['ASSIGNEE'],
			requireReason: false,
			onlySelfTask: false,
		};
		m.transitions.push(t);
		selectTransition(t.key);
		focusPanel();
	}

	/** Kéo mũi tên từ ô này sang ô kia: thêm bước; kéo từ ô Bắt đầu: đổi trạng thái đầu. */
	function onConnect(source: string, target: string) {
		const m = model.value;
		if (!m || !editable.value) return;
		if (source === START_NODE_ID) {
			const s = statusOf(target);
			if (!s) return;
			if (s.category !== 'TODO' && s.category !== 'IN_PROGRESS') {
				toast.warning('Trạng thái đầu phải thuộc nhóm Chưa làm hoặc Đang làm.');
				return;
			}
			m.initialKey = target;
			return;
		}
		if (target === START_NODE_ID || !statusOf(source) || !statusOf(target)) return;
		addTransition(source, target);
	}

	/** Ô vừa kéo: đổi về thang toạ độ lưu (sơ đồ vẽ giãn theo `GRAPH_SCALE`). */
	function onMoved(key: string, x: number, y: number) {
		const s = statusOf(key);
		if (s) {
			s.posX = Math.round(x / GRAPH_SCALE.x);
			s.posY = Math.round(y / GRAPH_SCALE.y);
		}
	}

	function toggleFrom(t: EditTransition, key: string) {
		t.fromKeys = t.fromKeys.includes(key) ? t.fromKeys.filter(k => k !== key) : [...t.fromKeys, key];
	}
	function toggleActor(t: EditTransition, a: TaskTransitionActor) {
		t.actors = t.actors.includes(a) ? t.actors.filter(x => x !== a) : [...t.actors, a];
	}
	function setInitial(key: string) {
		if (model.value) model.value.initialKey = key;
	}
	function moveColumn(key: string, dir: -1 | 1) {
		const list = model.value?.statuses;
		if (!list) return;
		const i = list.findIndex(s => s.key === key);
		const j = i + dir;
		if (i < 0 || j < 0 || j >= list.length) return;
		[list[i], list[j]] = [list[j]!, list[i]!];
	}

	function removeTransition(key: string) {
		const m = model.value;
		if (!m) return;
		m.transitions = m.transitions.filter(t => t.key !== key);
		selected.value = null;
	}

	/** Xoá trạng thái: còn việc thì phải chọn nơi dời (chỉ trạng thái cùng nhóm, bridge mục 34.5). */
	const deleting = ref<{ key: string; moveTo: string | null } | null>(null);
	const moveTargets = computed(() => {
		const s = selStatus.value;
		if (!s || !model.value) return [];
		return model.value.statuses.filter(x => x.key !== s.key && x.category === s.category).map(x => ({ value: x.key, label: x.name }));
	});
	function askDelete() {
		const s = selStatus.value;
		if (!s) return;
		deleting.value = { key: s.key, moveTo: moveTargets.value[0]?.value ?? null };
	}
	function confirmDelete() {
		const m = model.value;
		const d = deleting.value;
		const s = selStatus.value;
		if (!m || !d || !s) return;
		const needsMove = !!s.id && s.taskCount > 0;
		if (needsMove && !d.moveTo) return;
		model.value = removeStatus(m, s.key, needsMove ? d.moveTo : null);
		deleting.value = null;
		selected.value = null;
	}

	// ─── Lưu ─────────────────────────────────────────────────────────────────
	const saving = ref(false);
	/** 409 `TASK_WORKFLOW_VERSION_CONFLICT`: người khác vừa lưu. */
	const conflict = ref('');
	/** Câu sai luật trước khi gửi, hay câu 400 của máy chủ. */
	const serverErrors = ref<string[]>([]);
	const localErrors = computed(() => (model.value ? validateModel(model.value) : []));

	/**
	 * Lưu cả sơ đồ. Câu sai luật tự kiểm (`localErrors`) chỉ hiện để nhắc, vẫn gửi đi: máy chủ là nơi kiểm cuối và trả
	 * đúng câu chỉ chỗ sai (400 `TASK_WORKFLOW_INVALID`), giao diện hiện nguyên câu đó.
	 */
	async function save() {
		const m = model.value;
		if (!m || !canEdit.value) return;
		saving.value = true;
		serverErrors.value = [];
		try {
			const w = await service.save(id.value, saveBodyOf(m));
			const keep = selected.value;
			adopt(w);
			// Trạng thái cũ giữ mã (id); bước có id mới sau mỗi lần lưu nên bỏ chọn bước.
			selected.value = keep?.kind === 'status' && w.statuses.some(s => String(s.id) === keep.key) ? keep : null;
			toast.success('Đã cập nhật quy trình');
		} catch (err) {
			const info = taskErrorInfo(err, 'Chưa lưu được quy trình.');
			if (info.code === 'TASK_WORKFLOW_VERSION_CONFLICT') {
				conflict.value = info.message;
				toast.warning(info.message);
			} else {
				toast.error(info.message);
				serverErrors.value = [info.message];
				const statusId = info.details.statusId;
				if (typeof statusId === 'number' && statusOf(String(statusId))) selectStatus(String(statusId));
			}
		} finally {
			saving.value = false;
		}
	}

	function discardChanges() {
		if (workflow.value) adopt(workflow.value);
		selected.value = null;
	}

	// ─── Rời trang khi còn thay đổi chưa lưu ─────────────────────────────────
	const leaveTo = ref<string | null>(null);
	let leaving = false;
	onBeforeRouteLeave(to => {
		if (leaving || !dirty.value) return true;
		leaveTo.value = to.fullPath;
		return false;
	});
	function leaveAnyway() {
		const to = leaveTo.value;
		leaveTo.value = null;
		leaving = true;
		if (to) router.push(to);
	}

	const panelRef = ref<HTMLElement | null>(null);
	function focusPanel() {
		nextTick(() => panelRef.value?.querySelector<HTMLInputElement>('input[data-autofocus]')?.select());
	}

	const CATEGORY_OPTIONS = BOARD_STATUSES.map(c => ({ value: c, label: STATUS_LABELS[c] }));
	const INPUT =
		'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
	const LABEL = 'block text-xs font-medium text-gray-600 dark:text-gray-300';
	const TOOL =
		'inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800';
	const CHIP_ON = 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-100';
	const CHIP_OFF = 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800';

	function categoryLabel(c: TaskStatus) {
		return STATUS_LABELS[c];
	}
</script>

<template>
	<div class="flex min-h-full flex-col gap-3 pb-24">
		<nav class="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400" aria-label="Đường dẫn">
			<NuxtLink to="/cong-viec/quy-trinh" class="inline-flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400">Quy trình</NuxtLink>
			<template v-if="workflow">
				<Icon name="heroicons:chevron-right" class="h-3.5 w-3.5" aria-hidden="true" />
				<span class="truncate text-gray-700 dark:text-gray-200">{{ workflow.name }}</span>
			</template>
		</nav>

		<div v-if="loading" class="h-96 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		<TaskEmptyState
			v-else-if="notFound"
			kind="filtered"
			title="Không có quy trình này"
			description="Quy trình đã bị xoá hoặc đường dẫn sai."
			action-label="Về danh sách quy trình"
			@action="router.push('/cong-viec/quy-trinh')"
		/>
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được quy trình" :description="loadError" action-label="Thử lại" @action="load" />

		<template v-else-if="workflow && model">
			<!-- Tên, mô tả, dự án đang dùng, nút lưu -->
			<div class="flex flex-col gap-3 lg:flex-row lg:items-start">
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-center gap-2">
						<input
							v-if="editable"
							v-model="model.name"
							maxlength="100"
							class="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xl font-bold text-gray-900 hover:border-gray-300 focus:border-brand-500 focus:outline-none dark:text-white"
							aria-label="Tên quy trình"
							data-testid="wf-edit-name"
						/>
						<h1 v-else class="text-xl font-bold text-gray-900 dark:text-white">{{ workflow.name }}</h1>
						<span class="cursor-help text-sm text-gray-400" :title="WORKFLOW_HINTS.page" aria-label="Quy trình là gì">ⓘ</span>
						<span v-if="workflow.isDefault" class="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">Mặc định</span>
						<span v-if="workflow.archivedAt" class="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">Đã cất</span>
					</div>
					<input
						v-if="editable"
						v-model="model.description"
						maxlength="500"
						placeholder="Mô tả ngắn, VD có kiểm thử và chờ phát hành"
						class="mt-1 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm text-gray-600 hover:border-gray-300 focus:border-brand-500 focus:outline-none dark:text-gray-300"
						aria-label="Mô tả quy trình"
					/>
					<p v-else-if="workflow.description" class="mt-1 text-sm text-gray-600 dark:text-gray-300">{{ workflow.description }}</p>
					<details class="mt-1 px-1 text-sm text-gray-600 dark:text-gray-300" data-testid="wf-projects">
						<summary class="cursor-pointer select-none">
							{{ workflow.projectCount ? `Đang dùng ở ${workflow.projectCount} dự án` : 'Chưa dự án nào dùng quy trình này' }}
						</summary>
						<p v-if="workflow.projectCount > workflow.projects.length" class="mt-1 text-xs text-gray-500">
							{{ workflow.projects.length ? 'Chỉ hiện những dự án bạn xem được.' : 'Bạn không thuộc dự án nào trong số này.' }}
						</p>
						<ul v-if="workflow.projects.length" class="mt-1 flex flex-wrap gap-1.5">
							<li v-for="p in workflow.projects" :key="p.id">
								<NuxtLink :to="`/cong-viec/du-an/${p.code}?tab=phases`" class="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700">
									<span class="font-bold">{{ p.code }}</span>{{ p.name }}
								</NuxtLink>
							</li>
						</ul>
					</details>
				</div>
				<div v-if="editable" class="flex shrink-0 flex-wrap items-center gap-2">
					<span v-if="dirty" class="text-xs text-amber-700 dark:text-amber-400" data-testid="wf-dirty">Có thay đổi chưa lưu</span>
					<CommonAppButton v-if="dirty" variant="secondary" size="sm" :disabled="saving" @click="discardChanges">Bỏ thay đổi</CommonAppButton>
					<CommonAppButton size="sm" :loading="saving" :disabled="!dirty || !editable" data-testid="wf-save" @click="save">Cập nhật quy trình</CommonAppButton>
				</div>
			</div>

			<p v-if="canEdit && narrow" class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100" data-testid="wf-phone-note">
				Trên điện thoại chỉ xem được quy trình. Sửa sơ đồ trên máy tính để kéo thả được ô và mũi tên.
			</p>
			<p v-else-if="!canEdit" class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-300" data-testid="wf-readonly-note">
				{{ workflow.archivedAt ? 'Quy trình đã cất nên chỉ xem được.' : 'Bạn chỉ xem được quy trình này. Tạo, sửa quy trình cần quyền riêng do quản trị hệ thống cấp.' }}
			</p>

			<!-- Người khác vừa lưu (409 TASK_WORKFLOW_VERSION_CONFLICT) -->
			<div v-if="conflict" class="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100" data-testid="wf-conflict">
				<Icon name="heroicons:exclamation-triangle" class="h-5 w-5 shrink-0" aria-hidden="true" />
				<span class="min-w-0 flex-1">{{ conflict }} Tải bản mới thì thay đổi bạn đang sửa sẽ mất.</span>
				<CommonAppButton size="sm" variant="outline" @click="load">Tải bản mới</CommonAppButton>
			</div>
			<ul v-if="serverErrors.length" class="space-y-0.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-200" data-testid="wf-errors">
				<li v-for="e in serverErrors" :key="e">{{ e }}</li>
			</ul>
			<div
				v-else-if="editable && dirty && localErrors.length"
				class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
				data-testid="wf-local-errors"
			>
				<p class="font-medium">Quy trình chưa hợp lệ, lưu bây giờ máy chủ sẽ từ chối:</p>
				<ul class="mt-0.5 list-disc pl-5">
					<li v-for="e in localErrors" :key="e">{{ e }}</li>
				</ul>
			</div>

			<!-- Thanh công cụ -->
			<div class="flex flex-wrap items-center gap-2">
				<template v-if="editable">
					<button type="button" :class="TOOL" data-testid="wf-add-status" @click="addStatus">
						<Icon name="heroicons:plus" class="h-4 w-4" aria-hidden="true" />Thêm trạng thái
					</button>
					<button type="button" :class="TOOL" data-testid="wf-add-transition" @click="addTransition()">
						<Icon name="heroicons:arrow-long-right" class="h-4 w-4" aria-hidden="true" />Thêm bước chuyển
					</button>
				</template>
				<div class="flex rounded-lg bg-gray-100 p-0.5 text-sm dark:bg-gray-800" role="tablist" aria-label="Cách xem quy trình">
					<button
						v-for="t in [{ key: 'diagram', label: 'Sơ đồ' }, { key: 'text', label: 'Chữ' }] as const"
						:key="t.key"
						type="button"
						role="tab"
						:aria-selected="tab === t.key"
						class="rounded-md px-3 py-1 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
						:class="tab === t.key ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'"
						:data-testid="`wf-tab-${t.key}`"
						@click="tab = t.key"
					>
						{{ t.label }}
					</button>
				</div>
				<label v-if="tab === 'diagram'" class="inline-flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
					<button
						type="button"
						role="switch"
						:aria-checked="showLabels"
						class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500"
						:class="showLabels ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'"
						data-testid="wf-toggle-labels"
						@click="showLabels = !showLabels"
					>
						<span class="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform" :class="showLabels ? 'translate-x-4' : 'translate-x-0.5'" />
					</button>
					Hiện tên bước
				</label>
				<span class="ml-auto hidden text-xs text-gray-500 lg:inline dark:text-gray-400">
					{{ model.statuses.length }} trạng thái · {{ model.transitions.length }} bước chuyển
				</span>
			</div>

			<div class="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
				<!-- Sơ đồ -->
				<div v-if="tab === 'diagram'" class="h-[60vh] min-h-[22rem] flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white lg:h-auto lg:min-h-[34rem] dark:border-gray-700 dark:bg-gray-900">
					<TaskWorkflowDiagram
						:flow-id="`wf-edit-${workflow.id}`"
						:nodes="graph.nodes"
						:edges="graph.edges"
						:editable="editable"
						:highlight-transition="selTransition?.key ?? null"
						:highlight-status="selStatus?.key ?? null"
						minimap
						@status-click="selectStatus"
						@transition-click="selectTransition"
						@status-moved="onMoved"
						@connect="onConnect"
						@pane-click="selected = null"
					/>
				</div>

				<!-- Chữ: đọc được trên điện thoại; thứ tự ở đây là thứ tự cột trên bảng việc -->
				<div v-else class="flex-1 space-y-2" data-testid="wf-text">
					<p class="text-xs text-gray-500 dark:text-gray-400">Thứ tự trạng thái dưới đây là thứ tự cột trên Bảng việc của dự án.</p>
					<ol class="space-y-2">
						<li
							v-for="(s, i) in model.statuses"
							:key="s.key"
							class="rounded-xl border bg-white p-3 dark:bg-gray-900"
							:class="selStatus?.key === s.key ? 'border-brand-500 ring-1 ring-brand-500' : 'border-gray-200 dark:border-gray-700'"
							:data-testid="`wf-text-status-${s.name}`"
						>
							<div class="flex flex-wrap items-center gap-2">
								<button type="button" class="inline-flex h-7 items-center rounded-md border-2 px-2.5 text-xs font-bold uppercase" :class="STATUS_TONE[s.category].node" @click="selectStatus(s.key)">
									{{ s.name || 'Chưa có tên' }}
								</button>
								<span class="text-xs text-gray-500 dark:text-gray-400">{{ categoryLabel(s.category) }}</span>
								<span v-if="s.key === model.initialKey" class="rounded bg-gray-800 px-1.5 py-0.5 text-[11px] font-semibold text-white dark:bg-gray-200 dark:text-gray-900">Bắt đầu</span>
								<span v-if="s.taskCount" class="text-xs text-gray-500 dark:text-gray-400">{{ s.taskCount }} việc</span>
								<span v-if="editable" class="ml-auto flex gap-1">
									<button type="button" class="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-gray-800" :disabled="i === 0" :aria-label="`Đưa ${s.name} lên trước`" @click="moveColumn(s.key, -1)">
										<Icon name="heroicons:arrow-up" class="h-4 w-4" />
									</button>
									<button type="button" class="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-gray-800" :disabled="i === model.statuses.length - 1" :aria-label="`Đưa ${s.name} xuống sau`" @click="moveColumn(s.key, 1)">
										<Icon name="heroicons:arrow-down" class="h-4 w-4" />
									</button>
								</span>
							</div>
							<ul v-if="transitionsOf(model, s.key).outgoing.filter(t => !t.fromAny).length" class="mt-2 space-y-1 border-l-2 border-gray-100 pl-3 dark:border-gray-800">
								<li v-for="t in transitionsOf(model, s.key).outgoing.filter(t => !t.fromAny)" :key="t.key" class="text-sm">
									<button type="button" class="text-left hover:underline" @click="selectTransition(t.key)">
										<span class="font-medium text-gray-800 dark:text-gray-100">{{ t.name || 'Chưa có tên' }}</span>
										<span class="text-gray-400"> → </span>
										<span class="font-semibold">{{ statusName(t.toKey) }}</span>
									</button>
									<span class="ml-1 text-xs text-gray-500 dark:text-gray-400">({{ t.actors.map(a => WORKFLOW_ACTOR_LABELS[a].toLowerCase()).join(', ') }})</span>
								</li>
							</ul>
						</li>
					</ol>
					<div v-if="model.transitions.some(t => t.fromAny)" class="rounded-xl border border-dashed border-gray-300 bg-white p-3 dark:border-gray-600 dark:bg-gray-900">
						<p class="text-sm font-semibold text-gray-800 dark:text-gray-100">Bước từ Bất kỳ trạng thái</p>
						<ul class="mt-1 space-y-1">
							<li v-for="t in model.transitions.filter(x => x.fromAny)" :key="t.key" class="text-sm">
								<button type="button" class="text-left hover:underline" @click="selectTransition(t.key)">
									<span class="font-medium">{{ t.name || 'Chưa có tên' }}</span><span class="text-gray-400"> → </span><span class="font-semibold">{{ statusName(t.toKey) }}</span>
								</button>
								<span class="ml-1 text-xs text-gray-500 dark:text-gray-400">({{ t.actors.map(a => WORKFLOW_ACTOR_LABELS[a].toLowerCase()).join(', ') }})</span>
							</li>
						</ul>
					</div>
				</div>

				<!-- Panel bên phải -->
				<aside
					ref="panelRef"
					class="w-full shrink-0 space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm lg:w-80 dark:border-gray-700 dark:bg-gray-900"
					aria-label="Sửa mục đang chọn"
					data-testid="wf-panel"
				>
					<!-- Trạng thái -->
					<template v-if="selStatus">
						<div class="flex items-center justify-between">
							<h2 class="font-semibold text-gray-900 dark:text-white">Trạng thái</h2>
							<button type="button" class="rounded p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Bỏ chọn" @click="selected = null">
								<Icon name="heroicons:x-mark" class="h-4 w-4" />
							</button>
						</div>
						<label :class="LABEL">
							Tên
							<input v-model="selStatus.name" :disabled="!editable" maxlength="50" :class="INPUT" data-autofocus data-testid="wf-status-name" />
						</label>
						<div>
							<UiSelect
								:model-value="selStatus.category"
								label="Nhóm"
								:options="CATEGORY_OPTIONS"
								:disabled="!editable"
								:hint="WORKFLOW_HINTS.category"
								data-testid="wf-status-category"
								@update:model-value="v => v && selStatus && (selStatus.category = v as TaskStatus)"
							/>
							<p
								v-if="selStatus.id && selStatus.taskCount && originalCategory(selStatus) && originalCategory(selStatus) !== selStatus.category"
								class="mt-1 text-xs text-amber-700 dark:text-amber-400"
							>
								Trạng thái đang có {{ selStatus.taskCount }} việc. Máy chủ sẽ không cho đổi nhóm, bạn thêm trạng thái mới rồi dời việc sang.
							</p>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							<span v-if="selStatus.key === model.initialKey" class="rounded bg-gray-800 px-1.5 py-0.5 text-xs font-semibold text-white dark:bg-gray-200 dark:text-gray-900">Trạng thái đầu</span>
							<CommonAppButton
								v-else-if="editable"
								size="xs"
								variant="soft"
								:disabled="selStatus.category !== 'TODO' && selStatus.category !== 'IN_PROGRESS'"
								:title="WORKFLOW_HINTS.initial"
								@click="setInitial(selStatus.key)"
							>
								Đặt làm trạng thái đầu
							</CommonAppButton>
							<span class="text-xs text-gray-500 dark:text-gray-400">{{ selStatus.taskCount ? `${selStatus.taskCount} việc đang ở đây` : 'Chưa có việc nào' }}</span>
						</div>
						<div>
							<p :class="LABEL">Bước đi ra</p>
							<ul class="mt-1 space-y-1">
								<li v-for="t in transitionsOf(model, selStatus.key).outgoing" :key="t.key">
									<button type="button" class="text-left text-sm hover:underline" @click="selectTransition(t.key)">
										{{ t.name || 'Chưa có tên' }} → {{ statusName(t.toKey) }}<span v-if="t.fromAny" class="text-xs text-gray-500"> (Bất kỳ)</span>
									</button>
								</li>
								<li v-if="!transitionsOf(model, selStatus.key).outgoing.length" class="text-xs text-gray-500">Chưa có bước nào đi ra.</li>
							</ul>
							<CommonAppButton v-if="editable" size="xs" variant="soft" class="mt-1.5" @click="addTransition(selStatus.key)">Thêm bước từ trạng thái này</CommonAppButton>
						</div>
						<div v-if="editable" class="border-t border-gray-100 pt-3 dark:border-gray-800">
							<CommonAppButton v-if="!deleting" size="sm" variant="danger_outline" data-testid="wf-status-delete" @click="askDelete">Xoá trạng thái</CommonAppButton>
							<div v-else class="space-y-2 rounded-lg bg-rose-50 p-2.5 dark:bg-rose-900/20" data-testid="wf-status-delete-box">
								<template v-if="selStatus.id && selStatus.taskCount">
									<p class="text-rose-800 dark:text-rose-200">
										Trạng thái này đang có {{ selStatus.taskCount }} việc. Chọn trạng thái cùng nhóm {{ categoryLabel(selStatus.category) }} để dời việc sang.
									</p>
									<UiSelect
										v-if="moveTargets.length"
										size="sm"
										:model-value="deleting.moveTo ?? undefined"
										:options="moveTargets"
										placeholder="Dời việc sang"
										data-testid="wf-status-move-to"
										@update:model-value="v => deleting && (deleting.moveTo = v == null ? null : String(v))"
									/>
									<p v-else class="text-xs text-rose-700 dark:text-rose-300">Chưa có trạng thái nào khác cùng nhóm. Thêm một trạng thái cùng nhóm trước.</p>
								</template>
								<p v-else class="text-rose-800 dark:text-rose-200">Xoá trạng thái và mọi bước đi vào nó. Bấm Cập nhật quy trình mới lưu.</p>
								<div class="flex justify-end gap-2">
									<CommonAppButton size="xs" variant="secondary" @click="deleting = null">Huỷ</CommonAppButton>
									<CommonAppButton
										size="xs"
										variant="danger"
										:disabled="!!selStatus.id && selStatus.taskCount > 0 && !deleting.moveTo"
										data-testid="wf-status-delete-confirm"
										@click="confirmDelete"
									>
										Xoá
									</CommonAppButton>
								</div>
							</div>
						</div>
					</template>

					<!-- Bước chuyển -->
					<template v-else-if="selTransition">
						<div class="flex items-center justify-between">
							<h2 class="font-semibold text-gray-900 dark:text-white">Bước chuyển</h2>
							<button type="button" class="rounded p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Bỏ chọn" @click="selected = null">
								<Icon name="heroicons:x-mark" class="h-4 w-4" />
							</button>
						</div>
						<label :class="LABEL">
							Tên bước
							<input v-model="selTransition.name" :disabled="!editable" maxlength="60" :class="INPUT" data-autofocus data-testid="wf-transition-name" />
						</label>
						<div>
							<p :class="LABEL">Đi từ</p>
							<label class="mt-1 inline-flex cursor-pointer items-center gap-2">
								<input v-model="selTransition.fromAny" type="checkbox" :disabled="!editable" class="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" data-testid="wf-transition-any" />
								Bất kỳ trạng thái nào
								<span class="cursor-help text-xs text-gray-400" :title="WORKFLOW_HINTS.fromAny">ⓘ</span>
							</label>
							<div v-if="!selTransition.fromAny" class="mt-1.5 flex flex-wrap gap-1.5" data-testid="wf-transition-from">
								<button
									v-for="s in model.statuses.filter(x => x.key !== selTransition!.toKey)"
									:key="s.key"
									type="button"
									:disabled="!editable"
									class="rounded-full border px-2 py-0.5 text-xs font-medium"
									:class="selTransition.fromKeys.includes(s.key) ? CHIP_ON : CHIP_OFF"
									:aria-pressed="selTransition.fromKeys.includes(s.key)"
									@click="toggleFrom(selTransition, s.key)"
								>
									{{ s.name || 'Chưa có tên' }}
								</button>
							</div>
						</div>
						<UiSelect
							:model-value="selTransition.toKey"
							label="Đi tới"
							:options="model.statuses.map(s => ({ value: s.key, label: s.name || 'Chưa có tên' }))"
							:disabled="!editable"
							data-testid="wf-transition-to"
							@update:model-value="
								v => {
									if (v != null && selTransition) {
										selTransition.toKey = String(v);
										selTransition.fromKeys = selTransition.fromKeys.filter(k => k !== String(v));
									}
								}
							"
						/>
						<div>
							<p :class="LABEL">
								Ai được bấm <span class="cursor-help text-gray-400" :title="WORKFLOW_HINTS.actors">ⓘ</span>
							</p>
							<div class="mt-1.5 flex flex-wrap gap-1.5" data-testid="wf-transition-actors">
								<button
									v-for="a in WORKFLOW_ACTORS"
									:key="a"
									type="button"
									:disabled="!editable"
									class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium"
									:class="selTransition.actors.includes(a) ? CHIP_ON : CHIP_OFF"
									:aria-pressed="selTransition.actors.includes(a)"
									:data-testid="`wf-actor-${a}`"
									@click="toggleActor(selTransition, a)"
								>
									<Icon v-if="selTransition.actors.includes(a)" name="heroicons:check" class="h-3 w-3" aria-hidden="true" />
									{{ WORKFLOW_ACTOR_LABELS[a] }}
								</button>
							</div>
							<p v-if="!selTransition.actors.length" class="mt-1 text-xs text-rose-600">Chọn ít nhất một người được bấm.</p>
						</div>
						<label class="flex cursor-pointer items-center gap-2">
							<input v-model="selTransition.requireReason" type="checkbox" :disabled="!editable" class="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
							Bắt nhập lý do
						</label>
						<label class="flex cursor-pointer items-center gap-2">
							<input v-model="selTransition.onlySelfTask" type="checkbox" :disabled="!editable" class="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" />
							Chỉ cho việc tự giao cho mình
						</label>
						<p v-if="statusOf(selTransition.toKey)?.category === 'CANCELLED'" class="text-xs text-gray-500 dark:text-gray-400">Sang nhóm Đã huỷ luôn phải ghi lý do.</p>
						<div v-if="editable" class="border-t border-gray-100 pt-3 dark:border-gray-800">
							<CommonAppButton size="sm" variant="danger_outline" data-testid="wf-transition-delete" @click="removeTransition(selTransition.key)">Xoá bước</CommonAppButton>
						</div>
					</template>

					<template v-else>
						<h2 class="font-semibold text-gray-900 dark:text-white">{{ editable ? 'Sửa quy trình' : 'Quy trình' }}</h2>
						<ul class="list-disc space-y-1 pl-4 text-gray-600 dark:text-gray-300">
							<li>Bấm một ô trạng thái hay một mũi tên để xem{{ editable ? ', sửa' : '' }} ở đây.</li>
							<template v-if="editable">
								<li>Kéo từ chấm xanh cạnh một ô sang ô khác để thêm bước chuyển.</li>
								<li>Kéo từ ô Bắt đầu sang một trạng thái để đổi trạng thái đầu.</li>
								<li>Màu ô theo nhóm: Chưa làm xám, Đang làm và Chờ nghiệm thu xanh dương, Hoàn thành xanh lá, Đã huỷ đỏ nhạt.</li>
								<li>Sửa xong bấm Cập nhật quy trình. Mọi dự án dùng quy trình này đổi theo.</li>
							</template>
						</ul>
					</template>
				</aside>
			</div>
		</template>

		<RecruitConfirmModal
			v-if="leaveTo"
			title="Bỏ thay đổi chưa lưu?"
			description="Bạn đã sửa quy trình mà chưa bấm Cập nhật quy trình. Rời trang thì thay đổi sẽ mất."
			confirm-label="Rời trang"
			@confirm="leaveAnyway"
			@close="leaveTo = null"
		/>
	</div>
</template>
