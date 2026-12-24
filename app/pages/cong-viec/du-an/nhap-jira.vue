<script setup lang="ts">
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import TaskEmptyState from '~/components/modules/tasks/TaskEmptyState.vue';
	import TaskJiraImportHistory from '~/components/modules/tasks/TaskJiraImportHistory.vue';
	import TaskJiraImportReview from '~/components/modules/tasks/TaskJiraImportReview.vue';
	import TaskJiraImportStartForm from '~/components/modules/tasks/TaskJiraImportStartForm.vue';
	import TaskJiraImportStatusCard from '~/components/modules/tasks/TaskJiraImportStatusCard.vue';
	import { useTaskJiraImportsService } from '~/services/task-jira-imports.service';
	import { useAuthStore } from '~/stores/auth';
	import type { TaskJiraImport, TaskJiraImportListItem } from '~/types/tasks.types';
	import { taskErrorInfo } from '~/utils/tasks.utils';
	import { JIRA_IMPORT_STEPS, JIRA_POLL_MS, isJiraImportRunning, jiraImportStep, jiraReimportUrl } from '~/utils/tasks-jira-import.utils';

	/**
	 * Nhập từ Jira (J-7, `docs/backend/bridges/tasks.md` mục 35), chỉ ADMIN. Bốn bước: dán link, email, mã API → máy chủ
	 * đọc nền (thanh tiến độ, hỏi lại khoảng 2 giây) → đối chiếu, ghép → hộp xác nhận, ghi nền, xong có link mở dự án.
	 * Dưới cùng là lịch sử nhập.
	 *
	 * Lượt đang mở nằm trên đường dẫn (`?importId=`): rời trang rồi quay lại, mở từ lịch sử, hay bấm thông báo
	 * `TASK_JIRA_IMPORT_FAILED` (máy chủ dựng sẵn `/cong-viec/du-an/nhap-jira?importId={id}`) đều mở đúng lượt đó.
	 * Mã API chỉ sống trong ô của bước 1 tới lúc gửi: không vào đường dẫn, store hay bộ nhớ trình duyệt.
	 */
	useHead({ title: 'Nhập từ Jira' });

	const route = useRoute();
	const router = useRouter();
	const authStore = useAuthStore();
	const service = useTaskJiraImportsService();
	const toast = useToast();
	const { canUse, canWrite } = useModuleAccess();
	const readOnly = computed(() => !canWrite('TASKS'));
	const isAdmin = computed(() => authStore.user?.role === 'ADMIN');
	const allowed = computed(() => isAdmin.value && canUse('TASKS'));

	const importId = computed<number | null>(() => {
		const n = Number(route.query.importId);
		return Number.isInteger(n) && n > 0 ? n : null;
	});

	// ─── Lượt đang mở, hỏi lại khi đang đọc, đang ghi ────────────────────────
	const current = ref<TaskJiraImport | null>(null);
	const loading = ref(false);
	const loadError = ref('');
	const historyKey = ref(0);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pollFailures = 0;
	let disposed = false;

	function stopPolling() {
		if (timer) clearTimeout(timer);
		timer = null;
	}

	function schedule(id: number, ms = JIRA_POLL_MS) {
		stopPolling();
		timer = setTimeout(() => loadCurrent(id, true), ms);
	}

	async function loadCurrent(id: number, silent = false) {
		stopPolling();
		if (!silent) {
			loading.value = true;
			loadError.value = '';
		}
		try {
			const item = await service.get(id);
			if (disposed || importId.value !== id) return;
			const prev = current.value?.id === id ? current.value.status : null;
			current.value = item;
			loadError.value = '';
			pollFailures = 0;
			// Đổi trạng thái (đọc xong, ghi xong, lỗi) thì dòng ở lịch sử cũng phải đổi theo.
			if (prev && prev !== item.status) historyKey.value += 1;
			if (isJiraImportRunning(item.status)) schedule(id);
		} catch (err) {
			if (disposed || importId.value !== id) return;
			const info = taskErrorInfo(err, 'Chưa tải được lượt nhập này.');
			if (silent && current.value?.id === id && pollFailures < 3) {
				// Mạng chập chờn lúc hỏi lại: giữ màn đang có, thử lại chậm hơn.
				pollFailures += 1;
				schedule(id, JIRA_POLL_MS * 2);
				return;
			}
			if (!silent) current.value = null;
			loadError.value = info.message;
		} finally {
			if (!silent) loading.value = false;
		}
	}

	watch(
		[importId, allowed],
		([id, ok]) => {
			stopPolling();
			if (!ok) return;
			if (id) loadCurrent(id);
			else {
				current.value = null;
				loadError.value = '';
			}
		},
		{ immediate: true },
	);
	onBeforeUnmount(() => {
		disposed = true;
		stopPolling();
	});

	function openImport(id: number) {
		if (id === importId.value) loadCurrent(id);
		else router.push({ query: { importId: String(id) } });
		if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' });
	}
	/**
	 * Link điền sẵn khi bấm "Nhập lại" từ một lượt lỗi, đã huỷ hay có dự án đã xoá để nhập lại (`siteUrl` + mã project), để
	 * chỉ phải dán lại email và mã API. Link không phải bí mật; email, mã API thì không giữ. Đổi `startFormKey` để dựng lại
	 * form bước 1 với link mới (form chỉ đọc link lúc dựng).
	 */
	const prefillUrl = ref('');
	const startFormKey = ref(0);
	function showStart(url: string) {
		prefillUrl.value = url;
		startFormKey.value += 1;
		if (importId.value) router.push({ query: {} });
		if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' });
	}
	function restart() {
		const c = current.value;
		const again = c && (c.status === 'FAILED' || c.status === 'CANCELLED' || !!c.projectDeleted);
		showStart(again ? jiraReimportUrl(c.siteUrl, c.projectKey) : '');
	}
	/** "Nhập lại" ở lịch sử, lượt có dự án đã xoá (bridge mục 35.8). */
	function reimport(x: TaskJiraImportListItem) {
		showStart(jiraReimportUrl(x.siteUrl, x.projectKey));
	}
	/** Xoá dự án xong: lượt đang mở là lượt đó thì lấy dữ liệu mới (`project` null), khối trạng thái thôi hiện link dự án. */
	function onProjectDeleted(item: TaskJiraImport) {
		if (current.value?.id === item.id) current.value = item;
	}
	function onImportChanged(id: number) {
		if (current.value?.id === id) loadCurrent(id, true);
	}
	function onStarted(item: TaskJiraImport) {
		prefillUrl.value = '';
		current.value = item;
		historyKey.value += 1;
		router.push({ query: { importId: String(item.id) } });
	}
	function onConfirmed(item: TaskJiraImport) {
		current.value = item;
		historyKey.value += 1;
		if (isJiraImportRunning(item.status)) schedule(item.id);
	}

	// ─── Lượt đang chạy (khi chưa mở lượt nào) ───────────────────────────────
	const historyItems = ref<TaskJiraImportListItem[]>([]);
	const runningItem = computed(() => historyItems.value.find(x => isJiraImportRunning(x.status)) ?? null);

	// ─── Huỷ lượt ────────────────────────────────────────────────────────────
	const cancelTarget = ref<Pick<TaskJiraImportListItem, 'id' | 'projectKey' | 'projectName'> | null>(null);
	const cancelling = ref(false);
	async function doCancel() {
		const target = cancelTarget.value;
		if (!target) return;
		cancelling.value = true;
		try {
			const res = await service.cancel(target.id);
			toast.success(`Đã huỷ lượt nhập ${target.projectKey}`);
			if (current.value?.id === target.id) current.value = res;
		} catch (err) {
			toast.error(taskErrorInfo(err, 'Chưa huỷ được lượt nhập.').message);
			if (current.value?.id === target.id) loadCurrent(target.id, true);
		} finally {
			cancelling.value = false;
			cancelTarget.value = null;
			historyKey.value += 1;
		}
	}

	// ─── Bước ────────────────────────────────────────────────────────────────
	const step = computed(() => jiraImportStep(current.value));
	function stepTone(i: number): 'done' | 'active' | 'error' | 'todo' {
		const c = current.value;
		if (c?.status === 'DONE') return 'done';
		if (i < step.value) return 'done';
		if (i > step.value) return 'todo';
		return c?.status === 'FAILED' ? 'error' : 'active';
	}
	const STEP_TONE = {
		done: 'bg-brand-600 text-white',
		active: 'bg-white text-brand-700 ring-2 ring-brand-600 dark:bg-gray-900 dark:text-brand-300',
		error: 'bg-rose-600 text-white',
		todo: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
	} as const;
</script>

<template>
	<div class="space-y-4 pb-24">
		<UiPageHeader
			title="Nhập từ Jira"
			description="Chuyển một project trên Jira thành dự án mới, giữ nguyên việc, giai đoạn, đợt và bình luận. Hệ thống chỉ đọc từ Jira, không sửa gì trên đó."
		>
			<CommonAppButton variant="outline" size="sm" @click="router.push('/cong-viec/du-an')">
				<Icon name="heroicons:arrow-left" class="h-4 w-4" />Về Dự án
			</CommonAppButton>
		</UiPageHeader>
		<CommonAppModuleNotice module="TASKS" />

		<!-- Không phải ADMIN: nói rõ, không để trắng trang -->
		<div v-if="canUse('TASKS') && !isAdmin" data-testid="jira-forbidden">
			<TaskEmptyState
				kind="none"
				title="Chỉ quản trị viên được nhập từ Jira"
				description="Trang này dành cho quản trị viên hệ thống. Cần chuyển một project trên Jira sang thì bạn nhờ quản trị viên của công ty."
				action-label="Về danh sách dự án"
				@action="router.push('/cong-viec/du-an')"
			/>
		</div>

		<template v-else-if="allowed">
			<!-- Bước -->
			<nav aria-label="Các bước nhập" class="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-900" data-testid="jira-steps">
				<ol class="flex items-center gap-2">
					<li v-for="(label, i) in JIRA_IMPORT_STEPS" :key="label" class="flex flex-1 items-center gap-2 last:flex-none" :aria-current="i === step ? 'step' : undefined">
						<span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold" :class="STEP_TONE[stepTone(i)]">
							<Icon v-if="stepTone(i) === 'done'" name="heroicons:check" class="h-4 w-4" />
							<Icon v-else-if="stepTone(i) === 'error'" name="heroicons:exclamation-triangle" class="h-4 w-4" />
							<template v-else>{{ i + 1 }}</template>
						</span>
						<span class="hidden whitespace-nowrap text-sm md:inline" :class="i === step ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'">{{ label }}</span>
						<span v-if="i < JIRA_IMPORT_STEPS.length - 1" class="h-px min-w-[0.75rem] flex-1 bg-gray-200 dark:bg-gray-700" aria-hidden="true" />
					</li>
				</ol>
				<p class="mt-2 text-sm font-medium text-gray-900 md:hidden dark:text-white">Bước {{ step + 1 }}/{{ JIRA_IMPORT_STEPS.length }}: {{ JIRA_IMPORT_STEPS[step] }}</p>
			</nav>

			<!-- Lượt đang mở -->
			<template v-if="importId">
				<div v-if="loading && !current" class="h-48 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" aria-busy="true" />
				<TaskEmptyState
					v-else-if="loadError && !current"
					kind="error"
					title="Chưa mở được lượt nhập này"
					:description="loadError"
					action-label="Nhập lượt mới"
					@action="restart"
				/>
				<template v-else-if="current">
					<p v-if="loadError" class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200" role="status">
						{{ loadError }}
						<CommonAppButton size="xs" variant="soft" class="ml-2" @click="loadCurrent(current.id)">Tải lại</CommonAppButton>
					</p>
					<TaskJiraImportReview
						v-if="current.status === 'READY' && current.summary"
						:key="current.id"
						:item="current"
						:read-only="readOnly"
						@confirmed="onConfirmed"
						@cancel="cancelTarget = current"
						@stale="loadCurrent(current.id)"
					/>
					<TaskJiraImportStatusCard
						v-else
						:item="current"
						:read-only="readOnly"
						:cancelling="cancelling"
						@restart="restart"
						@cancel="cancelTarget = current"
					/>
				</template>
			</template>

			<!-- Bước 1 -->
			<template v-else>
				<div
					v-if="runningItem"
					class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-900/20 dark:text-sky-200"
					role="status"
					data-testid="jira-running-banner"
				>
					<span>
						Lượt nhập {{ runningItem.projectKey }} đang chạy ({{ runningItem.statusLabel }}). Mỗi công ty chỉ chạy một lượt một lúc.
					</span>
					<CommonAppButton size="xs" variant="soft" @click="openImport(runningItem.id)">Mở lượt này</CommonAppButton>
				</div>
				<TaskJiraImportStartForm v-if="!readOnly" :key="startFormKey" :initial-url="prefillUrl" @started="onStarted" />
			</template>

			<TaskJiraImportHistory
				:reload-key="historyKey"
				:current-id="current?.id ?? null"
				:live="current"
				:read-only="readOnly"
				:cancelling-id="cancelling ? (cancelTarget?.id ?? null) : null"
				@open="openImport"
				@cancel="x => (cancelTarget = x)"
				@loaded="x => (historyItems = x)"
				@deleted="onProjectDeleted"
				@changed="onImportChanged"
				@reimport="reimport"
			/>
		</template>

		<RecruitConfirmModal
			v-if="cancelTarget"
			:title="`Huỷ lượt nhập ${cancelTarget.projectKey}?`"
			description="Bản đọc từ Jira của lượt này sẽ bị bỏ, không có gì được ghi vào hệ thống. Muốn nhập lại thì bạn dán lại link, email và mã API."
			confirm-label="Huỷ lượt"
			variant="danger"
			:loading="cancelling"
			@close="cancelTarget = null"
			@confirm="doCancel"
		/>
	</div>
</template>
