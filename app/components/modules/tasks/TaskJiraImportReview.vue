<script setup lang="ts">
	import EmployeePicker, { type PickablePerson } from '~/components/modules/general-request/EmployeePicker.vue';
	import RecruitConfirmModal from '~/components/modules/recruitment/RecruitConfirmModal.vue';
	import { useEmployeeService } from '~/services/employee.service';
	import { useTaskJiraImportsService } from '~/services/task-jira-imports.service';
	import { useDirectoryStore } from '~/stores/directory';
	import type { TaskJiraImport, TaskJiraImportSummary } from '~/types/tasks.types';
	import type { EmployeeSummary } from '~/types/employee.types';
	import { taskPickablePeople } from '~/utils/people-picker';
	import { STATUS_TONE, TASK_HINTS, taskErrorInfo } from '~/utils/tasks.utils';
	import {
		JIRA_PREFIX_MAX,
		JIRA_PROJECT_NAME_MAX,
		buildJiraConfirmBody,
		hasJiraMappingGaps,
		initialJiraMapping,
		jiraConfirmLines,
		jiraMappingGaps,
		jiraMappingGapsText,
		jiraProblemHighlights,
		parseJiraMappingProblems,
		prefixTypes,
		type JiraMappingDraft,
		type JiraProblemHighlights,
	} from '~/utils/tasks-jira-import.utils';

	/**
	 * Bước 3 "Đối chiếu" của "Nhập từ Jira" (bridge mục 35.3, 35.4): số đếm, ghép trạng thái Jira sang trạng thái của quy
	 * trình "Phát triển phần mềm", ghép người Jira sang nhân viên (điền sẵn gợi ý của máy chủ), quản lý dự án, tên dự án,
	 * tiền tố tiêu đề theo loại issue, công tắc tạm dừng nhắc hạn (mặc định bật). Chỗ chặn của máy chủ thì tắt nút xác nhận;
	 * thiếu ghép thì tô đỏ đúng dòng, cả khi tự kiểm lẫn khi máy chủ trả `details` của 400 `JIRA_IMPORT_MAPPING_INCOMPLETE`.
	 *
	 * Ô chọn người dùng danh sách nhân viên có cả người đã nghỉ việc (người đã nghỉ vẫn ghép được); quản lý dự án chỉ chọn
	 * người đang làm việc.
	 */
	const props = defineProps<{ item: TaskJiraImport; readOnly?: boolean }>();
	const emit = defineEmits<{ confirmed: [item: TaskJiraImport]; cancel: []; stale: [] }>();

	const service = useTaskJiraImportsService();
	const employeeService = useEmployeeService();
	const directoryStore = useDirectoryStore();
	const toast = useToast();

	const summary = computed(() => props.item.summary as TaskJiraImportSummary);
	const draft = reactive<JiraMappingDraft>(initialJiraMapping(summary.value));

	// ─── Nhân viên ───────────────────────────────────────────────────────────
	const employees = ref<EmployeeSummary[]>([]);
	const peopleLoading = ref(true);
	/**
	 * Người đã nghỉ việc, đọc theo trang. `GET /v1/employees?pagination=false` máy chủ luôn chỉ trả người đang làm việc,
	 * nên phần đã nghỉ phải xin riêng bằng `status=INACTIVE` có phân trang (tối đa 100 một trang).
	 */
	async function loadInactive(): Promise<EmployeeSummary[]> {
		const out: EmployeeSummary[] = [];
		for (let page = 1; page <= 50; page += 1) {
			const res = await employeeService.findAll({ status: 'INACTIVE', page, limit: 100 });
			out.push(...res.data);
			if (!res.data.length || out.length >= res.meta.total) break;
		}
		return out;
	}
	onMounted(async () => {
		directoryStore.load().catch(() => {});
		try {
			// Người đã nghỉ việc vẫn ghép được (bridge mục 35.4); quản lý dự án chỉ chọn người đang làm việc.
			const [active, inactive] = await Promise.all([employeeService.findAll({ pagination: false }), loadInactive()]);
			const seen = new Set(active.data.map(e => e.id));
			employees.value = [...active.data, ...inactive.filter(e => !seen.has(e.id))];
		} catch (err) {
			toast.error(taskErrorInfo(err, 'Chưa tải được danh sách nhân viên.').message);
		} finally {
			peopleLoading.value = false;
		}
	});
	const allPeople = computed<PickablePerson[]>(() => {
		const list = taskPickablePeople(employees.value, directoryStore.departments);
		const status = new Map(employees.value.map(e => [e.id, e.status]));
		return list.map(p => (status.get(p.id) === 'INACTIVE' ? { ...p, badge: null, hint: `Đã nghỉ việc${p.hint ? ` · ${p.hint}` : ''}` } : p));
	});
	const activePeople = computed(() => {
		const active = new Set(employees.value.filter(e => e.status === 'ACTIVE').map(e => e.id));
		return allPeople.value.filter(p => active.has(p.id));
	});
	const nameOf = (id: number | null) => (id ? (allPeople.value.find(p => p.id === id)?.fullName ?? null) : null);
	const inactiveIds = computed(() => new Set(employees.value.filter(e => e.status === 'INACTIVE').map(e => e.id)));
	/** Dòng nhỏ dưới ô chọn người: đang giữ gợi ý của máy chủ, hoặc đã chọn người đã nghỉ việc. */
	function personHint(p: { accountId: string; suggestedEmployeeId: number | null }): string | null {
		const chosen = draft.people[p.accountId] ?? null;
		if (chosen && inactiveIds.value.has(chosen)) return 'Người này đã nghỉ việc, vẫn ghép được';
		if (p.suggestedEmployeeId && chosen === p.suggestedEmployeeId) return 'Gợi ý vì trùng họ tên';
		return null;
	}

	/** EmployeePicker làm việc với mảng id; ở đây mỗi ô một người. */
	function pickerValue(id: number | null): number[] {
		return id ? [id] : [];
	}
	function setPerson(accountId: string, ids: number[]) {
		draft.people[accountId] = ids[ids.length - 1] ?? null;
		clearHighlight('people', accountId);
	}
	function setManager(ids: number[]) {
		draft.managerId = ids[ids.length - 1] ?? null;
		highlights.value.manager = null;
		managerTouched.value = true;
	}

	// ─── Trạng thái ──────────────────────────────────────────────────────────
	const statusOptions = computed(() => [
		{ value: '', label: 'Chọn trạng thái' },
		// Tên trạng thái trùng tên nhóm (Hoàn thành, Đã huỷ…) thì không lặp lại nhóm.
		...summary.value.workflow.statuses.map(s => ({ value: s.name, label: s.name === s.categoryLabel ? s.name : `${s.name} · ${s.categoryLabel}` })),
	]);
	/** Chấm màu theo nhóm của trạng thái đích; chưa chọn thì chấm xám. */
	function statusDot(target: string): string {
		const cat = summary.value.workflow.statuses.find(s => s.name === target)?.category;
		return cat ? STATUS_TONE[cat].dot : 'bg-gray-200 dark:bg-gray-700';
	}
	function setStatus(jiraName: string, value: string | number | undefined) {
		draft.statusMap[jiraName] = value == null ? '' : String(value);
		clearHighlight('statuses', jiraName);
	}
	/** Dòng gợi ý dưới ô: đang giữ gợi ý của máy chủ, hoặc máy chủ không gợi ý được. */
	function statusHint(jiraName: string): string | undefined {
		const suggested = summary.value.statuses.find(s => s.name === jiraName)?.suggested ?? null;
		const current = draft.statusMap[jiraName] ?? '';
		if (suggested && current === suggested) return 'Gợi ý theo tên';
		if (!suggested && !current) return 'Không gợi ý được, bạn chọn giúp';
		return undefined;
	}

	// ─── Chỗ tô đỏ ────────────────────────────────────────────────────────────
	const highlights = ref<JiraProblemHighlights>({ statuses: [], people: [], manager: null, problems: [] });
	const managerTouched = ref(false);
	function clearHighlight(kind: 'statuses' | 'people', key: string) {
		highlights.value[kind] = highlights.value[kind].filter(k => k !== key);
	}
	const isStatusBad = (name: string) => highlights.value.statuses.includes(name);
	const isPersonBad = (accountId: string) => highlights.value.people.includes(accountId);

	const gaps = computed(() => jiraMappingGaps(summary.value, draft));
	const blocked = computed(() => summary.value.blockers.length > 0);

	// ─── Cảnh báo gập được ─────────────────────────────────────────────────────
	const showWarnings = ref(false);

	// ─── Tiền tố ───────────────────────────────────────────────────────────────
	const types = computed(() => prefixTypes(summary.value));
	const prefixTooLong = (name: string) => (draft.typePrefixes[name] ?? '').trim().length > JIRA_PREFIX_MAX;

	// ─── Xác nhận ──────────────────────────────────────────────────────────────
	const asking = ref(false);
	const submitting = ref(false);
	const confirmLines = computed(() => jiraConfirmLines(summary.value, nameOf(draft.managerId), draft.pauseReminders));
	const projectTitle = computed(() => draft.projectName.trim() || summary.value.projectName || summary.value.projectKey);

	function openConfirm() {
		if (blocked.value || props.readOnly) return;
		const g = gaps.value;
		if (hasJiraMappingGaps(g)) {
			highlights.value = {
				statuses: g.statuses,
				people: g.people,
				manager: g.managerMissing ? 'Chọn quản lý dự án' : null,
				problems: [],
			};
			managerTouched.value = true;
			toast.error(jiraMappingGapsText(g));
			nextTick(() => document.querySelector('[data-jira-bad="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
			return;
		}
		asking.value = true;
	}

	async function submit() {
		submitting.value = true;
		try {
			const res = await service.confirm(props.item.id, buildJiraConfirmBody(summary.value, draft));
			asking.value = false;
			emit('confirmed', res);
		} catch (err) {
			asking.value = false;
			const info = taskErrorInfo(err, 'Chưa xác nhận được lượt nhập.');
			toast.error(info.message);
			if (info.code === 'JIRA_IMPORT_MAPPING_INCOMPLETE') {
				highlights.value = jiraProblemHighlights(parseJiraMappingProblems(info.details));
				managerTouched.value = true;
				nextTick(() => document.querySelector('[data-jira-bad="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
			} else if (info.code === 'JIRA_IMPORT_NOT_READY') {
				emit('stale');
			}
		} finally {
			submitting.value = false;
		}
	}

	const COUNT_CARDS = computed(() => {
		const c = summary.value.counts;
		return [
			{ key: 'issues', label: 'Việc trên Jira', value: c.issues, note: 'mọi loại' },
			{ key: 'tasks', label: 'Việc', value: c.tasks, note: `gồm ${c.subtasks} việc con` },
			{ key: 'epics', label: 'Giai đoạn', value: c.epics, note: '' },
			{ key: 'sprints', label: 'Đợt', value: c.sprints, note: '' },
			{ key: 'comments', label: 'Bình luận', value: c.comments, note: '' },
			{ key: 'attachments', label: 'File đính kèm', value: c.attachments, note: 'giữ link về Jira' },
		];
	});
	const fmtRange = (a: string | null, b: string | null) => [a, b].filter(Boolean).map(d => String(d).split('-').reverse().join('/')).join(' – ');

	const ROW = 'rounded-xl border p-3 sm:grid sm:items-center sm:gap-4 sm:rounded-none sm:border-0 sm:px-4 sm:py-3';
	const rowTone = (bad: boolean) =>
		bad ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-900/20' : 'border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900';
	const LIST = 'space-y-2 sm:space-y-0 sm:divide-y sm:divide-gray-100 sm:overflow-visible sm:rounded-xl sm:border sm:border-gray-200 dark:sm:divide-gray-800 dark:sm:border-gray-700';
	const CARD = 'rounded-xl border border-gray-200 bg-white p-4 sm:p-5 dark:border-gray-700 dark:bg-gray-900';
</script>

<template>
	<div class="space-y-4" data-testid="jira-review">
		<!-- Đầu: project, số đếm -->
		<section :class="CARD">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">
						<span class="mr-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-xs font-bold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{{ summary.projectKey }}</span>
						{{ summary.projectName || summary.projectKey }}
					</h2>
					<p class="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{{ summary.siteUrl }}</p>
				</div>
				<p class="text-sm text-gray-600 dark:text-gray-300">
					Số hiệu việc tạo mới tiếp theo: <span class="font-semibold text-gray-900 dark:text-gray-100" data-testid="jira-next-code">{{ summary.nextTaskCode }}</span>
				</p>
			</div>
			<dl class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="jira-counts">
				<div v-for="c in COUNT_CARDS" :key="c.key" class="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-800/60">
					<dt class="text-xs text-gray-500 dark:text-gray-400">{{ c.label }}</dt>
					<dd class="text-xl font-bold tabular-nums text-gray-900 dark:text-gray-100">{{ c.value }}</dd>
					<dd v-if="c.note" class="text-[11px] text-gray-500 dark:text-gray-400">{{ c.note }}</dd>
				</div>
			</dl>
			<ul class="mt-3 space-y-1 text-xs text-gray-600 dark:text-gray-300">
				<li v-if="summary.counts.unassigned">{{ summary.counts.unassigned }} việc chưa giao trên Jira sẽ giao cho người tạo việc đó.</li>
				<li v-if="summary.counts.roundedPoints">{{ summary.counts.roundedPoints }} việc có điểm ngoài thang 1, 2, 3, 5, 8 sẽ được làm tròn lên.</li>
				<li>
					Quy trình "{{ summary.workflow.name }}":
					{{ summary.workflow.exists ? 'đã có trong công ty, việc nhập sẽ dùng quy trình này.' : 'chưa có, hệ thống tạo khi bạn xác nhận.' }}
				</li>
			</ul>
		</section>

		<!-- Chỗ chặn -->
		<section
			v-if="blocked"
			class="rounded-xl border border-rose-300 bg-rose-50 p-4 dark:border-rose-800 dark:bg-rose-900/20"
			role="alert"
			data-testid="jira-blockers"
		>
			<h3 class="flex items-center gap-1.5 text-sm font-semibold text-rose-800 dark:text-rose-200">
				<Icon name="heroicons:no-symbol" class="h-5 w-5" />Chưa nhập được project này
			</h3>
			<ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-800 dark:text-rose-200">
				<li v-for="b in summary.blockers" :key="b">{{ b }}</li>
			</ul>
			<p class="mt-2 text-xs text-rose-700 dark:text-rose-300">Bạn sửa trên Jira rồi nhập lượt mới. Lượt này chỉ còn cách huỷ.</p>
		</section>

		<section
			v-if="summary.workflow.problem"
			class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
			role="alert"
			data-testid="jira-workflow-problem"
		>
			{{ summary.workflow.problem }}
		</section>

		<!-- Cảnh báo -->
		<section v-if="summary.warnings.length" class="rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-900/10" data-testid="jira-warnings">
			<button
				type="button"
				class="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-amber-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:text-amber-200"
				:aria-expanded="showWarnings"
				data-testid="jira-warnings-toggle"
				@click="showWarnings = !showWarnings"
			>
				<span class="flex items-center gap-1.5"><Icon name="heroicons:exclamation-triangle" class="h-5 w-5" />{{ summary.warnings.length }} cảnh báo cần biết trước khi nhập</span>
				<Icon name="heroicons:chevron-down" class="h-4 w-4 transition-transform" :class="showWarnings ? 'rotate-180' : ''" />
			</button>
			<ul v-if="showWarnings" class="mt-2 max-h-72 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-amber-900 dark:text-amber-200">
				<li v-for="(w, i) in summary.warnings" :key="i">{{ w }}</li>
			</ul>
		</section>

		<!-- Ghép trạng thái -->
		<section :class="CARD" aria-label="Ghép trạng thái" data-testid="jira-status-map">
			<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Ghép trạng thái</h3>
			<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
				Mỗi trạng thái trên Jira chuyển sang một trạng thái của quy trình "{{ summary.workflow.name }}". Ô đã điền sẵn là gợi ý theo tên.
			</p>
			<div class="mt-3" :class="LIST">
				<div class="hidden px-4 py-2 text-xs font-medium text-gray-500 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-4 dark:text-gray-400">
					<span>Trạng thái trên Jira</span><span>Trạng thái trong hệ thống</span>
				</div>
				<div
					v-for="s in summary.statuses"
					:key="s.name"
					:class="[ROW, rowTone(isStatusBad(s.name)), 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]']"
					:data-jira-bad="isStatusBad(s.name) ? 'true' : undefined"
					:data-testid="`jira-status-row-${s.name}`"
				>
					<div class="min-w-0">
						<p class="font-medium text-gray-900 dark:text-gray-100">{{ s.name }}</p>
						<p class="text-xs text-gray-500 dark:text-gray-400">{{ s.count }} việc</p>
					</div>
					<div class="mt-2 sm:mt-0">
						<div class="flex items-start gap-2">
							<span class="mt-3.5 h-2 w-2 shrink-0 rounded-full" :class="statusDot(draft.statusMap[s.name] ?? '')" aria-hidden="true" />
							<UiSelect
								class="min-w-0 flex-1"
								size="sm"
								:model-value="draft.statusMap[s.name]"
								:options="statusOptions"
								:error="isStatusBad(s.name) ? 'Chọn trạng thái cho dòng này' : undefined"
								:hint="statusHint(s.name)"
								:disabled="readOnly"
								@update:model-value="v => setStatus(s.name, v)"
							/>
						</div>
					</div>
				</div>
			</div>
		</section>

		<!-- Ghép người -->
		<section :class="CARD" aria-label="Ghép người" data-testid="jira-people-map">
			<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Ghép người</h3>
			<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
				Mỗi người trên Jira (người làm, người tạo, người bình luận) ghép với một nhân viên. Người đã nghỉ việc vẫn chọn được.
			</p>
			<div class="mt-3" :class="LIST">
				<div class="hidden px-4 py-2 text-xs font-medium text-gray-500 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-4 dark:text-gray-400">
					<span>Người trên Jira</span><span>Nhân viên</span>
				</div>
				<div
					v-for="p in summary.people"
					:key="p.accountId"
					:class="[ROW, rowTone(isPersonBad(p.accountId)), 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]']"
					:data-jira-bad="isPersonBad(p.accountId) ? 'true' : undefined"
					:data-testid="`jira-person-row-${p.accountId}`"
				>
					<div class="min-w-0">
						<p class="font-medium text-gray-900 dark:text-gray-100">{{ p.displayName }}</p>
						<p class="text-xs text-gray-500 dark:text-gray-400">
							{{ [p.asAssignee ? `làm ${p.asAssignee} việc` : '', p.asReporter ? `tạo ${p.asReporter} việc` : '', p.asCommenter ? `${p.asCommenter} bình luận` : ''].filter(Boolean).join(', ') }}
						</p>
					</div>
					<div class="mt-2 sm:mt-0">
						<EmployeePicker
							:model-value="pickerValue(draft.people[p.accountId] ?? null)"
							:people="allPeople"
							single
							:placeholder="peopleLoading ? 'Đang tải danh sách nhân viên…' : 'Gõ tên để tìm nhân viên'"
							:disabled="readOnly"
							:error="isPersonBad(p.accountId) ? 'Chọn nhân viên cho người này' : null"
							:hint="personHint(p)"
							@update:model-value="ids => setPerson(p.accountId, ids)"
						/>
					</div>
				</div>
			</div>
		</section>

		<!-- Dự án mới -->
		<section :class="CARD" aria-label="Dự án mới" data-testid="jira-project-info">
			<h3 class="text-sm font-semibold text-gray-900 dark:text-white">Dự án mới</h3>
			<div class="mt-3 grid gap-4 sm:grid-cols-2">
				<div>
					<label for="jira-project-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Tên dự án</label>
					<input
						id="jira-project-name"
						v-model="draft.projectName"
						:maxlength="JIRA_PROJECT_NAME_MAX"
						:placeholder="summary.projectName || summary.projectKey"
						:disabled="readOnly"
						class="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
						data-testid="jira-project-name"
					/>
					<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Để trống thì lấy tên trên Jira. Mã dự án là {{ summary.projectKey }}, không đổi được.</p>
				</div>
				<div :data-jira-bad="highlights.manager ? 'true' : undefined" data-testid="jira-manager">
					<EmployeePicker
						:model-value="pickerValue(draft.managerId)"
						:people="activePeople"
						single
						label="Quản lý dự án *"
						:placeholder="peopleLoading ? 'Đang tải danh sách nhân viên…' : 'Gõ tên để tìm người đang làm việc'"
						:disabled="readOnly"
						:error="managerTouched ? highlights.manager : null"
						hint="Cũng là người nghiệm thu mọi việc nhập từ Jira."
						@update:model-value="setManager"
					/>
				</div>
			</div>

			<div v-if="types.length" class="mt-5">
				<h4 class="text-sm font-medium text-gray-700 dark:text-gray-300">Tiền tố tiêu đề theo loại việc trên Jira</h4>
				<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
					Không bắt buộc, tối đa {{ JIRA_PREFIX_MAX }} ký tự. Ví dụ gõ [Lỗi] cho Bug thì tiêu đề thành "[Lỗi] Tên việc". Loại gốc vẫn ghi ở cuối mô tả.
				</p>
				<div class="mt-2 grid gap-2 sm:grid-cols-2" data-testid="jira-prefixes">
					<label
						v-for="t in types"
						:key="t.name"
						class="flex items-center gap-3 rounded-lg border px-3 py-2"
						:class="prefixTooLong(t.name) ? 'border-rose-300 dark:border-rose-800' : 'border-gray-200 dark:border-gray-700'"
					>
						<span class="min-w-0 flex-1">
							<span class="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{{ t.name }}</span>
							<span class="block text-xs text-gray-500 dark:text-gray-400">{{ t.levelLabel }} · {{ t.count }} việc</span>
						</span>
						<input
							v-model="draft.typePrefixes[t.name]"
							:maxlength="JIRA_PREFIX_MAX + 5"
							placeholder="Không gắn"
							:disabled="readOnly"
							:aria-label="`Tiền tố cho ${t.name}`"
							class="w-32 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
						/>
					</label>
				</div>
			</div>

			<div class="mt-5 flex items-start gap-3 rounded-lg bg-gray-50 px-3 py-3 dark:bg-gray-800/60">
				<div class="min-w-0 flex-1">
					<p class="flex items-center gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">
						Tạm dừng nhắc hạn sau khi nhập
						<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.remindersPause" aria-label="Tạm dừng nhắc hạn là gì">ⓘ</span>
					</p>
					<p class="mt-0.5 text-xs text-gray-600 dark:text-gray-300">
						Nên bật: việc cũ trên Jira thường đã quá hạn, mọi người sẽ nhận một loạt tin nhắc cùng lúc. Tắt sau ở thẻ Cài đặt của dự án.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					:aria-checked="draft.pauseReminders"
					aria-label="Tạm dừng nhắc hạn sau khi nhập"
					:disabled="readOnly"
					class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50"
					:class="draft.pauseReminders ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'"
					data-testid="jira-pause-reminders"
					@click="draft.pauseReminders = !draft.pauseReminders"
				>
					<span class="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform" :class="draft.pauseReminders ? 'translate-x-5' : 'translate-x-0.5'" />
				</button>
			</div>
		</section>

		<!-- Giai đoạn, đợt sẽ tạo -->
		<section v-if="summary.groups.length || summary.sprints.length" :class="CARD" aria-label="Giai đoạn và đợt" data-testid="jira-groups-sprints">
			<div class="grid gap-4 md:grid-cols-2">
				<div v-if="summary.groups.length">
					<h3 class="text-sm font-semibold text-gray-900 dark:text-white">{{ summary.groups.length }} giai đoạn</h3>
					<ul class="mt-2 divide-y divide-gray-100 text-sm dark:divide-gray-800">
						<li v-for="g in summary.groups" :key="g.key" class="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
							<span class="min-w-0 text-gray-800 sm:truncate dark:text-gray-200">{{ g.name }}</span>
							<span class="text-xs text-gray-500 sm:shrink-0 dark:text-gray-400">{{ g.taskCount }} việc{{ fmtRange(g.startDate, g.endDate) ? ` · ${fmtRange(g.startDate, g.endDate)}` : '' }}</span>
						</li>
					</ul>
				</div>
				<div v-if="summary.sprints.length">
					<h3 class="text-sm font-semibold text-gray-900 dark:text-white">{{ summary.sprints.length }} đợt</h3>
					<ul class="mt-2 divide-y divide-gray-100 text-sm dark:divide-gray-800">
						<li v-for="s in summary.sprints" :key="s.name" class="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
							<span class="min-w-0 text-gray-800 sm:truncate dark:text-gray-200">{{ s.name }}</span>
							<span class="text-xs text-gray-500 sm:shrink-0 dark:text-gray-400">{{ s.statusLabel }} · {{ s.issueCount }} việc · {{ fmtRange(s.startDate, s.endDate) }}</span>
						</li>
					</ul>
				</div>
			</div>
		</section>

		<!-- Câu lỗi của máy chủ -->
		<div
			v-if="highlights.problems.length"
			class="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-200"
			role="alert"
			data-testid="jira-problems"
		>
			<p class="font-semibold">Bảng ghép chưa đủ:</p>
			<ul class="mt-1 list-disc space-y-0.5 pl-5">
				<li v-for="p in highlights.problems" :key="p">{{ p }}</li>
			</ul>
		</div>

		<!-- Nút -->
		<!-- Màn rộng: thanh nút dính đáy, chừa chỗ bên phải cho nút trợ lý AI (AppAgentFab) để không che nút xác nhận. -->
		<div
			v-if="!readOnly"
			class="z-10 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-white/95 px-1 py-3 backdrop-blur sm:sticky sm:bottom-0 sm:pr-20 dark:border-gray-700 dark:bg-gray-950/90"
		>
			<p v-if="blocked" class="mr-auto text-sm text-rose-700 dark:text-rose-300">Có chỗ chặn nên chưa xác nhận được.</p>
			<CommonAppButton variant="outline" data-testid="jira-cancel-ready" @click="emit('cancel')">Huỷ lượt này</CommonAppButton>
			<CommonAppButton :disabled="blocked" data-testid="jira-confirm-open" @click="openConfirm">
				<Icon name="heroicons:check" class="h-4 w-4" />Xác nhận nhập
			</CommonAppButton>
		</div>

		<RecruitConfirmModal
			v-if="asking"
			:title="`Nhập ${summary.projectKey} thành dự án ${projectTitle}?`"
			description="Hệ thống tạo dự án mới và ghi một lần toàn bộ, không ghi gì lên Jira:"
			:details="confirmLines"
			confirm-label="Xác nhận nhập"
			variant="primary"
			:loading="submitting"
			@close="asking = false"
			@confirm="submit"
		/>
	</div>
</template>
