<script setup lang="ts">
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskProjectDetail, TaskWipLimits } from '~/types/tasks.types';
	import { STATUS_LABELS, TASK_HINTS, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Cài đặt dự án lô 2, chỉ quản lý dự án và ADMIN: bật, tắt đợt; giới hạn số thẻ mỗi cột. Giai đoạn (trước là nhóm
	 * việc ở đây) có thẻ riêng từ 01/12/2026, xem `TaskProjectPhases`.
	 */
	const props = withDefaults(defineProps<{ project: TaskProjectDetail; readOnly?: boolean }>(), { readOnly: false });
	const emit = defineEmits<{ saved: [project: TaskProjectDetail] }>();

	const service = useTasksService();
	const toast = useToast();

	// ─── Đợt ─────────────────────────────────────────────────────────────────
	const savingSprints = ref(false);
	async function toggleSprints() {
		savingSprints.value = true;
		const next = !props.project.useSprints;
		try {
			const p = await service.updateProject(props.project.id, { useSprints: next });
			toast.success(next ? 'Đã bật đợt cho dự án' : 'Đã tắt đợt');
			emit('saved', p);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		} finally {
			savingSprints.value = false;
		}
	}

	// ─── Giới hạn số thẻ mỗi cột ─────────────────────────────────────────────
	const WIP_COLS = ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] as const;
	const wip = reactive<Record<(typeof WIP_COLS)[number], string>>({ TODO: '', IN_PROGRESS: '', IN_REVIEW: '' });
	watch(
		() => props.project.wipLimits,
		v => {
			for (const k of WIP_COLS) wip[k] = v?.[k] != null ? String(v[k]) : '';
		},
		{ immediate: true },
	);
	const wipError = computed(() => {
		for (const k of WIP_COLS) {
			const raw = wip[k].trim();
			if (!raw) continue;
			const n = Number(raw);
			if (!Number.isInteger(n) || n < 1 || n > 999) return `Giới hạn cột ${STATUS_LABELS[k]} là số từ 1 đến 999, để trống nếu không giới hạn`;
		}
		return '';
	});
	const savingWip = ref(false);
	async function saveWip() {
		if (wipError.value) return;
		const limits: TaskWipLimits = {};
		for (const k of WIP_COLS) if (wip[k].trim()) limits[k] = Number(wip[k]);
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

		<!-- Giới hạn số thẻ -->
		<section :class="CARD" aria-label="Giới hạn số thẻ mỗi cột">
			<h3 class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white">
				Giới hạn số thẻ mỗi cột
				<span class="cursor-help text-xs font-normal text-gray-400" :title="TASK_HINTS.wip" aria-label="Giới hạn số thẻ là gì">ⓘ</span>
			</h3>
			<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">Chỉ để nhắc trên Bảng việc, vẫn kéo thẻ vào được. Để trống là không giới hạn.</p>
			<div class="mt-3 grid gap-3 sm:grid-cols-3">
				<label v-for="k in WIP_COLS" :key="k" class="text-sm text-gray-700 dark:text-gray-300">
					{{ STATUS_LABELS[k] }}
					<input
						v-model="wip[k]"
						type="text"
						inputmode="numeric"
						maxlength="3"
						:disabled="readOnly"
						placeholder="Không giới hạn"
						:class="[INPUT, 'mt-1 w-full']"
						:data-testid="`settings-wip-${k}`"
					/>
				</label>
			</div>
			<p v-if="wipError" class="mt-2 text-xs text-rose-600">{{ wipError }}</p>
			<div class="mt-3 flex justify-end">
				<CommonAppButton size="sm" :loading="savingWip" :disabled="readOnly || !!wipError" data-testid="settings-wip-save" @click="saveWip">Lưu giới hạn</CommonAppButton>
			</div>
		</section>

	</div>
</template>
