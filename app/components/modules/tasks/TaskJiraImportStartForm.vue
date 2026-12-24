<script setup lang="ts">
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import { useTaskJiraImportsService } from '~/services/task-jira-imports.service';
	import type { TaskJiraImport } from '~/types/tasks.types';
	import { taskErrorInfo } from '~/utils/tasks.utils';
	import { ATLASSIAN_API_TOKEN_PAGE, JIRA_EMAIL_MAX, JIRA_TOKEN_MAX, JIRA_URL_MAX } from '~/utils/tasks-jira-import.utils';

	/**
	 * Bước 1 của "Nhập từ Jira" (bridge mục 35.1): dán link project, email và mã API của tài khoản Atlassian.
	 *
	 * Mã API chỉ đi trong đúng một request `POST /v1/task-jira-imports`: không ghi vào localStorage, sessionStorage, store,
	 * đường dẫn hay console. Gửi xong (thành công hay lỗi) thì xoá khỏi ô và ẩn chữ, muốn thử lại phải dán lại.
	 */
	const props = defineProps<{
		disabled?: boolean;
		/**
		 * Link điền sẵn khi nhập lại (lượt lỗi, đã huỷ, hay dự án đã xoá để nhập lại); email và mã API luôn để trống. Chỉ đọc
		 * lúc dựng form: trang đổi `key` để dựng lại khi cần điền link khác.
		 */
		initialUrl?: string;
	}>();
	const emit = defineEmits<{ started: [item: TaskJiraImport] }>();

	const service = useTaskJiraImportsService();
	const toast = useToast();

	const schema = toTypedSchema(
		z.object({
			url: z
				.string({ required_error: 'Dán link project trên Jira' })
				.trim()
				.min(1, 'Dán link project trên Jira')
				.max(JIRA_URL_MAX, `Link tối đa ${JIRA_URL_MAX} ký tự`),
			email: z
				.string({ required_error: 'Nhập email tài khoản Atlassian' })
				.trim()
				.min(1, 'Nhập email tài khoản Atlassian')
				.max(JIRA_EMAIL_MAX, `Email tối đa ${JIRA_EMAIL_MAX} ký tự`)
				.email('Email chưa đúng dạng'),
			token: z
				.string({ required_error: 'Dán mã API' })
				.min(1, 'Dán mã API')
				.max(JIRA_TOKEN_MAX, `Mã API tối đa ${JIRA_TOKEN_MAX} ký tự`),
		}),
	);

	const { defineField, errors, handleSubmit, isSubmitting, setFieldError, setFieldValue } = useForm({
		validationSchema: schema,
		initialValues: { url: props.initialUrl ?? '', email: '', token: '' },
	});
	const [url] = defineField('url');
	const [email] = defineField('email');
	const [token] = defineField('token');

	// Nhập lại (link đã điền sẵn): đưa con trỏ vào ô email, chỉ còn dán email và mã API.
	onMounted(() => {
		if (props.initialUrl) nextTick(() => document.getElementById('jira-email')?.focus());
	});

	const showToken = ref(false);
	/** Đã gửi ít nhất một lần: nhắc vì sao ô mã API trống. */
	const tokenCleared = ref(false);

	/** Xoá mã API khỏi ô (không kiểm lại ô, để không hiện lỗi "Dán mã API" ngay sau khi gửi). */
	function clearToken() {
		setFieldValue('token', '', false);
		showToken.value = false;
		tokenCleared.value = true;
	}

	const onSubmit = handleSubmit(async v => {
		try {
			const item = await service.start({ url: v.url.trim(), email: v.email.trim(), token: v.token });
			clearToken();
			emit('started', item);
		} catch (err) {
			clearToken();
			const info = taskErrorInfo(err, 'Chưa bắt đầu nhập được.');
			if (info.code === 'JIRA_URL_INVALID') setFieldError('url', info.message);
			else toast.error(info.message);
		}
	});

	const inputClass = (hasError: boolean) => [
		'mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500',
		hasError ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600',
	];
</script>

<template>
	<form
		class="space-y-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5 dark:border-gray-700 dark:bg-gray-900"
		autocomplete="off"
		data-testid="jira-start-form"
		novalidate
		@submit.prevent="onSubmit"
	>
		<div>
			<h2 class="text-base font-semibold text-gray-900 dark:text-white">Dán link project trên Jira</h2>
			<p class="mt-0.5 text-sm text-gray-600 dark:text-gray-300">
				Hệ thống chỉ đọc từ Jira, không sửa gì trên đó. Mỗi project nhập được một lần.
			</p>
		</div>

		<div>
			<label for="jira-url" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Link project <span class="text-red-500">*</span></label>
			<input
				id="jira-url"
				v-model="url"
				type="url"
				inputmode="url"
				:maxlength="JIRA_URL_MAX"
				placeholder="https://tencongty.atlassian.net/jira/software/projects/ABC/boards/1"
				:disabled="disabled || isSubmitting"
				:class="inputClass(!!errors.url)"
				data-testid="jira-start-url"
			/>
			<p v-if="errors.url" class="mt-1 text-xs text-rose-600 dark:text-rose-400" data-testid="jira-start-url-error">{{ errors.url }}</p>
			<p v-else class="mt-1 text-xs text-gray-500 dark:text-gray-400">Mở project trên Jira rồi chép link trên thanh địa chỉ.</p>
		</div>

		<div>
			<label for="jira-email" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Email tài khoản Atlassian <span class="text-red-500">*</span></label>
			<input
				id="jira-email"
				v-model="email"
				type="email"
				inputmode="email"
				autocomplete="off"
				:maxlength="JIRA_EMAIL_MAX"
				placeholder="ban@congty.vn"
				:disabled="disabled || isSubmitting"
				:class="inputClass(!!errors.email)"
				data-testid="jira-start-email"
			/>
			<p v-if="errors.email" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ errors.email }}</p>
			<p v-else class="mt-1 text-xs text-gray-500 dark:text-gray-400">Tài khoản này phải xem được project trên Jira.</p>
		</div>

		<div>
			<label for="jira-token" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Mã API <span class="text-red-500">*</span></label>
			<div class="relative">
				<input
					id="jira-token"
					v-model="token"
					:type="showToken ? 'text' : 'password'"
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					data-1p-ignore
					data-lpignore="true"
					data-bwignore
					:maxlength="JIRA_TOKEN_MAX"
					:disabled="disabled || isSubmitting"
					:class="[inputClass(!!errors.token), 'pr-11']"
					data-testid="jira-start-token"
				/>
				<button
					type="button"
					class="absolute inset-y-0 right-0 mt-1 flex w-10 items-center justify-center rounded-r-lg text-gray-400 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:text-gray-200"
					:aria-label="showToken ? 'Ẩn mã API' : 'Hiện mã API'"
					:aria-pressed="showToken"
					data-testid="jira-start-token-toggle"
					@click="showToken = !showToken"
				>
					<Icon :name="showToken ? 'heroicons:eye-slash' : 'heroicons:eye'" class="h-5 w-5" />
				</button>
			</div>
			<p v-if="errors.token" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ errors.token }}</p>
			<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
				Tạo mã API ở
				<a :href="ATLASSIAN_API_TOKEN_PAGE" target="_blank" rel="noopener noreferrer" class="font-medium text-brand-700 underline dark:text-brand-300">trang Bảo mật của tài khoản Atlassian</a>
				rồi chép vào đây. Mã chỉ dùng cho lần đọc này, hệ thống không lưu lại.
			</p>
			<p v-if="tokenCleared && !token" class="mt-1 text-xs text-amber-700 dark:text-amber-300" data-testid="jira-start-token-cleared">
				Mã API đã được xoá khỏi ô sau khi gửi. Muốn thử lại thì bạn dán lại mã.
			</p>
		</div>

		<div class="flex justify-end">
			<CommonAppButton type="submit" :loading="isSubmitting" :disabled="props.disabled" data-testid="jira-start-submit">
				<Icon name="heroicons:arrow-down-tray" class="h-4 w-4" />Đọc dữ liệu từ Jira
			</CommonAppButton>
		</div>
	</form>
</template>
