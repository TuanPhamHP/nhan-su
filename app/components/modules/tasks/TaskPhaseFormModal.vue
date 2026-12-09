<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import TaskDiscardConfirm from '~/components/modules/tasks/TaskDiscardConfirm.vue';
	import { useDiscardGuard } from '~/composables/useDiscardGuard';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskGroup } from '~/types/tasks.types';
	import { taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Tạo hoặc sửa một giai đoạn của dự án (sửa 01/12/2026): tên, thời gian, trọng số trong tiến độ dự án. Trọng số các
	 * giai đoạn nên cộng đủ 100%; thiếu hay thừa chỉ nhắc, vì tiến độ dự án chia cho tổng trọng số thật.
	 */
	const props = withDefaults(
		defineProps<{
			projectId: number;
			phase?: TaskGroup | null;
			/** Tổng trọng số của các giai đoạn khác, để nhắc phần còn lại. */
			otherWeight: number;
			/** Thời gian dự án, để nhắc giai đoạn nằm ngoài. */
			projectStart?: string | null;
			projectEnd?: string | null;
		}>(),
		{ phase: null, projectStart: null, projectEnd: null },
	);
	const emit = defineEmits<{ close: []; saved: [phase: TaskGroup] }>();

	const service = useTasksService();
	const toast = useToast();
	const isEdit = computed(() => !!props.phase);

	const schema = toTypedSchema(
		z
			.object({
				name: z.string({ required_error: 'Nhập tên giai đoạn' }).trim().min(1, 'Nhập tên giai đoạn').max(100, 'Tên tối đa 100 ký tự'),
				startDate: z.string(),
				endDate: z.string(),
				weight: z.string().refine(v => v.trim() === '' || /^(100|[1-9]?\d)$/.test(v.trim()), 'Trọng số là số nguyên từ 0 đến 100'),
			})
			.superRefine((v, ctx) => {
				if (v.startDate && v.endDate && v.endDate < v.startDate) {
					ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endDate'], message: 'Ngày kết thúc phải từ ngày bắt đầu trở đi' });
				}
			}),
	);

	const { defineField, errors, handleSubmit, isSubmitting, meta } = useForm({
		validationSchema: schema,
		initialValues: {
			name: props.phase?.name ?? '',
			startDate: props.phase?.startDate ?? '',
			endDate: props.phase?.endDate ?? '',
			weight: props.phase?.weight != null ? String(props.phase.weight) : '',
		},
	});
	const [name] = defineField('name');
	const [startDate] = defineField('startDate');
	const [endDate] = defineField('endDate');
	const [weight] = defineField('weight');

	const weightLeft = computed(() => 100 - props.otherWeight);
	const outsideProject = computed(() => {
		if (props.projectStart && startDate.value && startDate.value < props.projectStart) return true;
		if (props.projectEnd && endDate.value && endDate.value > props.projectEnd) return true;
		return false;
	});

	const onSubmit = handleSubmit(async v => {
		const w = v.weight.trim() === '' ? null : Number(v.weight);
		try {
			const saved =
				isEdit.value && props.phase
					? await service.updateGroup(props.projectId, props.phase.id, {
							name: v.name.trim(),
							startDate: v.startDate || null,
							endDate: v.endDate || null,
							weight: w,
						})
					: await service.createGroup(props.projectId, {
							name: v.name.trim(),
							startDate: v.startDate || undefined,
							endDate: v.endDate || undefined,
							weight: w ?? undefined,
						});
			toast.success(isEdit.value ? 'Đã lưu giai đoạn' : `Đã thêm giai đoạn ${saved.name}`);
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
				class="w-full max-w-md bg-white shadow-xl sm:my-8 sm:rounded-2xl dark:bg-gray-900"
				role="dialog"
				aria-modal="true"
				:aria-label="isEdit ? 'Sửa giai đoạn' : 'Thêm giai đoạn'"
				data-testid="phase-form"
				@submit.prevent="onSubmit"
			>
				<div class="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">{{ isEdit ? 'Sửa giai đoạn' : 'Thêm giai đoạn' }}</h2>
					<button type="button" class="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Đóng" @click="guard.requestClose()">
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>
				<div class="space-y-4 px-5 py-4">
					<div>
						<label for="phase-name" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Tên giai đoạn <span class="text-red-500">*</span></label>
						<input
							id="phase-name"
							v-model="name"
							maxlength="100"
							placeholder="VD: Khảo sát, Phát triển, Nghiệm thu"
							class="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-800 dark:text-gray-100"
							:class="errors.name ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
							data-testid="phase-form-name"
						/>
						<p v-if="errors.name" class="mt-1 text-xs text-rose-600">{{ errors.name }}</p>
					</div>
					<div>
						<span class="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Thời gian</span>
						<UiDateRangePicker
							:from-date="startDate"
							:to-date="endDate"
							placeholder="Ngày bắt đầu – ngày kết thúc"
							@update:from-date="v => (startDate = v || '')"
							@update:to-date="v => (endDate = v || '')"
						/>
						<p v-if="errors.endDate" class="mt-1 text-xs text-rose-600">{{ errors.endDate }}</p>
						<p v-else-if="outsideProject" class="mt-1 text-xs text-amber-700 dark:text-amber-400">Giai đoạn nằm ngoài thời gian dự án.</p>
						<p v-else class="mt-1 text-xs text-gray-500">Qua ngày kết thúc mà còn việc chưa xong thì giai đoạn hiện Trễ hạn.</p>
					</div>
					<div>
						<label for="phase-weight" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Trọng số (%)</label>
						<input
							id="phase-weight"
							v-model="weight"
							type="text"
							inputmode="numeric"
							maxlength="3"
							:placeholder="weightLeft > 0 ? `Còn ${weightLeft}%` : '0'"
							class="mt-1 w-28 rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-800 dark:text-gray-100"
							:class="errors.weight ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
							data-testid="phase-form-weight"
						/>
						<p v-if="errors.weight" class="mt-1 text-xs text-rose-600">{{ errors.weight }}</p>
						<p v-else class="mt-1 text-xs text-gray-500">
							Phần giai đoạn này chiếm trong tiến độ dự án. Các giai đoạn khác đang chiếm {{ otherWeight }}%, nên còn
							{{ Math.max(weightLeft, 0) }}% để đủ 100%.
						</p>
					</div>
				</div>
				<div class="flex justify-end gap-3 border-t border-gray-200 px-5 py-4 dark:border-gray-700">
					<CommonAppButton variant="secondary" :disabled="isSubmitting" @click="guard.requestClose()">Huỷ</CommonAppButton>
					<CommonAppButton type="submit" :loading="isSubmitting" data-testid="phase-form-submit">{{ isEdit ? 'Lưu' : 'Thêm giai đoạn' }}</CommonAppButton>
				</div>
			</form>
		</div>
		<TaskDiscardConfirm :open="guard.asking.value" @keep="guard.keepEditing()" @discard="guard.discard()" />
	</Teleport>
</template>
