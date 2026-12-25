<script setup lang="ts">
	import ChatPersonRow from '~/components/modules/chat/ChatPersonRow.vue';
	import type { ChatPeopleGroup } from '~/utils/chat-people.utils';
	import { chatPeopleCount } from '~/utils/chat-people.utils';

	/**
	 * Mục "Đồng nghiệp" của Nhắn tin, chia theo phòng ban (thiết kế `20-chat.md` mục 22, chỗ chốt 42, 44): nằm dưới danh
	 * sách cuộc ở màn Nhắn tin và dưới "Gần đây" ở khung nhắn nhanh. Danh bạ dựng sẵn ở `chatPeopleGroups`, component chỉ
	 * vẽ, kèm ba trạng thái đang tải, tải lỗi (nút Thử lại) và tìm không ra.
	 *
	 * `collapsible` (màn Nhắn tin, chủ dự án yêu cầu 25/12/2026): tiêu đề thành nút có mũi tên và số người, bấm thì báo
	 * `toggle`; nơi dùng quyết định đóng hay mở qua `open` (`chatPeopleOpen`). Đang gõ tìm thì nơi dùng luôn để mở, nên nút
	 * tạm khoá. Khung nhắn nhanh không truyền `collapsible`, mục luôn mở như cũ.
	 */
	const props = withDefaults(
		defineProps<{
			groups: ChatPeopleGroup[];
			loading: boolean;
			error: boolean;
			/** Chữ đang tìm: có chữ mà không ra ai thì báo "Không tìm thấy ai khớp.". */
			search: string;
			/** Người đang được mở cuộc (vòng xoay). */
			openingId: number | null;
			collapsible?: boolean;
			open?: boolean;
		}>(),
		{ collapsible: false, open: true },
	);

	const emit = defineEmits<{ select: [employeeId: number]; retry: []; toggle: [] }>();

	const count = computed(() => chatPeopleCount(props.groups));
	const empty = computed(() => count.value === 0);
	const searching = computed(() => !!props.search.trim());
	const expanded = computed(() => !props.collapsible || props.open);
</script>

<template>
	<section aria-label="Đồng nghiệp" data-chat-people :data-chat-people-open="expanded ? 'true' : 'false'">
		<h3 v-if="!collapsible" class="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
			Đồng nghiệp
		</h3>
		<h3 v-else class="px-2 pt-2">
			<button
				type="button"
				class="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:cursor-default disabled:opacity-100 disabled:hover:bg-transparent disabled:hover:text-gray-500 dark:text-gray-400 dark:hover:bg-gray-700/60 dark:hover:text-gray-200 dark:disabled:hover:text-gray-400"
				:aria-expanded="expanded"
				:disabled="searching"
				:title="searching ? 'Đang tìm nên hiện mọi người khớp' : expanded ? 'Thu gọn mục Đồng nghiệp' : 'Mở mục Đồng nghiệp'"
				data-chat-people-toggle
				@click="emit('toggle')"
			>
				<Icon
					name="heroicons:chevron-right-20-solid"
					:class="['h-4 w-4 shrink-0 transition-transform', expanded ? 'rotate-90' : '']"
					aria-hidden="true"
				/>
				<span>Đồng nghiệp</span>
				<span
					v-if="!loading || !empty"
					class="rounded-full bg-gray-100 px-1.5 py-px text-[10px] font-semibold tracking-normal text-gray-600 dark:bg-gray-700 dark:text-gray-300"
					:aria-label="`${count} người`"
					data-chat-people-count
				>
					{{ count }}
				</span>
			</button>
		</h3>

		<template v-if="expanded">
			<div v-if="loading && empty" class="flex items-center gap-2 px-4 py-3 text-sm text-gray-400" data-chat-people-loading>
				<Icon name="heroicons:arrow-path" class="h-4 w-4 animate-spin" />
				Đang tải…
			</div>
			<div v-else-if="error && empty" class="flex items-center justify-between gap-3 px-4 py-3" data-chat-people-error>
				<p class="text-sm text-gray-600 dark:text-gray-300">Chưa tải được danh bạ.</p>
				<CommonAppButton size="sm" variant="outline" @click="emit('retry')">Thử lại</CommonAppButton>
			</div>
			<p v-else-if="empty" class="px-4 py-3 text-sm text-gray-500 dark:text-gray-400" data-chat-people-empty>
				{{ searching ? 'Không tìm thấy ai khớp.' : 'Chưa có đồng nghiệp nào khác.' }}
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
		</template>
	</section>
</template>
