<script setup lang="ts">
	import { mentionSegments } from '~/utils/chat-mention.utils';
	import { splitBareUrls } from '~/utils/task-linkify';

	/**
	 * Chữ thuần của một tin: giữ xuống dòng, link `http(s)://…` thành link bấm được mở tab mới (bridge mục 2.5), token nhắc
	 * tên `@[Tên](id)` hiện thành `@Tên` tô màu; tên của chính người đang xem có nền nổi (lô 1B).
	 *
	 * Không dùng `v-html`: chữ người dùng gõ đi qua nội suy của Vue, link dựng bằng thẻ `<a>` với `href` là đúng đoạn chữ
	 * đã nhận diện (luật nhận diện chung với mô tả việc, `splitBareUrls`).
	 *
	 * Tin của mình (`mine`) nằm trong bong bóng xanh nhạt (chủ dự án yêu cầu 25/12/2026, như Zalo): link xanh
	 * (`text-blue-600`, chế độ tối `text-blue-300`), tên được nhắc xanh đậm. Trước đó bong bóng nền màu thương hiệu, link
	 * trắng gạch chân nên khó đọc.
	 */
	const props = defineProps<{
		/** Nội dung còn token nhắc tên (`body` của máy chủ), hoặc chữ đã đổi sẵn. */
		text: string;
		/** Tin của mình: bong bóng xanh nhạt, link và tên được nhắc tô xanh. */
		mine?: boolean;
		/** Id người đang xem, để tô nổi tên của chính họ. */
		myId?: number | null;
	}>();

	type Part = { key: string; text: string; href?: string; mention?: { id: number } };

	const parts = computed<Part[]>(() => {
		const out: Part[] = [];
		mentionSegments(props.text).forEach((seg, i) => {
			if (seg.type === 'mention') {
				out.push({ key: `m${i}`, text: `@${seg.name}`, mention: { id: seg.id } });
				return;
			}
			splitBareUrls(seg.text).forEach((p, j) => out.push({ key: `t${i}-${j}`, text: p.text, href: p.href ?? undefined }));
		});
		return out;
	});

	function mentionClass(id: number): string {
		const me = props.myId != null && id === props.myId;
		if (props.mine && !me) return 'font-semibold text-blue-700 dark:text-blue-300';
		return me
			? 'rounded bg-amber-100 px-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
			: 'font-semibold text-[var(--color-accent)]';
	}
</script>

<template>
	<span class="whitespace-pre-wrap [overflow-wrap:anywhere]"
		><template v-for="p in parts" :key="p.key"
			><span v-if="p.mention" :class="mentionClass(p.mention.id)" data-chat-mention>{{ p.text }}</span
			><a
				v-else-if="p.href"
				:href="p.href"
				target="_blank"
				rel="noopener noreferrer"
				:class="[
					'underline underline-offset-2 hover:decoration-2',
					mine ? 'text-blue-600 dark:text-blue-300' : 'text-[var(--color-accent)]',
				]"
				>{{ p.text }}</a
			><template v-else>{{ p.text }}</template></template
		></span
	>
</template>
