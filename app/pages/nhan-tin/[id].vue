<script setup lang="ts">
	import ChatConversationPane from '~/components/modules/chat/ChatConversationPane.vue';

	/**
	 * `/nhan-tin/:id`: một cuộc trò chuyện. Cùng một `key` cho mọi id nên chuyển cuộc không dựng lại khung (ô soạn, vị
	 * trí cuộn), khung tự tải cuộc mới theo `conversationId`.
	 *
	 * `?seq=` (link "Xem tin nhắn gốc" ở ô Nguồn của việc giao từ Nhắn tin, 25/12/2026): mở cuộc rồi nhảy tới đúng tin đó, tô
	 * sáng như khi bấm tin ghim; xong thì bỏ `seq` khỏi địa chỉ, để tải lại trang hay quay lại không nhảy lần nữa.
	 */
	definePageMeta({ title: 'Nhắn tin', key: 'nhan-tin-conversation' });

	const route = useRoute();
	const router = useRouter();

	const conversationId = computed(() => {
		const raw = (route.params as { id?: string | string[] }).id;
		return Number(Array.isArray(raw) ? raw[0] : raw);
	});

	const focusSeq = computed(() => {
		const raw = route.query.seq;
		const n = Number(Array.isArray(raw) ? raw[0] : raw);
		return Number.isInteger(n) && n > 0 ? n : null;
	});

	function onFocused(): void {
		const { seq: _seq, ...rest } = route.query;
		void router.replace({ query: rest });
	}
</script>

<template>
	<ChatConversationPane
		v-if="Number.isInteger(conversationId) && conversationId > 0"
		:conversation-id="conversationId"
		:focus-seq="focusSeq"
		@back="router.push('/nhan-tin')"
		@focused="onFocused"
	/>
	<div v-else class="flex flex-1 items-center justify-center text-sm text-gray-500">Không tìm thấy cuộc trò chuyện.</div>
</template>
