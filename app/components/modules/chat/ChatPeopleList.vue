<script setup lang="ts">
	import ChatPersonRow from '~/components/modules/chat/ChatPersonRow.vue';
	import type { ChatPeopleGroup } from '~/utils/chat-people.utils';
	import { chatPeopleCount } from '~/utils/chat-people.utils';

	/**
	 * Mục "Đồng nghiệp" của Nhắn tin, chia theo phòng ban (thiết kế `20-chat.md` mục 22, chỗ chốt 42, 44): nằm dưới danh
	 * sách cuộc ở màn Nhắn tin và dưới "Gần đây" ở khung nhắn nhanh. Danh bạ dựng sẵn ở `chatPeopleGroups`, component chỉ
	 * vẽ, kèm ba trạng thái đang tải, tải lỗi (nút Thử lại) và tìm không ra.
	 */
	const props = defineProps<{
		groups: ChatPeopleGroup[];
		loading: boolean;
		error: boolean;
		/** Chữ đang tìm: có chữ mà không ra ai thì báo "Không tìm thấy ai khớp.". */
		search: string;
		/** Người đang được mở cuộc (vòng xoay). */
		openingId: number | null;
	}>();

	const emit = defineEmits<{ select: [employeeId: number]; retry: [] }>();

	const empty = computed(() => chatPeopleCount(props.groups) === 0);
</script>

<template>
	<section aria-label="Đồng nghiệp" data-chat-people>
		<h3 class="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Đồng nghiệp</h3>

		<div v-if="loading && empty" class="flex items-center gap-2 px-4 py-3 text-sm text-gray-400" data-chat-people-loading>
			<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
			Đang tải…
		</div>
		<div v-else-if="error && empty" class="flex items-center justify-between gap-3 px-4 py-3" data-chat-people-error>
			<p class="text-sm text-gray-600 dark:text-gray-300">Chưa tải được danh bạ.</p>
			<CommonAppButton size="sm" variant="outline" @click="emit('retry')">Thử lại</CommonAppButton>
		</div>
		<p v-else-if="empty" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400" data-chat-people-empty>
			{{ search.trim() ? 'Không tìm thấy ai khớp.' : 'Chưa có đồng nghiệp nào khác.' }}
		</p>

		<template v-else>
			<div v-for="g in groups" :key="g.key" :data-chat-people-group="g.label">
				<p class="truncate px-4 pt-2 pb-0.5 text-xs font-medium text-gray-400 dark:text-gray-500">{{ g.label }}</p>
				<ChatPersonRow
					v-for="p in g.people"
					:key="p.id"
					:person="p"
					:busy="openingId === p.id"
					@click="emit('select', p.id)"
				/>
			</div>
		</template>
	</section>
</template>
