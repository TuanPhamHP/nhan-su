<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import { useTasksService } from '~/services/tasks.service';
	import type { TaskAttachment } from '~/types/tasks.types';
	import { TASK_LINK_MAX, TASK_LINK_TITLE_MAX, taskErrorInfo } from '~/utils/tasks.utils';

	/**
	 * Ô thêm link (bridge mục 4 "Link", 09/12/2026): dán link (bắt buộc) và tên hiển thị (không bắt buộc, để trống thì máy
	 * chủ lấy tên miền), Enter để thêm.
	 * Dùng ở khu File & link của việc và ở ô bình luận. Máy chủ tự hiểu link thiếu giao thức là https và từ chối link không
	 * phải http(s), có tên đăng nhập, mật khẩu; câu lỗi của máy chủ hiện ngay dưới ô link.
	 */
	const props = withDefaults(
		defineProps<{
			taskId: number;
			/** Ô bình luận: chữ nút ngắn hơn. */
			inComment?: boolean;
			/** Nằm trong tab "Thêm link" của khu File & link: chuyển tab là xong, không cần nút Huỷ. */
			cancelable?: boolean;
			/** Tự đặt con trỏ vào ô link khi hiện ra (mở từ nút); trong tab thì không, để phím mũi tên vẫn ở thanh tab. */
			autofocus?: boolean;
		}>(),
		{ inComment: false, cancelable: true, autofocus: true },
	);
	const emit = defineEmits<{ added: [attachment: TaskAttachment]; cancel: [] }>();

	const service = useTasksService();

	const schema = toTypedSchema(
		z.object({
			url: z
				.string({ required_error: 'Dán link vào đây' })
				.trim()
				.min(1, 'Dán link vào đây')
				.max(TASK_LINK_MAX, `Link dài quá ${TASK_LINK_MAX.toLocaleString('vi-VN')} ký tự`),
			title: z.string().trim().max(TASK_LINK_TITLE_MAX, `Tên tối đa ${TASK_LINK_TITLE_MAX} ký tự`).optional(),
		}),
	);
	const { defineField, errors, handleSubmit, resetForm, setFieldError } = useForm({
		validationSchema: schema,
		initialValues: { url: '', title: '' },
	});
	const [url] = defineField('url');
	const [title] = defineField('title');
	const saving = ref(false);
	const urlRef = ref<HTMLInputElement | null>(null);
	/** Khung chi tiết và ô bình luận có thể cùng mở ô này. */
	const errorId = useId();

	onMounted(() => {
		if (props.autofocus) urlRef.value?.focus();
	});

	/** Esc đóng ô khi nó có nút Huỷ; trong tab thì để Esc đi tiếp (VD đóng khung chi tiết). */
	function onEsc(e: KeyboardEvent) {
		if (!props.cancelable) return;
		e.stopPropagation();
		emit('cancel');
	}

	const submit = handleSubmit(async values => {
		saving.value = true;
		try {
			const a = await service.addLink(props.taskId, { url: values.url, title: values.title || undefined });
			resetForm({ values: { url: '', title: '' } });
			emit('added', a);
		} catch (err) {
			setFieldError('url', taskErrorInfo(err, 'Chưa thêm được link.').message);
			urlRef.value?.focus();
		} finally {
			saving.value = false;
		}
	});

	const INPUT =
		'block w-full min-w-0 rounded-md border bg-white px-2.5 py-1.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 dark:bg-gray-800 dark:text-gray-100';
</script>

<template>
	<form class="space-y-2" data-testid="task-link-form" novalidate @submit.prevent="submit" @keydown.esc="onEsc">
		<div>
			<input
				ref="urlRef"
				v-model="url"
				type="url"
				inputmode="url"
				autocomplete="off"
				:maxlength="TASK_LINK_MAX"
				placeholder="Dán link, VD drive.google.com/…"
				aria-label="Link"
				:aria-invalid="!!errors.url"
				:aria-describedby="errors.url ? errorId : undefined"
				:class="[INPUT, errors.url ? 'border-rose-400' : 'border-gray-200 dark:border-gray-700']"
				data-testid="task-link-url"
			/>
			<p v-if="errors.url" :id="errorId" class="mt-1 text-xs text-rose-600 dark:text-rose-400" role="alert" data-testid="task-link-error">
				{{ errors.url }}
			</p>
		</div>
		<input
			v-model="title"
			type="text"
			autocomplete="off"
			:maxlength="TASK_LINK_TITLE_MAX"
			placeholder="Tên hiển thị, để trống thì lấy tên miền"
			aria-label="Tên hiển thị của link"
			:class="[INPUT, errors.title ? 'border-rose-400' : 'border-gray-200 dark:border-gray-700']"
			data-testid="task-link-title"
		/>
		<p v-if="errors.title" class="text-xs text-rose-600 dark:text-rose-400">{{ errors.title }}</p>
		<div class="flex justify-end gap-2">
			<CommonAppButton v-if="cancelable" type="button" size="sm" variant="secondary" @click="emit('cancel')">Huỷ</CommonAppButton>
			<CommonAppButton type="submit" size="sm" :loading="saving" data-testid="task-link-submit">{{ inComment ? 'Gắn link' : 'Thêm link' }}</CommonAppButton>
		</div>
	</form>
</template>
