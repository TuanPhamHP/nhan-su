<script setup lang="ts">
	import type { TaskJiraImport } from '~/types/tasks.types';
	import { jiraImportPercent, jiraImportProgressText, jiraProjectDeletedText } from '~/utils/tasks-jira-import.utils';

	/**
	 * Khối trạng thái của một lượt nhập khi không ở bước đối chiếu: đang đọc, đang ghi (thanh tiến độ, trang cha hỏi lại
	 * khoảng 2 giây một lần), đã xong (link mở dự án), không thành công (câu `errorMessage` của máy chủ hiện nguyên, nút
	 * nhập lại), đã huỷ.
	 */
	const props = defineProps<{ item: TaskJiraImport; readOnly?: boolean; cancelling?: boolean }>();
	const emit = defineEmits<{ restart: []; cancel: [] }>();

	const title = computed(() => props.item.projectName ? `${props.item.projectName} (${props.item.projectKey})` : props.item.projectKey);
	const percent = computed(() => jiraImportPercent(props.item.progress, props.item.total));
	const progressText = computed(() => jiraImportProgressText(props.item));
	const resultLines = computed(() => {
		const r = props.item.result;
		if (!r) return [];
		return [
			{ label: 'Việc', value: r.tasks, note: `gồm ${r.subtasks} việc con` },
			{ label: 'Giai đoạn', value: r.groups },
			{ label: 'Đợt', value: r.sprints },
			{ label: 'Bình luận', value: r.comments },
			{ label: 'Thành viên', value: r.members },
		];
	});
	/** Dự án đã xoá để nhập lại (bridge mục 35.8): không còn link mở dự án, thay bằng câu ai xoá lúc nào và nút Nhập lại. */
	const projectDeleted = computed(() => props.item.projectDeleted ?? props.item.result?.projectDeleted ?? null);
	const projectCode = computed(() => (projectDeleted.value ? null : (props.item.project?.code ?? props.item.result?.projectCode ?? null)));
	/** Lỗi lúc ghi (đã xác nhận) thì không có gì được ghi; lỗi lúc đọc thì chưa ghi gì từ đầu. */
	const failedWhileWriting = computed(() => !!props.item.confirmedBy);
</script>

<template>
	<section
		class="rounded-xl border bg-white p-4 sm:p-5 dark:bg-gray-900"
		:class="item.status === 'FAILED' ? 'border-rose-200 dark:border-rose-800' : 'border-gray-200 dark:border-gray-700'"
		:data-testid="`jira-status-${item.status}`"
		:aria-busy="item.status === 'FETCHING' || item.status === 'IMPORTING'"
	>
		<!-- Đang đọc, đang ghi -->
		<template v-if="item.status === 'FETCHING' || item.status === 'IMPORTING'">
			<div class="flex items-start gap-3">
				<Icon name="heroicons:arrow-path" class="mt-0.5 h-6 w-6 shrink-0 animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">
						{{ item.status === 'FETCHING' ? 'Đang đọc dữ liệu từ Jira' : 'Đang ghi vào hệ thống' }}
					</h2>
					<p class="mt-0.5 truncate text-sm text-gray-600 dark:text-gray-300">{{ title }}</p>
				</div>
			</div>
			<div class="mt-4">
				<div
					class="h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
					role="progressbar"
					:aria-valuenow="percent ?? undefined"
					aria-valuemin="0"
					aria-valuemax="100"
					:aria-label="progressText"
				>
					<div v-if="percent !== null" class="h-full rounded-full bg-brand-500 transition-all duration-500" :style="{ width: `${percent}%` }" />
					<div v-else class="h-full w-1/3 animate-pulse rounded-full bg-brand-400" />
				</div>
				<p class="mt-1.5 flex justify-between gap-2 text-sm text-gray-700 dark:text-gray-200" data-testid="jira-progress-text">
					<span>{{ progressText }}</span>
					<span v-if="percent !== null" class="font-semibold tabular-nums">{{ percent }}%</span>
				</p>
			</div>
			<p class="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-800/60 dark:text-gray-300">
				<template v-if="item.status === 'FETCHING'">
					Bạn có thể rời trang, máy chủ vẫn đọc tiếp. Lúc quay lại, mở lượt này ở Lịch sử nhập bên dưới.
				</template>
				<template v-else>
					Mọi việc được ghi trong một lần: lỗi giữa chừng thì không có gì được ghi. Xong sẽ có thông báo cho bạn.
				</template>
			</p>
		</template>

		<!-- Đã xong -->
		<template v-else-if="item.status === 'DONE'">
			<div class="flex items-start gap-3">
				<Icon name="heroicons:check-circle" class="mt-0.5 h-7 w-7 shrink-0 text-emerald-500" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Đã nhập xong {{ title }}</h2>
					<p v-if="projectDeleted" class="mt-0.5 text-sm text-gray-600 dark:text-gray-300" data-testid="jira-status-project-deleted">
						{{ jiraProjectDeletedText(projectDeleted) }}. Lượt nhập vẫn giữ ở đây để xem lại; muốn có dự án thì nhập lại.
					</p>
					<p v-else class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
						Dự án {{ projectCode }} đã sẵn sàng. Việc tạo mới tiếp theo mang số hiệu {{ projectCode }}-{{ (item.result?.maxNumber ?? 0) + 1 }}.
					</p>
				</div>
			</div>
			<dl class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
				<div v-for="r in resultLines" :key="r.label" class="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-800/60">
					<dt class="text-xs text-gray-500 dark:text-gray-400">{{ r.label }}</dt>
					<dd class="text-lg font-bold tabular-nums text-gray-900 dark:text-gray-100">{{ r.value }}</dd>
					<dd v-if="r.note" class="text-[11px] text-gray-500 dark:text-gray-400">{{ r.note }}</dd>
				</div>
			</dl>
			<div class="mt-4 flex flex-wrap gap-2">
				<NuxtLink
					v-if="projectCode"
					:to="`/cong-viec/du-an/${projectCode}`"
					class="btn-theme-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-white focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2"
					data-testid="jira-open-project"
				>
					<Icon name="heroicons:folder-open" class="h-4 w-4" />Mở dự án {{ projectCode }}
				</NuxtLink>
				<CommonAppButton v-if="!readOnly && projectDeleted" data-testid="jira-status-reimport" @click="emit('restart')">Nhập lại</CommonAppButton>
				<CommonAppButton v-else-if="!readOnly" variant="outline" @click="emit('restart')">Nhập project khác</CommonAppButton>
			</div>
		</template>

		<!-- Không thành công -->
		<template v-else-if="item.status === 'FAILED'">
			<div class="flex items-start gap-3" role="alert">
				<Icon name="heroicons:exclamation-triangle" class="mt-0.5 h-7 w-7 shrink-0 text-rose-500" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Nhập {{ title }} không thành công</h2>
					<p class="mt-1 text-sm font-medium text-rose-700 dark:text-rose-300" data-testid="jira-error-message">
						{{ item.errorMessage || 'Lượt nhập này dừng vì lỗi, bạn thử nhập lại.' }}
					</p>
					<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
						{{ failedWhileWriting ? 'Hệ thống chưa có gì từ lượt này.' : 'Chưa ghi gì vào hệ thống.' }}
						Lượt lỗi không chạy lại được: bấm Nhập lại rồi dán lại email và mã API.
					</p>
				</div>
			</div>
			<div v-if="!readOnly" class="mt-4 flex flex-wrap gap-2">
				<CommonAppButton data-testid="jira-restart" @click="emit('restart')">
					<Icon name="heroicons:arrow-path" class="h-4 w-4" />Nhập lại
				</CommonAppButton>
				<CommonAppButton variant="outline" :loading="cancelling" data-testid="jira-cancel-failed" @click="emit('cancel')">Huỷ lượt này</CommonAppButton>
			</div>
		</template>

		<!-- Đã huỷ -->
		<template v-else-if="item.status === 'CANCELLED'">
			<div class="flex items-start gap-3">
				<Icon name="heroicons:x-circle" class="mt-0.5 h-7 w-7 shrink-0 text-gray-400" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">Lượt nhập {{ title }} đã huỷ</h2>
					<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">Không có gì được ghi vào hệ thống.</p>
				</div>
			</div>
			<div v-if="!readOnly" class="mt-4">
				<CommonAppButton variant="outline" @click="emit('restart')">Nhập lượt mới</CommonAppButton>
			</div>
		</template>
	</section>
</template>
