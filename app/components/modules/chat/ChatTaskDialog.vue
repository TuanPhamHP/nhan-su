<script setup lang="ts">
	import { storeToRefs } from 'pinia';
	import { useForm } from 'vee-validate';
	import { toTypedSchema } from '@vee-validate/zod';
	import * as z from 'zod';
	import EmployeePicker from '~/components/modules/general-request/EmployeePicker.vue';
	import { useTasksService } from '~/services/tasks.service';
	import { useAuthStore } from '~/stores/auth';
	import { useChatStore } from '~/stores/chat';
	import { useDirectoryStore } from '~/stores/directory';
	import type { ChatMember, ChatMessage, ChatMessageView } from '~/types/chat.types';
	import type { TaskProject } from '~/types/tasks.types';
	import { newClientMessageId } from '~/utils/chat.utils';
	import {
		CHAT_TASK_DESCRIPTION_MAX,
		CHAT_TASK_TITLE_MAX,
		assigneeCandidates,
		taskCardHref,
		taskDescriptionFromMessage,
	} from '~/utils/chat-task.utils';
	import { taskPickablePeople } from '~/utils/people-picker';
	import { quickDueOptions, taskErrorInfo, vnToday } from '~/utils/tasks.utils';

	/**
	 * Form Giao việc trong chat (lô 1C, bridge mục 2.11): tên việc, người làm, hạn, dự án tuỳ chọn, mô tả ngắn. Gọn hơn cửa sổ
	 * Tạo việc của module Công việc vì đang ở giữa cuộc trò chuyện; việc tạo ra vẫn là việc thật ở module đó, người làm nhận
	 * thông báo giao việc như thường.
	 *
	 * - Người làm: thành viên cuộc lên trước, chọn được cả đồng nghiệp ngoài cuộc. Trò chuyện riêng thì chọn sẵn người kia.
	 * - "Giao việc từ tin này" (`source`): mô tả điền sẵn bằng chữ của tin (token nhắc tên thành `@Tên`, giữ link, cắt 2000 ký
	 *   tự), tên việc để trống và con trỏ đặt sẵn ở đó (chủ dự án yêu cầu 25/12/2026); thẻ trả lời đúng tin đó.
	 * - `clientMessageId` sinh một lần khi mở form, gửi lại (mất mạng) dùng đúng mã đó nên máy chủ không tạo việc thứ hai.
	 * - Lỗi của máy chủ (người làm đã nghỉ, dự án mình không còn là thành viên…) hiện nguyên câu, không có thẻ. Riêng
	 *   `CHAT_TASK_CARD_FAILED` là việc đã tạo: báo số hiệu, khoá nút Giao việc để không tạo lại.
	 */
	const props = defineProps<{
		conversationId: number;
		members: ChatMember[];
		myId: number | null;
		isDirect: boolean;
		/** Giao việc từ tin này (F-18). */
		source: ChatMessageView | null;
	}>();

	const emit = defineEmits<{ close: []; created: [message: ChatMessage] }>();

	const store = useChatStore();
	const authStore = useAuthStore();
	const directory = useDirectoryStore();
	const { employees, departments } = storeToRefs(directory);
	const toast = useToast();
	const today = vnToday();
	const dueOptions = quickDueOptions(today);
	const clientMessageId = newClientMessageId();

	const projects = ref<TaskProject[]>([]);
	const projectsLoading = ref(true);
	onMounted(async () => {
		directory.load().catch(() => toast.error('Chưa tải được danh sách nhân viên.'));
		try {
			const res = await useTasksService().listProjects({ status: 'ACTIVE', limit: 100 });
			// Như cửa sổ Tạo việc: chỉ dự án mình là Quản lý hoặc Thành viên (Người xem không tạo được việc), ADMIN thì mọi dự án.
			const admin = authStore.user?.role === 'ADMIN';
			projects.value = res.data.filter(p => admin || p.myRole === 'MANAGER' || p.myRole === 'MEMBER');
		} catch {
			projects.value = [];
		} finally {
			projectsLoading.value = false;
		}
	});

	const people = computed(() =>
		assigneeCandidates(props.members, taskPickablePeople(employees.value, departments.value), props.myId),
	);

	const otherInDirect = computed(() => {
		if (!props.isDirect) return null;
		const other = props.members.find(m => m.employee.id !== props.myId);
		return other && other.employee.status !== 'INACTIVE' ? other.employee.id : null;
	});

	const schema = toTypedSchema(
		z.object({
			title: z
				.string({ required_error: 'Nhập tên việc' })
				.trim()
				.min(1, 'Nhập tên việc')
				.max(CHAT_TASK_TITLE_MAX, `Tên việc tối đa ${CHAT_TASK_TITLE_MAX} ký tự`),
			assigneeIds: z.array(z.number()).min(1, 'Chọn người làm'),
			dueDate: z.string().optional(),
			projectId: z.string(),
			description: z.string().max(CHAT_TASK_DESCRIPTION_MAX, `Mô tả tối đa ${CHAT_TASK_DESCRIPTION_MAX} ký tự`),
		}),
	);

	const { defineField, errors, handleSubmit, isSubmitting } = useForm({
		validationSchema: schema,
		initialValues: {
			title: '',
			assigneeIds: otherInDirect.value ? [otherInDirect.value] : [],
			dueDate: undefined as string | undefined,
			projectId: '',
			description: props.source ? taskDescriptionFromMessage(props.source.body) : '',
		},
	});
	const [title] = defineField('title');
	const [assigneeIds] = defineField('assigneeIds');
	const [dueDate] = defineField('dueDate');
	const [projectId] = defineField('projectId');
	const [description] = defineField('description');

	const projectOptions = computed(() => [
		{ value: '', label: 'Không thuộc dự án' },
		...projects.value.map(p => ({ value: String(p.id), label: `${p.code} · ${p.name}` })),
	]);

	const formError = ref<string | null>(null);
	/** Việc đã tạo mà chưa đăng được thẻ: số hiệu để mở ở module Công việc; nút Giao việc bị khoá. */
	const cardFailedCode = ref<string | null>(null);

	const onSubmit = handleSubmit(async v => {
		formError.value = null;
		try {
			const saved = await store.assignTask({
				clientMessageId,
				title: v.title.trim(),
				assigneeId: v.assigneeIds[0]!,
				...(v.dueDate ? { dueDate: v.dueDate } : {}),
				...(v.projectId ? { projectId: Number(v.projectId) } : {}),
				...(v.description.trim() ? { description: v.description.trim() } : {}),
				...(props.source ? { sourceMessageId: props.source.id } : {}),
			});
			if (!saved) {
				emit('close');
				return;
			}
			const card = saved.task;
			if (card) {
				const self = card.assignee?.id === props.myId;
				toast.success(self ? `Đã tạo việc ${card.code}` : `Đã giao ${card.code} cho ${card.assignee?.fullName ?? 'người làm'}`);
			}
			emit('created', saved);
		} catch (err) {
			const info = taskErrorInfo(err, 'Chưa giao được việc. Bạn thử lại sau.');
			if (info.code === 'CHAT_TASK_CARD_FAILED') {
				const code = typeof info.details.code === 'string' ? info.details.code : null;
				cardFailedCode.value = code ?? '';
				formError.value = info.message;
				return;
			}
			// Mất mạng: giữ nguyên mã gửi, bấm lại thì máy chủ trả đúng thẻ đã tạo (nếu lần trước đã tới nơi).
			formError.value = info.status == null ? 'Chưa giao được vì mạng gián đoạn. Bạn bấm Giao việc để thử lại.' : info.message;
		}
	});

	const panelRef = ref<HTMLElement | null>(null);
	// Mở form là gõ ngay tên việc (cả khi giao từ một tin: chữ của tin đã nằm ở mô tả).
	useFocusTrap(panelRef, () => panelRef.value?.querySelector<HTMLElement>('#chat-task-title'));
	useEscapeKey(
		() => emit('close'),
		() => !isSubmitting.value,
	);

	const titleLength = computed(() => Array.from(title.value ?? '').length);
</script>

<template>
	<Teleport to="body">
		<div
			class="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
			@click.self="!isSubmitting && emit('close')"
		>
			<form
				ref="panelRef"
				role="dialog"
				aria-modal="true"
				aria-label="Giao việc"
				class="flex max-h-[calc(100dvh-1rem)] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-h-[calc(100dvh-2rem)] sm:max-w-lg sm:rounded-2xl dark:bg-gray-900"
				data-chat-task-dialog
				@submit.prevent="onSubmit"
			>
				<div class="flex items-center justify-between px-5 pt-5">
					<h2 class="text-base font-semibold text-gray-900 dark:text-white">
						{{ source ? 'Giao việc từ tin này' : 'Giao việc' }}
					</h2>
					<button
						type="button"
						class="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800"
						aria-label="Đóng"
						:disabled="isSubmitting"
						@click="emit('close')"
					>
						<Icon name="heroicons:x-mark" class="h-5 w-5" />
					</button>
				</div>

				<div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<div
						v-if="source"
						class="flex items-start gap-2 rounded-xl border-l-4 border-[var(--color-accent)] bg-gray-100 px-3 py-1.5 text-xs dark:bg-gray-800"
						data-chat-task-source
					>
						<Icon name="heroicons:arrow-uturn-left" class="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
						<span class="min-w-0 flex-1">
							<span class="block truncate font-semibold text-gray-700 dark:text-gray-200">{{ source.sender?.fullName }}</span>
							<span class="line-clamp-2 text-gray-500 dark:text-gray-400">{{ source.preview }}</span>
						</span>
					</div>

					<div>
						<label for="chat-task-title" class="block text-sm font-medium text-gray-700 dark:text-gray-300">
							Tên việc <span class="text-red-500">*</span>
						</label>
						<input
							id="chat-task-title"
							v-model="title"
							type="text"
							autocomplete="off"
							class="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm dark:bg-gray-800 dark:text-gray-100"
							:class="errors.title ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
							placeholder="Ví dụ: Sửa lỗi đăng nhập"
							data-chat-task-title
						/>
						<p v-if="errors.title" class="mt-1 text-xs text-rose-600">{{ errors.title }}</p>
						<p v-else-if="titleLength > CHAT_TASK_TITLE_MAX - 30" class="mt-1 text-xs text-gray-500">
							{{ titleLength }}/{{ CHAT_TASK_TITLE_MAX }} ký tự
						</p>
					</div>

					<div data-chat-task-assignee>
						<EmployeePicker
							v-model="assigneeIds"
							:people="people"
							single
							label="Người làm *"
							placeholder="Gõ tên để tìm người làm"
							:error="errors.assigneeIds"
							hint="Người trong cuộc này hiện trước, bạn chọn được cả đồng nghiệp khác."
						/>
					</div>

					<div data-chat-task-due>
						<UiDatePicker v-model="dueDate" label="Hạn" :error="errors.dueDate" warn-far-year />
						<div class="mt-1.5 flex flex-wrap gap-1.5">
							<button
								v-for="o in dueOptions"
								:key="o.label"
								type="button"
								class="rounded-md border px-2 py-0.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
								:class="
									dueDate === o.value
										? 'border-brand-500 text-brand-700 dark:text-brand-300'
										: 'border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
								"
								@click="dueDate = dueDate === o.value ? undefined : o.value"
							>
								{{ o.label }}
							</button>
						</div>
					</div>

					<div data-chat-task-project>
						<UiSelect
							:model-value="projectId"
							label="Dự án"
							:options="projectOptions"
							:disabled="projectsLoading"
							searchable
							hint="Bỏ trống thì là việc lẻ, không thuộc dự án nào."
							@update:model-value="v => (projectId = v == null ? '' : String(v))"
						/>
					</div>

					<div>
						<label for="chat-task-desc" class="block text-sm font-medium text-gray-700 dark:text-gray-300">Mô tả ngắn</label>
						<textarea
							id="chat-task-desc"
							v-model="description"
							rows="3"
							class="mt-1 w-full resize-y rounded-lg border bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm dark:bg-gray-800 dark:text-gray-100"
							:class="errors.description ? 'border-rose-500' : 'border-gray-300 dark:border-gray-600'"
							placeholder="Việc cần làm, kết quả mong đợi"
							data-chat-task-description
						/>
						<p v-if="errors.description" class="mt-1 text-xs text-rose-600">{{ errors.description }}</p>
					</div>

					<div
						v-if="formError"
						class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300"
						role="alert"
						data-chat-task-error
					>
						{{ formError }}
						<NuxtLink
							v-if="cardFailedCode"
							:to="taskCardHref({ code: cardFailedCode })"
							class="mt-1 block font-semibold text-rose-800 underline dark:text-rose-200"
						>
							Mở việc {{ cardFailedCode }}
						</NuxtLink>
					</div>
				</div>

				<div class="flex flex-col-reverse gap-2 border-t border-gray-100 px-5 py-3 sm:flex-row sm:justify-end dark:border-gray-800">
					<CommonAppButton variant="ghost" :disabled="isSubmitting" @click="emit('close')">
						{{ cardFailedCode !== null ? 'Đóng' : 'Huỷ' }}
					</CommonAppButton>
					<CommonAppButton
						v-if="cardFailedCode === null"
						type="submit"
						:loading="isSubmitting"
						data-chat-task-submit
					>
						Giao việc
					</CommonAppButton>
				</div>
			</form>
		</div>
	</Teleport>
</template>
