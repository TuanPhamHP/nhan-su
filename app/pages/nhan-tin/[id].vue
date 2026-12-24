<script setup lang="ts">
	import ChatConversationPane from '~/components/modules/chat/ChatConversationPane.vue';

	/**
	 * `/nhan-tin/:id`: một cuộc trò chuyện. Cùng một `key` cho mọi id nên chuyển cuộc không dựng lại khung (ô soạn, vị
	 * trí cuộn), khung tự tải cuộc mới theo `conversationId`.
	 */
	definePageMeta({ title: 'Nhắn tin', key: 'nhan-tin-conversation' });

	const route = useRoute();
	const router = useRouter();

	const conversationId = computed(() => {
		const raw = (route.params as { id?: string | string[] }).id;
		return Number(Array.isArray(raw) ? raw[0] : raw);
	});
</script>

<template>
	<ChatConversationPane
		v-if="Number.isInteger(conversationId) && conversationId > 0"
		:conversation-id="conversationId"
		@back="router.push('/nhan-tin')"
	/>
	<div v-else class="flex flex-1 items-center justify-center text-sm text-gray-500">Không tìm thấy cuộc trò chuyện.</div>
</template>
