<script setup lang="ts">
	import { splitBareUrls } from '~/utils/task-linkify';

	/**
	 * Chữ thuần của một tin: giữ xuống dòng, link `http(s)://…` thành link bấm được mở tab mới (bridge mục 2.5).
	 *
	 * Không dùng `v-html`: chữ người dùng gõ đi qua nội suy của Vue, link dựng bằng thẻ `<a>` với `href` là đúng đoạn chữ
	 * đã nhận diện (luật nhận diện chung với mô tả việc, `splitBareUrls`).
	 */
	const props = defineProps<{
		text: string;
		/** Bong bóng nền màu thương hiệu: link màu trắng gạch chân thay vì màu thương hiệu. */
		onAccent?: boolean;
	}>();

	const parts = computed(() => splitBareUrls(props.text));
</script>

<template>
	<span class="whitespace-pre-wrap [overflow-wrap:anywhere]"
		><template v-for="(p, i) in parts" :key="i"
			><a
				v-if="p.href"
				:href="p.href"
				target="_blank"
				rel="noopener noreferrer"
				:class="[
					'underline underline-offset-2 hover:decoration-2',
					onAccent ? 'text-white' : 'text-[var(--color-accent)]',
				]"
				>{{ p.text }}</a
			><template v-else>{{ p.text }}</template></template
		></span
	>
</template>
