<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import { useTaskJiraImportsService } from '~/services/task-jira-imports.service';
	import type { JiraImportProjectRef, JiraImportProjectUsage, TaskJiraImport, TaskJiraImportListItem } from '~/types/tasks.types';
	import { formatVnDateTime } from '~/utils/date';
	import { taskErrorInfo } from '~/utils/tasks.utils';
	import {
		JIRA_IMPORT_STATUS_TONE,
		isJiraImportCancellable,
		isJiraImportRunning,
		jiraConfirmCodeMatches,
		jiraImportProgressText,
		jiraOutsideDepsText,
		jiraProjectDeletedText,
		jiraUsageAfterText,
		jiraUsageLines,
	} from '~/utils/tasks-jira-import.utils';

	/**
	 * Lịch sử nhập từ Jira (bridge mục 35.2, `GET /v1/task-jira-imports`): mới nhất trước, mỗi lượt có trạng thái (chữ của
	 * máy chủ), người tạo, thời gian, số đếm. Mở lại lượt nào thì trang đổi `?importId=`; lượt chờ đối chiếu hoặc lỗi thì
	 * huỷ được. Màn hẹp thì mỗi lượt một thẻ.
	 *
	 * Xoá để nhập lại (bridge mục 35.8): lượt `DONE` còn dự án có nút "Xoá để nhập lại". Hộp xác nhận nêu những gì sẽ mất
	 * (`project-usage`), thứ làm trên HRM sau khi nhập tô đỏ, phải gõ đúng mã dự án mới bật nút xoá. Xoá xong dòng ghi
	 * "Dự án đã xoá … bởi …" kèm nút "Nhập lại" (trang mở bước 1 điền sẵn link).
	 */
	const props = defineProps<{
		reloadKey: number;
		currentId: number | null;
		/** Lượt đang mở ở trên (trang cha hỏi lại 2 giây một lần): dòng của nó lấy tiến độ, trạng thái mới nhất từ đây. */
		live?: TaskJiraImportListItem | null;
		readOnly?: boolean;
		cancellingId?: number | null;
	}>();
	const emit = defineEmits<{
		open: [id: number];
		cancel: [item: TaskJiraImportListItem];
		loaded: [items: TaskJiraImportListItem[]];
		/** Đã xoá dự án của lượt: dữ liệu mới của lượt (`project` null, `projectDeleted`). */
		deleted: [item: TaskJiraImport];
		/** Lượt đã đổi ở máy chủ (xoá lỗi 404, 409): trang tải lại lượt đang mở nếu trùng. */
		changed: [id: number];
		/** Nhập lại project của lượt có dự án đã xoá. */
		reimport: [item: TaskJiraImportListItem];
	}>();

	const service = useTaskJiraImportsService();
	const toast = useToast();
	const items = ref<TaskJiraImportListItem[]>([]);
	const total = ref(0);
	const page = ref(1);
	const loading = ref(true);
	const loadError = ref('');
	const LIMIT = 20;

	async function load(more = false) {
		if (!more) loading.value = true;
		loadError.value = '';
		try {
			const next = more ? page.value + 1 : 1;
			const res = await service.list({ page: next, limit: LIMIT });
			items.value = more ? [...items.value, ...res.data] : res.data;
			total.value = res.meta.total;
			page.value = next;
			emit('loaded', items.value);
		} catch (err) {
			loadError.value = taskErrorInfo(err, 'Chưa tải được lịch sử nhập.').message;
		} finally {
			loading.value = false;
		}
	}
	onMounted(() => load());
	watch(() => props.reloadKey, () => load());

	const rows = computed(() => {
		const live = props.live;
		if (!live) return items.value;
		return items.value.map(x =>
			x.id === live.id
				? {
						...x,
						status: live.status,
						statusLabel: live.statusLabel,
						progress: live.progress,
						total: live.total,
						projectName: live.projectName,
						errorMessage: live.errorMessage,
						project: live.project,
						projectDeleted: live.projectDeleted ?? x.projectDeleted ?? null,
						counts: live.counts ?? x.counts,
					}
				: x,
		);
	});

	// ─── Xoá dự án để nhập lại ──────────────────────────────────────────────
	type DeleteTarget = TaskJiraImportListItem & { project: JiraImportProjectRef };
	const canDelete = (x: TaskJiraImportListItem): x is DeleteTarget => !props.readOnly && x.status === 'DONE' && !!x.project;
	const canReimport = (x: TaskJiraImportListItem) => !props.readOnly && !!x.projectDeleted;
	const deleteTarget = ref<DeleteTarget | null>(null);
	const usage = ref<JiraImportProjectUsage | null>(null);
	const usageLoading = ref(false);
	const usageError = ref('');
	const confirmInput = ref('');
	const deleting = ref(false);
	const codeInput = ref<HTMLInputElement | null>(null);
	/** Mã, tên dự án: lấy từ `project-usage` khi đã tải (mới nhất), trước đó lấy từ dòng lịch sử. */
	const target = computed(() => usage.value?.project ?? deleteTarget.value?.project ?? null);
	const codeOk = computed(() => jiraConfirmCodeMatches(confirmInput.value, target.value?.code));
	const usageLines = computed(() => (usage.value ? jiraUsageLines(usage.value) : []));
	const afterText = computed(() => (usage.value ? jiraUsageAfterText(usage.value) : null));
	const depsText = computed(() => (usage.value ? jiraOutsideDepsText(usage.value) : null));

	/** Lượt không còn xoá được (đã xoá ở tab khác, lượt đã đổi): đóng hộp, tải lại danh sách, báo trang. */
	function dropStale(id: number) {
		deleteTarget.value = null;
		load();
		emit('changed', id);
	}

	async function loadUsage(id: number) {
		usageLoading.value = true;
		usageError.value = '';
		try {
			const u = await service.projectUsage(id);
			if (deleteTarget.value?.id !== id) return;
			usage.value = u;
			nextTick(() => codeInput.value?.focus());
		} catch (err) {
			if (deleteTarget.value?.id !== id) return;
			const info = taskErrorInfo(err, 'Chưa tải được số liệu của dự án.');
			if (info.status === 404 || info.status === 409) {
				toast.error(info.message);
				dropStale(id);
				return;
			}
			usageError.value = info.message;
		} finally {
			usageLoading.value = false;
		}
	}

	function openDelete(x: DeleteTarget) {
		deleteTarget.value = x;
		usage.value = null;
		confirmInput.value = '';
		loadUsage(x.id);
	}

	function closeDelete() {
		if (!deleting.value) deleteTarget.value = null;
	}

	async function doDelete() {
		const x = deleteTarget.value;
		const code = target.value?.code;
		if (!x || !code || !usage.value || !codeOk.value || deleting.value) return;
		deleting.value = true;
		try {
			const res = await service.deleteProject(x.id, confirmInput.value.trim());
			toast.success(`Đã xoá dự án ${code}. Bạn có thể nhập lại.`);
			items.value = items.value.map(i => (i.id === res.id ? { ...i, ...res } : i));
			deleteTarget.value = null;
			emit('deleted', res);
		} catch (err) {
			const info = taskErrorInfo(err, 'Chưa xoá được dự án.');
			toast.error(info.message);
			// Gõ sai mã: để hộp mở cho người dùng sửa. Lỗi khác (409, 404, 403): dữ liệu đã cũ, tải lại.
			if (info.code !== 'JIRA_IMPORT_CONFIRM_MISMATCH') dropStale(x.id);
		} finally {
			deleting.value = false;
		}
	}

	const title = (x: TaskJiraImportListItem) => x.projectName || x.projectKey;
	/** Số đếm ngắn: sau khi xong là kết quả ghi; trước đó là số trong bản đối chiếu; đang chạy là tiến độ. */
	function countsText(x: TaskJiraImportListItem): string {
		if (isJiraImportRunning(x.status)) return jiraImportProgressText(x);
		const c = x.counts;
		if (!c) return '';
		return `${c.tasks} việc, ${c.subtasks} việc con, ${c.epics} giai đoạn, ${c.sprints} đợt, ${c.comments} bình luận`;
	}
</script>

<template>
	<section aria-label="Lịch sử nhập" data-testid="jira-history">
		<div class="mb-2 flex items-center justify-between gap-2">
			<h2 class="text-base font-semibold text-gray-900 dark:text-white">Lịch sử nhập</h2>
			<button
				type="button"
				class="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-gray-800 dark:hover:text-gray-200"
				aria-label="Tải lại lịch sử nhập"
				title="Tải lại"
				@click="load()"
			>
				<Icon name="heroicons:arrow-path" class="h-4 w-4" />
			</button>
		</div>

		<div v-if="loading" class="h-32 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
		<div v-else-if="loadError" class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300" role="alert">
			{{ loadError }}
			<CommonAppButton size="xs" variant="soft" class="ml-2" @click="load()">Thử lại</CommonAppButton>
		</div>
		<p v-else-if="!items.length" class="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
			Chưa có lượt nhập nào.
		</p>
		<template v-else>
			<!-- Màn hẹp: mỗi lượt một thẻ -->
			<ul class="space-y-2 sm:hidden" data-testid="jira-history-cards">
				<li
					v-for="x in rows"
					:key="x.id"
					class="rounded-xl border bg-white p-3 dark:bg-gray-900"
					:class="x.id === currentId ? 'border-brand-400 ring-1 ring-brand-400' : 'border-gray-200 dark:border-gray-700'"
				>
					<div class="flex items-start justify-between gap-2">
						<p class="min-w-0 font-semibold text-gray-900 dark:text-gray-100">
							<span class="mr-1 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ x.projectKey }}</span>
							{{ title(x) }}
						</p>
						<span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset" :class="JIRA_IMPORT_STATUS_TONE[x.status]">{{ x.statusLabel }}</span>
					</div>
					<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">{{ x.createdBy.fullName }} · {{ formatVnDateTime(x.createdAt) }}</p>
					<p v-if="countsText(x)" class="mt-1 text-xs text-gray-700 dark:text-gray-300">{{ countsText(x) }}</p>
					<p v-if="x.status === 'FAILED' && x.errorMessage" class="mt-1 line-clamp-2 text-xs text-rose-700 dark:text-rose-300">{{ x.errorMessage }}</p>
					<p v-if="x.projectDeleted" class="mt-1 text-xs text-gray-600 dark:text-gray-300" :data-testid="`jira-history-deleted-${x.id}`">
						{{ jiraProjectDeletedText(x.projectDeleted) }}
					</p>
					<div class="mt-2 flex flex-wrap gap-2">
						<CommonAppButton size="xs" variant="soft" :data-testid="`jira-history-open-${x.id}`" @click="emit('open', x.id)">Mở lượt này</CommonAppButton>
						<NuxtLink
							v-if="x.status === 'DONE' && x.project"
							:to="`/cong-viec/du-an/${x.project.code}`"
							class="inline-flex items-center rounded-lg bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:bg-brand-900/30 dark:text-brand-300"
						>
							Mở dự án {{ x.project.code }}
						</NuxtLink>
						<CommonAppButton v-if="canDelete(x)" size="xs" variant="danger_outline" :data-testid="`jira-history-delete-${x.id}`" @click="openDelete(x)">
							Xoá để nhập lại
						</CommonAppButton>
						<CommonAppButton v-if="canReimport(x)" size="xs" variant="soft" :data-testid="`jira-history-reimport-${x.id}`" @click="emit('reimport', x)">
							Nhập lại
						</CommonAppButton>
						<CommonAppButton
							v-if="!readOnly && isJiraImportCancellable(x.status)"
							size="xs"
							variant="danger_outline"
							:loading="cancellingId === x.id"
							@click="emit('cancel', x)"
						>
							Huỷ
						</CommonAppButton>
					</div>
				</li>
			</ul>

			<div class="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white sm:block dark:border-gray-700 dark:bg-gray-900" data-testid="jira-history-table">
				<table class="w-full min-w-[52rem] text-sm">
					<thead class="border-b border-gray-200 bg-gray-50 text-left text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
						<tr>
							<th class="px-4 py-2.5">Project Jira</th>
							<th class="w-36 px-3 py-2.5">Trạng thái</th>
							<th class="w-44 px-3 py-2.5">Người nhập</th>
							<th class="px-3 py-2.5">Số liệu</th>
							<th class="w-64 px-3 py-2.5 text-right"><span class="sr-only">Thao tác</span></th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100 dark:divide-gray-800">
						<tr
							v-for="x in rows"
							:key="x.id"
							:class="x.id === currentId ? 'bg-brand-50/60 dark:bg-brand-900/10' : 'hover:bg-gray-50 dark:hover:bg-gray-800/40'"
							:data-testid="`jira-history-row-${x.id}`"
						>
							<td class="px-4 py-3">
								<span class="mr-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ x.projectKey }}</span>
								<span class="font-medium text-gray-900 dark:text-gray-100">{{ title(x) }}</span>
								<span class="block truncate text-xs text-gray-500 dark:text-gray-400">{{ x.siteUrl }}</span>
								<span v-if="x.projectDeleted" class="mt-0.5 block text-xs text-gray-600 dark:text-gray-300" :data-testid="`jira-history-deleted-${x.id}`">
									{{ jiraProjectDeletedText(x.projectDeleted) }}
								</span>
							</td>
							<td class="px-3 py-3">
								<span class="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset" :class="JIRA_IMPORT_STATUS_TONE[x.status]">{{ x.statusLabel }}</span>
							</td>
							<td class="px-3 py-3">
								<span class="block text-gray-800 dark:text-gray-200">{{ x.createdBy.fullName }}</span>
								<span class="block text-xs text-gray-500 dark:text-gray-400">{{ formatVnDateTime(x.createdAt) }}</span>
							</td>
							<td class="px-3 py-3 text-xs text-gray-700 dark:text-gray-300">
								<template v-if="countsText(x)">{{ countsText(x) }}</template>
								<span v-if="x.status === 'FAILED' && x.errorMessage" class="line-clamp-2 block text-rose-700 dark:text-rose-300" :class="countsText(x) ? 'mt-0.5' : ''">{{ x.errorMessage }}</span>
								<template v-else-if="!countsText(x)">—</template>
							</td>
							<td class="px-3 py-3">
								<span class="flex flex-wrap justify-end gap-1.5">
									<CommonAppButton size="xs" variant="soft" :data-testid="`jira-history-open-${x.id}`" @click="emit('open', x.id)">Mở</CommonAppButton>
									<NuxtLink
										v-if="x.status === 'DONE' && x.project"
										:to="`/cong-viec/du-an/${x.project.code}`"
										class="inline-flex items-center rounded-lg bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 dark:bg-brand-900/30 dark:text-brand-300"
									>
										Dự án {{ x.project.code }}
									</NuxtLink>
									<CommonAppButton v-if="canDelete(x)" size="xs" variant="danger_outline" :data-testid="`jira-history-delete-${x.id}`" @click="openDelete(x)">
										Xoá để nhập lại
									</CommonAppButton>
									<CommonAppButton v-if="canReimport(x)" size="xs" variant="soft" :data-testid="`jira-history-reimport-${x.id}`" @click="emit('reimport', x)">
										Nhập lại
									</CommonAppButton>
									<CommonAppButton
										v-if="!readOnly && isJiraImportCancellable(x.status)"
										size="xs"
										variant="danger_outline"
										:loading="cancellingId === x.id"
										:data-testid="`jira-history-cancel-${x.id}`"
										@click="emit('cancel', x)"
									>
										Huỷ
									</CommonAppButton>
								</span>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
			<div v-if="items.length < total" class="mt-2 text-center">
				<CommonAppButton variant="secondary" size="sm" @click="load(true)">Tải thêm</CommonAppButton>
			</div>
		</template>

		<!-- Hộp xoá dự án để nhập lại (bridge mục 35.8) -->
		<RecruitConfirmModal
			v-if="deleteTarget && target"
			:title="`Xoá dự án ${target.code}?`"
			:description="`Xoá hẳn dự án ${target.code} (${target.name}) và mọi thứ trong đó, không lấy lại được. Lượt nhập vẫn giữ trong lịch sử.`"
			:details="usageLines"
			confirm-label="Xoá dự án"
			variant="danger"
			:loading="deleting"
			:confirm-disabled="!usage || !codeOk"
			@close="closeDelete"
			@confirm="doDelete"
		>
			<div class="space-y-3" data-testid="jira-delete-dialog">
				<div v-if="usageLoading" class="h-24 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" aria-busy="true" data-testid="jira-delete-loading" />
				<p v-else-if="usageError" class="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-300" role="alert">
					{{ usageError }}
					<button type="button" class="ml-1 font-medium underline" @click="loadUsage(deleteTarget.id)">Thử lại</button>
				</p>
				<template v-else-if="usage">
					<p v-if="!usageLines.length" class="text-sm text-gray-600 dark:text-gray-300">Dự án chưa có việc, bình luận hay file nào.</p>
					<p
						v-if="afterText"
						class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-200"
						role="alert"
						data-testid="jira-delete-after"
					>
						{{ afterText }}
					</p>
					<p v-if="depsText" class="text-sm font-medium text-rose-700 dark:text-rose-300" data-testid="jira-delete-deps">{{ depsText }}</p>
					<div>
						<label for="jira-delete-code" class="block text-sm font-medium text-gray-700 dark:text-gray-300">
							Gõ <strong class="font-semibold text-gray-900 dark:text-white">{{ target.code }}</strong> để xác nhận
						</label>
						<input
							id="jira-delete-code"
							ref="codeInput"
							v-model="confirmInput"
							type="text"
							autocomplete="off"
							autocapitalize="characters"
							spellcheck="false"
							maxlength="20"
							:disabled="deleting"
							class="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
							data-testid="jira-delete-code"
							@keydown.enter.prevent="doDelete"
						/>
					</div>
				</template>
			</div>
		</RecruitConfirmModal>
	</section>
</template>
