<script setup lang="ts">
	import type { ChatTaskCard } from '~/types/chat.types';
	import { taskCardDueText, taskCardHref, taskCardOverdue, taskCardStatusLabel } from '~/utils/chat-task.utils';
	import { STATUS_TONE, TASK_BADGE, vnToday } from '~/utils/tasks.utils';

	/**
	 * Thẻ việc trong khung chat (lô 1C, bridge mục 2.11): số hiệu, tên, người làm, hạn (quá hạn tô đỏ), trạng thái tô màu theo
	 * nhóm như module Công việc. Bấm thì mở `/cong-viec/{code}`; quyền xem do trang đó tự kiểm. Việc đã bị xoá thì thẻ mờ, ghi
	 * "Việc đã bị xoá", không bấm được. Thẻ đổi ngay khi store nhận `message.updated` (việc đổi ở module Công việc).
	 *
	 * Giờ gửi thẻ "HH:mm" nằm ở chân thẻ (mục 23, chỗ chốt 49).
	 */
	const props = defineProps<{
		card: ChatTaskCard;
		mine: boolean;
		/** Giờ gửi thẻ, "HH:mm". */
		time?: string;
		/** Mốc ISO của tin, cho thuộc tính `datetime`. */
		at?: string;
	}>();

	const today = vnToday();
	const statusLabel = computed(() => taskCardStatusLabel(props.card));
	const overdue = computed(() => taskCardOverdue(props.card, today));
	const dueText = computed(() => taskCardDueText(props.card, today));
	const tone = computed(() => (props.card.status ? STATUS_TONE[props.card.status].badge : ''));
	const href = computed(() => taskCardHref(props.card));
</script>

<template>
	<div
		v-if="card.deleted"
		class="flex w-72 max-w-full min-w-0 flex-col gap-1 rounded-2xl border border-dashed border-gray-300 bg-white/60 px-3 py-2.5 text-gray-500 dark:border-gray-600 dark:bg-gray-800/50 dark:text-gray-400"
		data-chat-task-card
		:data-task-code="card.code"
		data-task-deleted="true"
	>
		<span class="flex items-center gap-1.5 text-[11px] font-medium">
			<Icon name="heroicons:clipboard-document-list" class="h-4 w-4 shrink-0" />
			<span class="tabular-nums">{{ card.code }}</span>
		</span>
		<span class="line-clamp-2 break-words text-sm line-through">{{ card.title }}</span>
		<span class="flex items-center gap-2 text-xs">
			<span class="italic">Việc đã bị xoá</span>
			<time v-if="time" :datetime="at" class="ml-auto text-[10px] tabular-nums" data-chat-time>{{ time }}</time>
		</span>
	</div>
	<NuxtLink
		v-else
		:to="href"
		:class="[
			'group/task flex w-72 max-w-full min-w-0 flex-col gap-1.5 rounded-2xl border border-l-4 border-gray-200 border-l-[var(--color-accent)] bg-white px-3 py-2.5 text-left shadow-sm transition hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] dark:border-gray-700 dark:border-l-[var(--color-accent)] dark:bg-gray-800',
			mine ? 'rounded-br-md' : 'rounded-tl-md',
		]"
		:title="`Mở việc ${card.code}`"
		:aria-label="`Việc ${card.code}: ${card.title}. ${statusLabel}. Mở chi tiết việc`"
		data-chat-task-card
		:data-task-code="card.code"
		:data-task-status="card.status ?? undefined"
	>
		<span class="flex min-w-0 items-center gap-2">
			<Icon name="heroicons:clipboard-document-check" class="h-4 w-4 shrink-0 text-[var(--color-accent)]" />
			<span class="truncate text-xs font-semibold tabular-nums text-gray-500 dark:text-gray-400">{{ card.code }}</span>
			<span v-if="statusLabel" :class="[TASK_BADGE, tone, 'ml-auto h-5 max-w-[55%] truncate px-1.5 text-[11px]']" data-chat-task-status>
				{{ statusLabel }}
			</span>
		</span>
		<span class="line-clamp-3 break-words text-sm font-semibold text-gray-900 group-hover/task:text-[var(--color-accent)] dark:text-gray-50">
			{{ card.title }}
		</span>
		<span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-600 dark:text-gray-300">
			<span v-if="card.assignee" class="flex min-w-0 items-center gap-1" data-chat-task-assignee>
				<Icon name="heroicons:user" class="h-3.5 w-3.5 shrink-0 text-gray-400" />
				<span class="sr-only">Người làm:</span>
				<span class="truncate">{{ card.assignee.fullName }}</span>
			</span>
			<span
				:class="['flex items-center gap-1 whitespace-nowrap', overdue ? 'font-semibold text-rose-600 dark:text-rose-400' : '']"
				:data-overdue="overdue ? 'true' : undefined"
				data-chat-task-due
			>
				<Icon name="heroicons:calendar" :class="['h-3.5 w-3.5 shrink-0', overdue ? '' : 'text-gray-400']" />
				<span class="sr-only">Hạn:</span>
				{{ dueText }}
			</span>
			<time
				v-if="time"
				:datetime="at"
				class="ml-auto text-[10px] font-normal text-gray-400 tabular-nums dark:text-gray-500"
				data-chat-time
				>{{ time }}</time
			>
		</span>
	</NuxtLink>
</template>
