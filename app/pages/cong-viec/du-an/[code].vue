<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskActionDialogHost from '~/components/modules/tasks/TaskActionDialogHost.vue';
	import TaskCreateModal from '~/components/modules/tasks/TaskCreateModal.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskProjectFormModal from '~/components/modules/tasks/TaskProjectFormModal.vue';
	import TaskProjectMembers from '~/components/modules/tasks/TaskProjectMembers.vue';
	import TaskProjectOverview from '~/components/modules/tasks/TaskProjectOverview.vue';
	import TaskProjectPhases from '~/components/modules/tasks/TaskProjectPhases.vue';
	import TaskProjectSettings from '~/components/modules/tasks/TaskProjectSettings.vue';
	import TaskProjectStatusBadge from '~/components/modules/tasks/TaskProjectStatusBadge.vue';
	import TaskSprintPlanner from '~/components/modules/tasks/TaskSprintPlanner.vue';
	import { useAuthStore } from '~/stores/auth';
	import { useTasksService } from '~/services/tasks.service';
	import { tasksSprintTour } from '~/tours/tasks';
	import type { TaskDetail, TaskProjectDetail } from '~/types/tasks.types';
	import { shortDate, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * UI-04 Một dự án: phần quản lý. Thẻ Giai đoạn (mặc định từ 01/12/2026: giai đoạn có thời gian, trọng số, tiến độ);
	 * Việc chờ xếp và Đợt khi dự án bật đợt; Tổng quan; Thành viên; Cài đặt cho quản lý dự án. Trạng thái dự án: Đang
	 * chạy, Tạm dừng, Hoàn thành; đang chạy mà qua hạn chót thì hiện Quá hạn. Xem và làm việc của dự án nằm ở trang Công việc, phạm vi dự án
	 * (`/cong-viec?scope=project&project=HQ`): thẻ Việc ở đây chuyển sang đó, và đường dẫn cũ không có `tab`
	 * (thẻ Việc là thẻ mặc định trước đây, cả link của trợ lý AI) cũng được chuyển sang, kèm bộ lọc.
	 * Đường dẫn mang MÃ dự án (`/cong-viec/du-an/HQ`); `GET /task-projects/:id` nhận cả mã, còn route con
	 * của dự án chỉ nhận id số nên trang dùng `project.id` cho chúng.
	 *
	 * Dự án mẫu (D-Q4) có nhãn "Dự án mẫu" và nút Xoá cho người tạo; xoá bị chặn vì đã có dữ liệu người
	 * khác (409 `TASK_SAMPLE_HAS_OTHERS`) thì hộp hiện câu của máy chủ và gợi ý Đóng dự án.
	 */
	definePageMeta({
		middleware: to => {
			const { tab, ...rest } = to.query;
			if (tab && tab !== 'tasks') return;
			return navigateTo(
				{ path: '/cong-viec', query: { ...rest, scope: 'project', project: String(to.params.code ?? '') } },
				{ replace: true },
			);
		},
	});

	const route = useRoute();
	const router = useRouter();
	const authStore = useAuthStore();
	const service = useTasksService();
	const toast = useToast();
	const { canUse, canWrite } = useModuleAccess();
	const readOnly = computed(() => !canWrite('TASKS'));
	const codeParam = computed(() => String(route.params.code ?? ''));
	useHead({ title: () => `Dự án ${codeParam.value}` });

	const project = ref<TaskProjectDetail | null>(null);
	const loading = ref(true);
	const loadError = ref('');
	const notFound = ref(false);

	async function load(silent = false) {
		if (!silent) loading.value = true;
		loadError.value = '';
		notFound.value = false;
		try {
			// Lần đầu mở theo mã trên đường dẫn (máy chủ nhận cả mã lẫn id); tải lại sau thao tác thì dùng id.
			project.value = await service.getProject(project.value?.id ?? codeParam.value);
		} catch (err) {
			const info = taskErrorInfo(err, 'Chưa tải được dự án.');
			if (info.code === 'TASK_PROJECT_NOT_FOUND' || info.status === 404) notFound.value = true;
			else loadError.value = info.message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(() => {
		if (canUse('TASKS')) load();
		else loading.value = false;
	});

	type Tab = 'tasks' | 'phases' | 'sprints' | 'overview' | 'members' | 'settings';
	const tab = computed<Tab>(() => {
		const t = String(route.query.tab ?? 'phases');
		if (t === 'sprints' && !project.value?.useSprints) return 'phases';
		if (t === 'settings' && !(project.value?.canManage && !readOnly.value)) return 'phases';
		return (['phases', 'sprints', 'overview', 'members', 'settings'] as Tab[]).includes(t as Tab) ? (t as Tab) : 'phases';
	});

	/** Trang Công việc, phạm vi dự án này; `query` thêm bộ lọc hay việc cần mở. */
	function openTasks(query: Record<string, string> = {}) {
		const p = project.value;
		router.push({ path: '/cong-viec', query: { scope: 'project', project: p?.code ?? codeParam.value, ...query } });
	}
	function setTab(t: Tab) {
		if (t === 'tasks') openTasks();
		else router.replace({ query: { ...route.query, tab: t } });
	}
	const tabs = computed(() => {
		const p = project.value;
		const list: Array<{ key: Tab; label: string }> = [
			{ key: 'phases', label: 'Giai đoạn' },
			{ key: 'tasks', label: 'Việc' },
		];
		if (p?.useSprints) list.push({ key: 'sprints', label: 'Việc chờ xếp và Đợt' });
		list.push({ key: 'overview', label: 'Tổng quan' });
		list.push({ key: 'members', label: `Thành viên (${p?.members.length ?? 0})` });
		if (p?.canManage && !readOnly.value) list.push({ key: 'settings', label: 'Cài đặt' });
		return list;
	});

	/** Bấm một ô trên Tổng quan: sang trang Công việc của dự án, Danh sách, đã lọc sẵn. */
	function applyFilter(patch: Record<string, string>) {
		openTasks({ mode: 'list', ...patch });
	}

	const isAdmin = computed(() => authStore.user?.role === 'ADMIN');
	const isContributor = computed(() => project.value?.myRole === 'MANAGER' || project.value?.myRole === 'MEMBER' || isAdmin.value);
	const canCreateTask = computed(() => !readOnly.value && project.value?.status === 'ACTIVE' && isContributor.value);

	const panel = useTaskPanel();
	const showCreate = ref(false);
	function onCreated(t: TaskDetail) {
		showCreate.value = false;
		// Thẻ Đợt có khung việc; các thẻ khác thì sang trang Công việc của dự án rồi mở khung.
		if (tab.value === 'sprints') panel.open(t.code);
		else openTasks({ task: t.code });
		load(true);
	}

	const showEdit = ref(false);
	/** Gợi ý loại hình khi sửa dự án; tải lúc mở form, hỏng thì không gợi ý. */
	const categories = ref<string[]>([]);
	watch(showEdit, async open => {
		if (!open || categories.value.length) return;
		categories.value = await service.projectCategories().catch(() => []);
	});
	function onSaved(p: TaskProjectDetail) {
		showEdit.value = false;
		project.value = p;
	}

	// ─── Trạng thái dự án ───────────────────────────────────────────────────
	/** Tạm dừng và Hoàn thành hỏi lại trước; Chạy lại làm luôn. */
	type StatusMove = 'pause' | 'close' | 'reopen';
	const STATUS_MOVES: Record<StatusMove, { title: string; description: string; confirm: string; done: string }> = {
		pause: {
			title: 'Tạm dừng dự án',
			description: 'Dự án tạm dừng thì không thêm việc mới được, việc đang có vẫn làm tiếp. Bạn cho chạy lại bất cứ lúc nào.',
			confirm: 'Tạm dừng',
			done: 'Đã tạm dừng dự án',
		},
		close: {
			title: 'Hoàn thành dự án',
			description: 'Dự án hoàn thành thì không thêm việc mới được, việc đang có vẫn làm tiếp. Bạn mở lại được bất cứ lúc nào.',
			confirm: 'Hoàn thành dự án',
			done: 'Đã chuyển dự án sang Hoàn thành',
		},
		reopen: { title: '', description: '', confirm: '', done: 'Dự án đã chạy lại' },
	};
	const confirmMove = ref<StatusMove | null>(null);
	const busy = ref(false);
	async function moveStatus(move: StatusMove) {
		const p = project.value;
		if (!p) return;
		busy.value = true;
		try {
			project.value =
				move === 'pause' ? await service.pauseProject(p.id) : move === 'close' ? await service.closeProject(p.id) : await service.reopenProject(p.id);
			toast.success(STATUS_MOVES[move].done);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			busy.value = false;
			confirmMove.value = null;
		}
	}
	const today = vnToday();

	// ─── Dự án mẫu ──────────────────────────────────────────────────────────
	const canDeleteSample = computed(
		() => !!project.value?.isSample && !readOnly.value && (project.value.createdBy.id === authStore.user?.id || isAdmin.value),
	);
	const confirmDelete = ref(false);
	const deleteBlocked = ref('');
	async function deleteSample() {
		const p = project.value;
		if (!p) return;
		busy.value = true;
		try {
			await service.deleteProject(p.id);
			toast.success(`Đã xoá dự án mẫu ${p.code}`);
			confirmDelete.value = false;
			router.push('/cong-viec/du-an');
		} catch (err) {
			const info = taskErrorInfo(err);
			if (info.code === 'TASK_SAMPLE_HAS_OTHERS') deleteBlocked.value = info.message;
			else toast.error(info.message);
		} finally {
			busy.value = false;
		}
	}
	function closeInstead() {
		confirmDelete.value = false;
		deleteBlocked.value = '';
		// Dự án đã hoàn thành sẵn thì không mở hộp.
		if (project.value?.status !== 'CLOSED') confirmMove.value = 'close';
	}

	const counts = computed(() => project.value?.taskCounts);

	// Hướng dẫn mở từ tab bên phải: Đợt bắt đầu ở danh sách Dự án (bấm mở một dự án) rồi chạy tiếp ở đây.
	// Bảng việc và Tiến độ chạy ở trang Công việc.
	usePageTour(
		'tasks-sprints',
		() => tasksSprintTour({ useSprints: () => project.value?.useSprints ?? true, showSprints: () => setTab('sprints') }),
		() => canUse('TASKS') && !!project.value && tab.value === 'sprints',
	);
</script>

<template>
	<div class="space-y-4 pb-24">
		<nav class="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400" aria-label="Đường dẫn">
			<NuxtLink to="/cong-viec/du-an" class="inline-flex items-center gap-1 hover:text-brand-600 dark:hover:text-brand-400">
				<Icon name="heroicons:folder" class="h-4 w-4" aria-hidden="true" />Dự án
			</NuxtLink>
			<template v-if="project">
				<Icon name="heroicons:chevron-right" class="h-3.5 w-3.5" aria-hidden="true" />
				<span class="truncate text-gray-700 dark:text-gray-200">{{ project.name }}</span>
			</template>
		</nav>

		<div v-if="loading" class="space-y-3" aria-busy="true">
			<div class="h-8 w-1/2 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
			<div class="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>
		<TaskEmptyState
			v-else-if="notFound"
			kind="filtered"
			:title="`Không mở được dự án ${codeParam}`"
			description="Dự án không có, hoặc bạn không là thành viên. Bạn hỏi quản lý dự án để được thêm vào."
			action-label="Về danh sách dự án"
			@action="router.push('/cong-viec/du-an')"
		/>
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được dự án" :description="loadError" action-label="Thử lại" @action="load()" />

		<template v-else-if="project">
			<UiPageHeader
				:title="project.name"
				:description="project.description || `Dự án ${project.code}. Số hiệu mọi việc trong dự án bắt đầu bằng ${project.code}.`"
			>
				<CommonAppButton v-if="canCreateTask" data-testid="project-task-create" @click="showCreate = true">
					<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo việc
				</CommonAppButton>
				<CommonAppButton v-if="project.canManage && !readOnly" variant="secondary" @click="showEdit = true">Sửa</CommonAppButton>
				<CommonAppButton
					v-if="canDeleteSample"
					variant="danger_outline"
					data-testid="project-delete-sample"
					@click="confirmDelete = true; deleteBlocked = ''"
				>
					Xoá dự án mẫu
				</CommonAppButton>
				<template v-if="project.canManage && !readOnly">
					<CommonAppButton v-if="project.status === 'ACTIVE'" variant="outline" data-testid="project-pause" @click="confirmMove = 'pause'">
						<Icon name="heroicons:pause" class="mr-1 h-4 w-4" />Tạm dừng
					</CommonAppButton>
					<CommonAppButton
						v-if="project.status !== 'ACTIVE'"
						variant="outline"
						:loading="busy && !confirmMove && !confirmDelete"
						data-testid="project-reopen"
						@click="moveStatus('reopen')"
					>
						<Icon name="heroicons:play" class="mr-1 h-4 w-4" />{{ project.status === 'ON_HOLD' ? 'Tiếp tục' : 'Mở lại dự án' }}
					</CommonAppButton>
					<CommonAppButton v-if="project.status !== 'CLOSED'" variant="danger_outline" data-testid="project-close-toggle" @click="confirmMove = 'close'">
						Hoàn thành dự án
					</CommonAppButton>
				</template>
			</UiPageHeader>
			<CommonAppModuleNotice module="TASKS" />

			<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
				<span class="rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ project.code }}</span>
				<span
					v-if="project.isSample"
					class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
					data-testid="project-sample-badge"
				>
					Dự án mẫu
				</span>
				<TaskProjectStatusBadge :project="project" />
				<span v-if="project.category">Loại: {{ project.category }}</span>
				<span v-if="project.startDate || project.endDate" :class="project.overdue ? 'font-medium text-rose-600 dark:text-rose-400' : ''">
					{{ shortDate(project.startDate, today) }} – {{ shortDate(project.endDate, today) }}
				</span>
				<span v-if="project.viaDepartment">Bạn xem với tư cách trưởng phòng</span>
				<span v-else-if="project.myRoleLabel">Bạn là {{ project.myRoleLabel.toLowerCase() }}</span>
				<span v-if="project.department">{{ project.department.name }}</span>
				<span class="flex items-center gap-2" :title="`${project.progress.taskDone}/${project.progress.taskTotal} việc xong`">
					<span class="h-1.5 w-24 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
						<span class="block h-full rounded-full bg-brand-500" :style="{ width: `${project.progress.percent}%` }" />
					</span>
					<span class="font-semibold tabular-nums text-gray-800 dark:text-gray-100">{{ project.progress.percent }}%</span>
				</span>
				<span v-if="counts">{{ counts.TODO }} chưa làm · {{ counts.IN_PROGRESS }} đang làm · {{ counts.IN_REVIEW }} chờ nghiệm thu · {{ counts.DONE }} hoàn thành</span>
			</div>
			<p v-if="project.isSample" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
				Đây là dự án để thử. Việc trong dự án đều giao cho chính bạn nên không ai nhận thông báo, và không tính vào báo cáo. Thử xong thì xoá đi.
			</p>
			<p v-if="project.status !== 'ACTIVE'" class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-300">
				Dự án {{ project.status === 'ON_HOLD' ? 'đang tạm dừng' : 'đã hoàn thành' }} nên không thêm việc mới được. Việc đang có vẫn làm tiếp bình thường.
			</p>
			<!-- Trưởng phòng của một thành viên, không là thành viên (bridge mục 24): chỉ đọc. -->
			<p v-else-if="project.viaDepartment" class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-100" data-testid="project-via-department">
				Bạn xem với tư cách trưởng phòng vì có người trong phòng bạn tham gia dự án này. Bạn chỉ xem được, không sửa dự án, thành viên, nhóm hay đợt.
			</p>
			<p v-else-if="project.myRole === 'VIEWER'" class="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-300" data-testid="project-viewer-note">
				Bạn là người xem của dự án này nên chỉ xem được, không tạo việc, đổi nhóm hay bình luận.
			</p>

			<div class="flex gap-4 overflow-x-auto border-b border-gray-200 text-sm dark:border-gray-700" role="tablist">
				<button
					v-for="t in tabs"
					:key="t.key"
					type="button"
					role="tab"
					:aria-selected="tab === t.key"
					class="-mb-px shrink-0 border-b-2 px-1 pb-2 font-medium focus:outline-none focus:ring-2 focus:ring-brand-500"
					:class="tab === t.key ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-gray-600 dark:text-gray-400'"
					:data-testid="`project-tab-${t.key}`"
					@click="setTab(t.key)"
				>
					{{ t.label }}
				</button>
			</div>

			<TaskProjectPhases v-if="tab === 'phases'" :project="project" :read-only="readOnly" @changed="load(true)" />
			<TaskSprintPlanner
				v-else-if="tab === 'sprints'"
				:project="project"
				:read-only="readOnly"
				:can-plan="isContributor"
				:can-manage="project.canManage"
				:default-assignee-id="authStore.user?.id ?? null"
				@changed="load(true)"
			/>
			<TaskProjectOverview v-else-if="tab === 'overview'" :project-id="project.id" @filter="applyFilter" />
			<TaskProjectSettings v-else-if="tab === 'settings'" :project="project" :read-only="readOnly" @saved="onSaved" />
			<TaskProjectMembers v-else :project="project" :read-only="readOnly" @changed="load(true)" />

			<TaskCreateModal v-if="showCreate" :project-id="project.id" @close="showCreate = false" @created="onCreated" />
			<TaskProjectFormModal v-if="showEdit" :project="project" :categories="categories" @close="showEdit = false" @saved="onSaved" />
			<RecruitConfirmModal
				v-if="confirmMove && confirmMove !== 'reopen'"
				:title="STATUS_MOVES[confirmMove].title"
				:description="STATUS_MOVES[confirmMove].description"
				:confirm-label="STATUS_MOVES[confirmMove].confirm"
				:loading="busy"
				@confirm="confirmMove && moveStatus(confirmMove)"
				@close="confirmMove = null"
			/>
			<RecruitConfirmModal
				v-if="confirmDelete && !deleteBlocked"
				title="Xoá dự án mẫu"
				:description="`Xoá hẳn dự án ${project.code} cùng mọi việc, bình luận, file trong đó. Không lấy lại được.`"
				confirm-label="Xoá dự án mẫu"
				:loading="busy"
				@confirm="deleteSample"
				@close="confirmDelete = false"
			/>
			<RecruitConfirmModal
				v-if="confirmDelete && deleteBlocked"
				title="Không xoá được dự án mẫu"
				:description="deleteBlocked"
				:confirm-label="project.status !== 'CLOSED' ? 'Hoàn thành dự án' : 'Đã hiểu'"
				@confirm="closeInstead"
				@close="confirmDelete = false; deleteBlocked = ''"
			/>
		</template>
		<TaskActionDialogHost />
	</div>
</template>
