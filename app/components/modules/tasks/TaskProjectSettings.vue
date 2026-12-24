<script setup lang="ts">
	import { useTasksService } from '~/services/tasks.service';
	import { useTaskWorkflowsService } from '~/services/task-workflows.service';
	import type { TaskProjectDetail, TaskWipLimits, TaskWorkflowDetail, TaskWorkflowSummary } from '~/types/tasks.types';
	import { STATUS_LABELS, STATUS_TONE, TASK_HINTS, WORKFLOW_HINTS, remindersPausedText, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Cài đặt dự án, chỉ quản lý dự án và ADMIN (thẻ Cài đặt chỉ hiện cho họ): quy trình của dự án (đổi kèm hộp ánh xạ
	 * trạng thái, bridge mục 34.5); bật, tắt đợt; tạm dừng nhắc hạn (bridge mục 12.4); giới hạn số thẻ theo cột trạng thái.
	 * Giai đoạn (trước là nhóm việc ở đây) có thẻ riêng từ 01/12/2026, xem `TaskProjectPhases`.
	 */
	const props = withDefaults(defineProps<{ project: TaskProjectDetail; readOnly?: boolean }>(), { readOnly: false });
	const emit = defineEmits<{ saved: [project: TaskProjectDetail] }>();

	const service = useTasksService();
	const wfService = useTaskWorkflowsService();
	const toast = useToast();

	// ─── Quy trình đang dùng ─────────────────────────────────────────────────
	/** Chi tiết quy trình của dự án: trạng thái để đặt giới hạn thẻ, và làm vế "cũ" của hộp ánh xạ. */
	const current = ref<TaskWorkflowDetail | null>(null);
	const currentError = ref('');
	async function loadCurrent() {
		currentError.value = '';
		try {
			current.value = await wfService.get(props.project.workflow.id);
		} catch (err) {
			current.value = null;
			currentError.value = taskErrorInfo(err, 'Chưa tải được quy trình của dự án.').message;
		}
	}
	watch(() => props.project.workflow?.id, loadCurrent, { immediate: true });

	// ─── Đổi quy trình ───────────────────────────────────────────────────────
	const changing = ref(false);
	const choices = ref<TaskWorkflowSummary[]>([]);
	const nextId = ref<number | null>(null);
	const next = ref<TaskWorkflowDetail | null>(null);
	const loadingNext = ref(false);
	/** Ánh xạ: id trạng thái cũ → id trạng thái mới cùng nhóm. */
	const mapping = reactive<Record<number, number | null>>({});
	const savingWorkflow = ref(false);

	async function openChange() {
		changing.value = true;
		nextId.value = null;
		next.value = null;
		try {
			const list = await wfService.list();
			choices.value = list.items.filter(w => !w.archivedAt && w.id !== props.project.workflow.id);
		} catch (err) {
			toast.error(taskErrorInfo(err, 'Chưa tải được danh sách quy trình.').message);
		}
	}

	/** Trạng thái cũ phải ánh xạ: trạng thái đang có việc (số đếm theo mọi dự án dùng quy trình cũ, bridge mục 34.5). */
	const oldStatuses = computed(() => (current.value?.statuses ?? []).filter(s => s.taskCount > 0).sort((a, b) => a.sortOrder - b.sortOrder));

	async function pickNext(id: number | null) {
		nextId.value = id;
		next.value = null;
		for (const k of Object.keys(mapping)) delete mapping[Number(k)];
		if (!id) return;
		loadingNext.value = true;
		try {
			const w = await wfService.get(id);
			next.value = w;
			const ordered = [...w.statuses].sort((a, b) => a.sortOrder - b.sortOrder);
			// Gợi ý sẵn trạng thái đầu tiên cùng nhóm; trùng tên thì lấy trạng thái trùng tên.
			for (const s of oldStatuses.value) {
				const sameName = ordered.find(n => n.category === s.category && n.name.toLowerCase() === s.name.toLowerCase());
				mapping[s.id] = (sameName ?? ordered.find(n => n.category === s.category))?.id ?? null;
			}
		} catch (err) {
			toast.error(taskErrorInfo(err, 'Chưa tải được quy trình đã chọn.').message);
		} finally {
			loadingNext.value = false;
		}
	}

	function targetsFor(category: string) {
		return [...(next.value?.statuses ?? [])]
			.filter(s => s.category === category)
			.sort((a, b) => a.sortOrder - b.sortOrder)
			.map(s => ({ value: s.id, label: s.name }));
	}

	const mappingError = computed(() => {
		if (!next.value) return '';
		const missing = oldStatuses.value.filter(s => !mapping[s.id]);
		if (!missing.length) return '';
		const noGroup = missing.find(s => !targetsFor(s.category).length);
		if (noGroup) return `Quy trình mới không có trạng thái nhóm ${STATUS_LABELS[noGroup.category]} để nhận việc của "${noGroup.name}".`;
		return `Chọn nơi nhận việc cho "${missing[0]!.name}".`;
	});

	async function saveWorkflow() {
		if (!next.value || mappingError.value) return;
		savingWorkflow.value = true;
		try {
			const p = await wfService.changeProjectWorkflow(props.project.id, {
				workflowId: next.value.id,
				statusMap: oldStatuses.value.map(s => ({ fromStatusId: s.id, toStatusId: mapping[s.id]! })),
			});
			toast.success(`Dự án đã dùng quy trình ${p.workflow.name}`);
			changing.value = false;
			emit('saved', p);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			savingWorkflow.value = false;
		}
	}

	// ─── Đợt ─────────────────────────────────────────────────────────────────
	const savingSprints = ref(false);
	async function toggleSprints() {
		savingSprints.value = true;
		const nextValue = !props.project.useSprints;
		try {
			const p = await service.updateProject(props.project.id, { useSprints: nextValue });
			toast.success(nextValue ? 'Đã bật đợt cho dự án' : 'Đã tắt đợt');
			emit('saved', p);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			savingSprints.value = false;
		}
	}

	// ─── Tạm dừng nhắc hạn ───────────────────────────────────────────────────
	/**
	 * Lưu ngay khi bấm như công tắc Đợt. Công tắc đọc thẳng `project.remindersPausedAt`, chỉ đổi khi máy chủ trả dự án mới
	 * (`saved`), nên lưu lỗi thì công tắc tự ở nguyên trạng thái cũ.
	 */
	const remindersPaused = computed(() => !!props.project.remindersPausedAt);
	const remindersText = computed(() => remindersPausedText(props.project.remindersPausedAt));
	const savingReminders = ref(false);
	async function toggleReminders() {
		if (savingReminders.value) return;
		savingReminders.value = true;
		const nextValue = !remindersPaused.value;
		try {
			const p = await service.updateProject(props.project.id, { remindersPaused: nextValue });
			toast.success(nextValue ? 'Đã tạm dừng nhắc hạn cho dự án' : 'Đã bật lại nhắc hạn cho dự án');
			emit('saved', p);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			savingReminders.value = false;
		}
	}

	// ─── Giới hạn số thẻ theo cột trạng thái ─────────────────────────────────
	/** Cột đặt được giới hạn: trạng thái chưa đóng (Chưa làm, Đang làm, Chờ nghiệm thu) của quy trình dự án. */
	const wipStatuses = computed(() =>
		[...(current.value?.statuses ?? [])]
			.filter(s => s.category === 'TODO' || s.category === 'IN_PROGRESS' || s.category === 'IN_REVIEW')
			.sort((a, b) => a.sortOrder - b.sortOrder),
	);
	const wip = reactive<Record<string, string>>({});
	watch(
		() => [props.project.wipLimits, wipStatuses.value] as const,
		([v, statuses]) => {
			for (const k of Object.keys(wip)) delete wip[k];
			for (const s of statuses) wip[String(s.id)] = v?.[String(s.id)] != null ? String(v[String(s.id)]) : '';
		},
		{ immediate: true },
	);
	const wipError = computed(() => {
		for (const s of wipStatuses.value) {
			const raw = (wip[String(s.id)] ?? '').trim();
			if (!raw) continue;
			const n = Number(raw);
			if (!Number.isInteger(n) || n < 1 || n > 999) return `Giới hạn cột ${s.name} là số từ 1 đến 999, để trống nếu không giới hạn`;
		}
		return '';
	});
	const savingWip = ref(false);
	async function saveWip() {
		if (wipError.value) return;
		const limits: TaskWipLimits = {};
		for (const s of wipStatuses.value) {
			const raw = (wip[String(s.id)] ?? '').trim();
			if (raw) limits[String(s.id)] = Number(raw);
		}
		savingWip.value = true;
		try {
			const p = await service.updateProject(props.project.id, { wipLimits: Object.keys(limits).length ? limits : null });
			toast.success('Đã lưu giới hạn số thẻ');
			emit('saved', p);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			savingWip.value = false;
		}
	}

	const INPUT =
		'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
	const CARD = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900';
</script>

<template>
	<div class="space-y-4" data-testid="project-settings">
		<!-- Quy trình -->
		<section :class="CARD" aria-label="Quy trình" data-testid="settings-workflow">
			<div class="flex flex-wrap items-start gap-3">
				<div class="min-w-0 flex-1">
					<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white">
						Quy trình
						<span class="cursor-help text-xs font-normal text-gray-400" :title="WORKFLOW_HINTS.page" aria-label="Quy trình là gì">ⓘ</span>
					</h3>
					<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
						Dự án đang dùng quy trình
						<NuxtLink :to="`/cong-viec/quy-trinh/${project.workflow.id}`" class="font-medium text-brand-700 hover:underline dark:text-brand-300" data-testid="settings-workflow-name">
							{{ project.workflow.name }}
						</NuxtLink>
						<template v-if="current">, gồm {{ current.statuses.length }} trạng thái và {{ current.transitions.length }} bước chuyển.</template>
					</p>
					<p v-if="currentError" class="mt-1 text-xs text-rose-600">{{ currentError }}</p>
				</div>
				<CommonAppButton v-if="!readOnly && !changing" size="sm" variant="outline" data-testid="settings-workflow-change" @click="openChange">
					Đổi quy trình
				</CommonAppButton>
			</div>

			<div v-if="changing" class="mt-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/40" data-testid="settings-workflow-dialog">
				<UiSelect
					:model-value="nextId ?? undefined"
					label="Quy trình mới"
					placeholder="Chọn quy trình"
					:options="choices.map(w => ({ value: w.id, label: w.isDefault ? `${w.name} (mặc định)` : w.name }))"
					searchable
					data-testid="settings-workflow-select"
					@update:model-value="v => pickNext(v == null ? null : Number(v))"
				/>
				<p v-if="!choices.length" class="text-sm text-gray-600 dark:text-gray-300">Chưa có quy trình nào khác để chọn. Tạo quy trình ở trang Quy trình trước.</p>

				<div v-if="loadingNext" class="h-16 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" />
				<template v-else-if="next">
					<div>
						<p class="text-sm font-medium text-gray-800 dark:text-gray-100">Dời việc sang trạng thái của quy trình mới</p>
						<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
							Việc ở mỗi trạng thái cũ chuyển sang trạng thái cùng nhóm bạn chọn. Đã gợi ý sẵn trạng thái đầu tiên cùng nhóm, bạn đổi nếu cần. Số việc đếm trên mọi dự án đang dùng quy trình hiện tại.
						</p>
					</div>
					<p v-if="!oldStatuses.length" class="text-sm text-gray-600 dark:text-gray-300">Quy trình hiện tại chưa có việc nào, không cần dời.</p>
					<ul v-else class="space-y-2" data-testid="settings-workflow-mapping">
						<li v-for="s in oldStatuses" :key="s.id" class="grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
							<span class="flex min-w-0 items-center gap-2">
								<span class="inline-flex h-6 min-w-0 items-center truncate rounded-md px-2 text-xs font-semibold ring-1 ring-inset" :class="STATUS_TONE[s.category].badge">{{ s.name }}</span>
								<span class="shrink-0 text-xs text-gray-500 dark:text-gray-400">{{ s.taskCount }} việc · {{ s.categoryLabel }}</span>
							</span>
							<Icon name="heroicons:arrow-right" class="hidden h-4 w-4 text-gray-400 sm:block" aria-hidden="true" />
							<UiSelect
								size="sm"
								:model-value="mapping[s.id] ?? undefined"
								:options="targetsFor(s.category)"
								:placeholder="targetsFor(s.category).length ? 'Chọn trạng thái' : 'Không có trạng thái cùng nhóm'"
								:disabled="!targetsFor(s.category).length"
								:data-testid="`settings-workflow-map-${s.id}`"
								@update:model-value="v => (mapping[s.id] = v == null ? null : Number(v))"
							/>
						</li>
					</ul>
					<p v-if="mappingError" class="text-xs text-rose-600" data-testid="settings-workflow-error">{{ mappingError }}</p>
				</template>
				<div class="flex justify-end gap-2">
					<CommonAppButton size="sm" variant="secondary" :disabled="savingWorkflow" @click="changing = false">Huỷ</CommonAppButton>
					<CommonAppButton
						size="sm"
						:loading="savingWorkflow"
						:disabled="!next || !!mappingError"
						data-testid="settings-workflow-save"
						@click="saveWorkflow"
					>
						Đổi quy trình
					</CommonAppButton>
				</div>
			</div>
		</section>

		<!-- Người thử nghiệm hay lẫn giai đoạn và đợt: một câu đặt trên phần Đợt. -->
		<p class="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:bg-sky-900/20 dark:text-sky-200" data-testid="settings-group-sprint-note">
			Giai đoạn là chặng lớn của dự án (Khảo sát, Phát triển), có thời gian và trọng số, quản lý ở thẻ Giai đoạn. Đợt là
			khoảng thời gian ngắn để chia việc làm (tuần này, tuần sau).
		</p>
		<!-- Đợt -->
		<section :class="CARD" aria-label="Đợt">
			<div class="flex items-start gap-3">
				<div class="min-w-0 flex-1">
					<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white">
						Chia việc theo đợt
						<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.sprint" aria-label="Đợt là gì">ⓘ</span>
					</h3>
					<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
						Bật thì dự án có thêm thẻ Việc chờ xếp và Đợt. Đang có đợt chạy thì phải đóng đợt trước khi tắt.
					</p>
				</div>
				<button
					type="button"
					role="switch"
					:aria-checked="project.useSprints"
					aria-label="Chia việc theo đợt"
					:disabled="readOnly || savingSprints"
					class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50"
					:class="project.useSprints ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'"
					data-testid="settings-use-sprints"
					@click="toggleSprints"
				>
					<span class="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform" :class="project.useSprints ? 'translate-x-5' : 'translate-x-0.5'" />
				</button>
			</div>
		</section>

		<!-- Tạm dừng nhắc hạn (bridge mục 12.4) -->
		<section :class="CARD" aria-label="Tạm dừng nhắc hạn" data-testid="settings-reminders">
			<div class="flex items-start gap-3">
				<div class="min-w-0 flex-1">
					<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white">
						Tạm dừng nhắc hạn
						<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.remindersPause" aria-label="Tạm dừng nhắc hạn là gì">ⓘ</span>
					</h3>
					<p v-if="remindersText" class="mt-0.5 text-sm font-medium text-amber-700 dark:text-amber-300" data-testid="settings-reminders-since">
						{{ remindersText }}
					</p>
					<p v-else class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">Đang nhắc hạn việc như bình thường.</p>
				</div>
				<button
					type="button"
					role="switch"
					:aria-checked="remindersPaused"
					aria-label="Tạm dừng nhắc hạn"
					:aria-busy="savingReminders"
					:disabled="readOnly || savingReminders"
					class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50"
					:class="remindersPaused ? 'bg-brand-600' : 'bg-gray-300 dark:bg-gray-600'"
					data-testid="settings-reminders-paused"
					@click="toggleReminders"
				>
					<span class="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform" :class="remindersPaused ? 'translate-x-5' : 'translate-x-0.5'" />
				</button>
			</div>
		</section>

		<!-- Giới hạn số thẻ -->
		<section :class="CARD" aria-label="Giới hạn số thẻ mỗi cột">
			<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white">
				Giới hạn số thẻ mỗi cột
				<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.wip" aria-label="Giới hạn số thẻ là gì">ⓘ</span>
			</h3>
			<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
				Mỗi cột là một trạng thái của quy trình. Chỉ để nhắc trên Bảng việc, vẫn kéo thẻ vào được. Để trống là không giới hạn.
			</p>
			<div class="mt-3 grid gap-3 sm:grid-cols-3">
				<label v-for="s in wipStatuses" :key="s.id" class="text-sm text-gray-700 dark:text-gray-300">
					<span class="flex items-center gap-1.5">
						<span class="h-2 w-2 rounded-full" :class="STATUS_TONE[s.category].dot" aria-hidden="true" />{{ s.name }}
					</span>
					<input
						v-model="wip[String(s.id)]"
						type="text"
						inputmode="numeric"
						maxlength="3"
						:disabled="readOnly"
						placeholder="Không giới hạn"
						:class="[INPUT, 'mt-1 w-full']"
						:data-testid="`settings-wip-${s.id}`"
					/>
				</label>
			</div>
			<p v-if="wipError" class="mt-2 text-xs text-rose-600">{{ wipError }}</p>
			<div class="mt-3 flex justify-end">
				<CommonAppButton size="sm" :loading="savingWip" :disabled="readOnly || !!wipError || !wipStatuses.length" data-testid="settings-wip-save" @click="saveWip">Lưu giới hạn</CommonAppButton>
			</div>
		</section>
	</div>
</template>
