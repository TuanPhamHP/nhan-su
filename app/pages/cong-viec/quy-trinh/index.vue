<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import { useTaskWorkflowsService } from '~/services/task-workflows.service';
	import type { TaskWorkflowSummary } from '~/types/tasks.types';
	import { formatDate } from '~/utils/date';
	import { WORKFLOW_HINTS, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Danh sách quy trình của module Công việc (bridge mục 34.5): tên, số trạng thái, số bước, số dự án đang dùng. Ai dùng
	 * module cũng xem được và mở sơ đồ; người có quyền `task-workflow:manage` (ADMIN luôn có, `canManage` của máy chủ) thấy
	 * nút Tạo quy trình, Sửa, Cất. Quy trình "Cơ bản" và quy trình còn dự án dùng không cất được (409 `TASK_WORKFLOW_IN_USE`).
	 */
	useHead({ title: 'Quy trình' });

	const router = useRouter();
	const toast = useToast();
	const service = useTaskWorkflowsService();
	const { canUse, canWrite } = useModuleAccess();

	const items = ref<TaskWorkflowSummary[]>([]);
	const canManage = ref(false);
	const loading = ref(true);
	const loadError = ref('');
	const showArchived = ref(false);

	async function load() {
		loading.value = true;
		loadError.value = '';
		try {
			const res = await service.list(showArchived.value);
			items.value = res.items;
			canManage.value = res.canManage && canWrite('TASKS');
		} catch (err) {
			loadError.value = taskErrorInfo(err, 'Chưa tải được danh sách quy trình.').message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(() => {
		if (canUse('TASKS')) load();
		else loading.value = false;
	});
	watch(showArchived, load);

	// ─── Tạo quy trình ───────────────────────────────────────────────────────
	const creating = ref(false);
	const form = reactive({ name: '', description: '', copyFromId: null as number | null });
	const formError = ref('');
	const saving = ref(false);
	function openCreate() {
		form.name = '';
		form.description = '';
		form.copyFromId = items.value.find(w => w.isDefault)?.id ?? null;
		formError.value = '';
		creating.value = true;
	}
	const copyOptions = computed(() =>
		items.value.filter(w => !w.archivedAt).map(w => ({ value: w.id, label: w.isDefault ? `${w.name} (mặc định)` : w.name })),
	);
	async function create() {
		if (!form.name.trim()) {
			formError.value = 'Nhập tên quy trình';
			return;
		}
		saving.value = true;
		try {
			const w = await service.create({
				name: form.name.trim(),
				description: form.description.trim() || undefined,
				copyFromId: form.copyFromId ?? undefined,
			});
			toast.success(`Đã tạo quy trình ${w.name}`);
			creating.value = false;
			router.push(`/cong-viec/quy-trinh/${w.id}`);
		} catch (err) {
			const info = taskErrorInfo(err);
			if (info.code === 'TASK_WORKFLOW_NAME_EXISTS') formError.value = info.message;
			else toast.error(info.message);
		} finally {
			saving.value = false;
		}
	}
	useEscapeKey(() => (creating.value = false), () => creating.value && !saving.value);

	// ─── Cất quy trình ───────────────────────────────────────────────────────
	const archiving = ref<TaskWorkflowSummary | null>(null);
	const archiveBusy = ref(false);
	async function archive() {
		const w = archiving.value;
		if (!w) return;
		archiveBusy.value = true;
		try {
			await service.archive(w.id);
			toast.success(`Đã cất quy trình ${w.name}`);
			archiving.value = null;
			load();
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
			archiving.value = null;
		} finally {
			archiveBusy.value = false;
		}
	}

	const INPUT =
		'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
</script>

<template>
	<div class="space-y-4 pb-24">
		<UiPageHeader title="Quy trình" :description="WORKFLOW_HINTS.page">
			<CommonAppButton v-if="canManage" data-testid="workflow-create-open" @click="openCreate">
				<Icon name="heroicons:plus" class="mr-1 h-4 w-4" />Tạo quy trình
			</CommonAppButton>
		</UiPageHeader>
		<CommonAppModuleNotice module="TASKS" />

		<div class="flex flex-wrap items-center gap-3 text-sm">
			<label class="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-300">
				<input v-model="showArchived" type="checkbox" class="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500" data-testid="workflow-show-archived" />
				Hiện quy trình đã cất
			</label>
			<span v-if="!canManage && !loading" class="text-gray-500 dark:text-gray-400" data-testid="workflow-readonly-note">
				Bạn xem được mọi quy trình. Tạo, sửa quy trình cần quyền riêng do quản trị hệ thống cấp.
			</span>
		</div>

		<div v-if="loading" class="space-y-2" aria-busy="true">
			<div v-for="i in 3" :key="i" class="h-20 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
		</div>
		<TaskEmptyState v-else-if="loadError" kind="error" title="Chưa tải được quy trình" :description="loadError" action-label="Thử lại" @action="load" />
		<TaskEmptyState v-else-if="!items.length" kind="none" title="Chưa có quy trình nào" description="Quy trình mặc định Cơ bản luôn có sẵn." />

		<ul v-else class="grid gap-3 md:grid-cols-2" data-testid="workflow-list">
			<li
				v-for="w in items"
				:key="w.id"
				class="flex flex-col rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
				:class="w.archivedAt ? 'opacity-70' : ''"
				:data-testid="`workflow-item-${w.id}`"
			>
				<div class="flex items-start gap-2">
					<div class="min-w-0 flex-1">
						<NuxtLink :to="`/cong-viec/quy-trinh/${w.id}`" class="text-base font-semibold text-gray-900 hover:text-brand-700 hover:underline dark:text-white dark:hover:text-brand-300">
							{{ w.name }}
						</NuxtLink>
						<span v-if="w.isDefault" class="ml-2 rounded-full bg-brand-50 px-2 py-0.5 align-middle text-xs font-medium text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">Mặc định</span>
						<span v-if="w.archivedAt" class="ml-2 rounded-full bg-gray-100 px-2 py-0.5 align-middle text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">Đã cất</span>
						<p v-if="w.description" class="mt-1 line-clamp-2 text-sm text-gray-600 dark:text-gray-300">{{ w.description }}</p>
					</div>
				</div>
				<p class="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
					<span>{{ w.statusCount }} trạng thái</span>
					<span>{{ w.transitionCount }} bước chuyển</span>
					<span :class="w.projectCount ? 'font-medium text-gray-700 dark:text-gray-200' : ''" data-testid="workflow-project-count">
						{{ w.projectCount ? `Đang dùng ở ${w.projectCount} dự án` : 'Chưa dự án nào dùng' }}
					</span>
					<span>Sửa lần cuối {{ formatDate(w.updatedAt) }}</span>
				</p>
				<div class="mt-3 flex flex-wrap justify-end gap-2">
					<CommonAppButton
						v-if="canManage && !w.archivedAt && !w.isDefault && !w.projectCount"
						size="sm"
						variant="danger_outline"
						:data-testid="`workflow-archive-${w.id}`"
						@click="archiving = w"
					>
						Cất
					</CommonAppButton>
					<CommonAppButton size="sm" :variant="canManage && !w.archivedAt ? 'primary' : 'secondary'" :data-testid="`workflow-open-${w.id}`" @click="router.push(`/cong-viec/quy-trinh/${w.id}`)">
						{{ canManage && !w.archivedAt ? 'Sửa' : 'Xem' }}
					</CommonAppButton>
				</div>
			</li>
		</ul>

		<!-- Hộp tạo quy trình -->
		<Teleport to="body">
			<div v-if="creating" class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" @click.self="creating = false">
				<form
					class="w-full max-w-md rounded-t-2xl bg-white shadow-xl sm:rounded-2xl dark:bg-gray-900"
					role="dialog"
					aria-modal="true"
					aria-label="Tạo quy trình"
					data-testid="workflow-create-form"
					@submit.prevent="create"
				>
					<div class="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
						<h2 class="text-base font-semibold text-gray-900 dark:text-white">Tạo quy trình</h2>
						<button type="button" class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Đóng" @click="creating = false">
							<Icon name="heroicons:x-mark" class="h-5 w-5" />
						</button>
					</div>
					<div class="space-y-4 px-5 py-4">
						<div>
							<label for="wf-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Tên quy trình <span class="text-red-500">*</span></label>
							<input id="wf-name" v-model="form.name" maxlength="100" :class="INPUT" placeholder="VD: Phát triển phần mềm" data-testid="workflow-create-name" />
							<p v-if="formError" class="mt-1 text-xs text-rose-600">{{ formError }}</p>
						</div>
						<div>
							<label for="wf-desc" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Mô tả</label>
							<textarea id="wf-desc" v-model="form.description" rows="2" maxlength="500" :class="INPUT" />
						</div>
						<UiSelect
							:model-value="form.copyFromId ?? undefined"
							label="Chép từ quy trình"
							:options="copyOptions"
							hint="Quy trình mới có sẵn trạng thái và bước chuyển của quy trình này, bạn sửa tiếp trên sơ đồ."
							@update:model-value="v => (form.copyFromId = v == null ? null : Number(v))"
						/>
					</div>
					<div class="flex justify-end gap-3 border-t border-gray-200 px-5 py-3 dark:border-gray-700">
						<CommonAppButton variant="secondary" :disabled="saving" @click="creating = false">Huỷ</CommonAppButton>
						<CommonAppButton type="submit" :loading="saving" data-testid="workflow-create-submit">Tạo và mở sơ đồ</CommonAppButton>
					</div>
				</form>
			</div>
		</Teleport>

		<RecruitConfirmModal
			v-if="archiving"
			title="Cất quy trình"
			:description="`Cất quy trình ${archiving.name}. Quy trình đã cất không chọn được cho dự án mới, vẫn xem lại được khi bật Hiện quy trình đã cất.`"
			confirm-label="Cất"
			:loading="archiveBusy"
			@confirm="archive"
			@close="archiving = null"
		/>
	</div>
</template>
