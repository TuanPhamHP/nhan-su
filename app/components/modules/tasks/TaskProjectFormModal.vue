<script setup lang="ts">
	import { storeToRefs } from 'pinia';
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import { useDirectoryStore } from '~/stores/directory';
	import { useTasksService } from '~/services/tasks.service';
	import { useTaskWorkflowsService } from '~/services/task-workflows.service';
	import type { TaskProject, TaskProjectDetail, TaskWorkflowSummary } from '~/types/tasks.types';
	import { projectCodeError, taskErrorInfo } from '~/utils/tasks.utils';
	import TaskDiscardConfirm from '~/components/modules/tasks/TaskDiscardConfirm.vue';
	import { useDiscardGuard } from '~/composables/useDiscardGuard';

	/**
	 * Tạo hoặc sửa dự án. Ai cũng tạo được dự án (Q-20), người tạo thành Quản lý dự án. Mã dự án là
	 * tiền tố số hiệu việc (`HQ-12`) nên không sửa được sau khi tạo. Từ 01/12/2026 có loại hình (gõ tự do, gợi ý các
	 * loại đã dùng) và thời gian dự án (ngày bắt đầu, hạn chót) để tính quá hạn.
	 */
	const props = withDefaults(defineProps<{ project?: TaskProject | null; categories?: string[] }>(), {
		project: null,
		categories: () => [],
	});
	const emit = defineEmits<{ close: []; saved: [project: TaskProjectDetail] }>();

	const directoryStore = useDirectoryStore();
	const { departments } = storeToRefs(directoryStore);
	const service = useTasksService();
	const toast = useToast();
	const isEdit = computed(() => !!props.project);

	onMounted(() => directoryStore.load().catch(() => {}));

	// ─── Quy trình (bridge mục 34.5): chọn khi tạo, đổi sau ở Cài đặt dự án ─────────
	const wfService = useTaskWorkflowsService();
	const workflows = ref<TaskWorkflowSummary[]>([]);
	const workflowId = ref<number | null>(null);
	onMounted(async () => {
		if (isEdit.value) return;
		try {
			const list = await wfService.list();
			workflows.value = list.items.filter(w => !w.archivedAt);
			workflowId.value = workflows.value.find(w => w.isDefault)?.id ?? workflows.value[0]?.id ?? null;
		} catch {
			// Không tải được danh sách: tạo dự án với quy trình mặc định "Cơ bản" (máy chủ tự chọn).
			workflows.value = [];
		}
	});
	const workflowOptions = computed(() =>
		workflows.value.map(w => ({ value: w.id, label: w.isDefault ? `${w.name} (mặc định)` : `${w.name}, ${w.statusCount} trạng thái` })),
	);

	const schema = toTypedSchema(
		z
			.object({
				code: z.string(),
				name: z.string({ required_error: 'Nhập tên dự án' }).trim().min(1, 'Nhập tên dự án').max(200, 'Tên tối đa 200 ký tự'),
				description: z.string(),
				departmentId: z.string(),
				category: z.string().max(60, 'Loại hình tối đa 60 ký tự'),
				startDate: z.string(),
				endDate: z.string(),
			})
			.superRefine((v, ctx) => {
				if (v.startDate && v.endDate && v.endDate < v.startDate) {
					ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'Hạn chót phải từ ngày bắt đầu trở đi' });
				}
				if (isEdit.value) return;
				const err = projectCodeError(v.code);
				if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['code'], message: err });
			}),
	);

	const { defineField, errors, handleSubmit, isSubmitting, meta } = useForm({
		validationSchema: schema,
		initialValues: {
			code: props.project?.code ?? '',
			name: props.project?.name ?? '',
			description: props.project?.description ?? '',
			departmentId: props.project?.department ? String(props.project.department.id) : '',
			category: props.project?.category ?? '',
			startDate: props.project?.startDate ?? '',
			endDate: props.project?.endDate ?? '',
		},
	});
	const [code] = defineField('code');
	const [name] = defineField('name');
	const [description] = defineField('description');
	const [departmentId] = defineField('departmentId');
	const [category] = defineField('category');
	const [startDate] = defineField('startDate');
	const [endDate] = defineField('endDate');

	/** Gợi ý loại hình đã dùng, lọc theo chữ đang gõ (không dấu, không phân biệt hoa thường). */
	const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const categorySuggestions = computed(() => {
		const typed = fold(category.value.trim());
		return props.categories.filter(c => c !== category.value && (!typed || fold(c).includes(typed))).slice(0, 8);
	});

	const deptOptions = computed(() => [
		{ value: '', label: 'Không gắn phòng' },
		...departments.value.map(d => ({ value: String(d.id), label: d.name })),
	]);

	const onSubmit = handleSubmit(async v => {
		try {
			const saved = isEdit.value && props.project
				? await service.updateProject(props.project.id, {
						name: v.name.trim(),
						description: v.description.trim(),
						departmentId: v.departmentId ? Number(v.departmentId) : null,
						category: v.category.trim(),
						startDate: v.startDate || null,
						endDate: v.endDate || null,
					})
				: await service.createProject({
						code: v.code.trim().toUpperCase(),
						name: v.name.trim(),
						description: v.description.trim() || undefined,
						departmentId: v.departmentId ? Number(v.departmentId) : undefined,
						category: v.category.trim() || undefined,
						startDate: v.startDate || undefined,
						endDate: v.endDate || undefined,
						workflowId: workflowId.value ?? undefined,
					});
			toast.success(isEdit.value ? 'Đã lưu dự án' : `Đã tạo dự án ${saved.code}`);
			emit('saved', saved);
		} catch (err) {
			toast.error(taskErrorInfo(err).message);
		}
	});

	const guard = useDiscardGuard(() => meta.value.dirty, () => emit('close'), () => !isSubmitting.value);
</script>

<template>
	<Teleport to="body">
		<div class="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 p-0 sm:p-4" @click.self="guard.requestClose()">
			<form
				class="w-full max-w-lg bg-white shadow-xl sm:my-8 sm:rounded-2xl dark:bg-gray-900"
				role="dialog"
				aria-modal="true"
				:aria-label="isEdit ? 'Sửa dự án' : 'Tạo dự án'"
				data-testid="project-form"
				@submit.prevent="onSubmit"
			>
				<div class="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">{{ isEdit ? 'Sửa dự án' : 'Tạo dự án' }}</h2>
					<button type="button" class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Đóng" @click="guard.requestClose()">
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>
				<div class="space-y-4 px-5 py-4">
					<div>
						<label for="project-code" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Mã dự án <span v-if="!isEdit" class="text-red-500">*</span></label>
						<input
							id="project-code"
							v-model="code"
							:disabled="isEdit"
							maxlength="6"
							placeholder="VD: HQ hoặc L25"
							class="mt-1 w-32 rounded-lg border bg-white px-3 py-2 text-sm uppercase text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:bg-gray-100 dark:bg-gray-800 dark:text-gray-100 dark:disabled:bg-gray-700"
							:class="errors.code ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
						/>
						<p v-if="errors.code" class="mt-1 text-xs text-rose-600">{{ errors.code }}</p>
						<p v-else class="mt-1 text-xs text-gray-500">Đứng đầu số hiệu mọi việc trong dự án, ví dụ HQ-12. Không đổi được sau khi tạo.</p>
					</div>
					<div>
						<label for="project-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Tên dự án <span class="text-red-500">*</span></label>
						<input
							id="project-name"
							v-model="name"
							maxlength="200"
							class="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-800 dark:text-gray-100"
							:class="errors.name ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
						/>
						<p v-if="errors.name" class="mt-1 text-xs text-rose-600">{{ errors.name }}</p>
					</div>
					<div>
						<label for="project-category" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Loại hình</label>
						<input
							id="project-category"
							v-model="category"
							maxlength="60"
							placeholder="VD: Phần mềm, Dữ liệu, Đào tạo"
							autocomplete="off"
							class="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-800 dark:text-gray-100"
							:class="errors.category ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
							data-testid="project-form-category"
						/>
						<p v-if="errors.category" class="mt-1 text-xs text-rose-600">{{ errors.category }}</p>
						<div v-if="categorySuggestions.length" class="mt-1.5 flex flex-wrap gap-1.5">
							<button
								v-for="c in categorySuggestions"
								:key="c"
								type="button"
								class="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700 hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:bg-gray-800 dark:text-gray-300"
								@click="category = c"
							>
								{{ c }}
							</button>
						</div>
					</div>
					<div>
						<span class="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Thời gian dự án</span>
						<UiDateRangePicker
							:from-date="startDate"
							:to-date="endDate"
							placeholder="Ngày bắt đầu – hạn chót"
							@update:from-date="v => (startDate = v || '')"
							@update:to-date="v => (endDate = v || '')"
						/>
						<p v-if="errors.endDate" class="mt-1 text-xs text-rose-600">{{ errors.endDate }}</p>
						<p v-else class="mt-1 text-xs text-gray-500">Không bắt buộc. Qua hạn chót mà dự án còn chạy thì dự án hiện Quá hạn.</p>
					</div>
					<div v-if="!isEdit && workflowOptions.length" data-testid="project-form-workflow">
						<UiSelect
							:model-value="workflowId ?? undefined"
							label="Quy trình"
							:options="workflowOptions"
							hint="Bộ trạng thái và bước chuyển của việc trong dự án. Quản lý dự án đổi được sau ở thẻ Cài đặt."
							@update:model-value="v => (workflowId = v == null ? null : Number(v))"
						/>
					</div>
					<p v-else-if="isEdit && project && 'workflow' in project && project.workflow" class="text-sm text-gray-600 dark:text-gray-300">
						Quy trình: <span class="font-medium">{{ project.workflow.name }}</span>. Đổi quy trình ở thẻ Cài đặt của dự án.
					</p>
					<UiSelect :model-value="departmentId" label="Phòng chủ quản" :options="deptOptions" searchable @update:model-value="v => (departmentId = v == null ? '' : String(v))" />
					<div>
						<label for="project-desc" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Mô tả</label>
						<textarea
							id="project-desc"
							v-model="description"
							rows="3"
							class="mt-1 w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
						/>
					</div>
				</div>
				<div class="flex justify-end gap-3 border-t border-gray-200 px-5 py-4 dark:border-gray-700">
					<CommonAppButton variant="secondary" :disabled="isSubmitting" @click="guard.requestClose()">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="isSubmitting" data-testid="project-form-submit">{{ isEdit ? 'Lưu' : 'Tạo dự án' }}</CommonAppButton>
				</div>
			</form>
		</div>
		<TaskDiscardConfirm :open="guard.asking.value" @keep="guard.keepEditing()" @discard="guard.discard()" />
	</Teleport>
</template>
