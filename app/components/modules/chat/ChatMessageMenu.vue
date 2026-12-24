<script setup lang="ts">
	import { useEscapeLayer } from '~/composables/useEscapeKey';
	import { EMOJI_MAP } from '~/types/announcement.types';
	import type { ChatReactionKey } from '~/types/chat.types';
	import type { ChatMessageActions } from '~/utils/chat-permissions.utils';
	import { CHAT_REACTION_KEYS } from '~/utils/chat.utils';

	/**
	 * Menu của một tin (lô 1B): hàng 5 cảm xúc của bảng tin, rồi Trả lời, Giao việc từ tin này (lô 1C), Sao chép, Sửa, Thu hồi,
	 * Ghim hay Bỏ ghim tuỳ quyền (`messageActions`, `canAssignFromMessage`). Máy tính: hộp nhỏ cạnh tin. Màn hẹp: tấm trượt từ đáy lên, bấm nền tối để đóng. Khung cuộc chỉ vẽ một
	 * menu cho cả khung.
	 */
	export type ChatMessageAction = 'reply' | 'assign' | 'copy' | 'edit' | 'recall' | 'pin' | 'unpin';

	const props = defineProps<{
		anchor: DOMRect;
		/** `react`: chỉ hàng cảm xúc (nút mặt cười khi rê chuột). */
		mode: 'menu' | 'react';
		actions: ChatMessageActions;
		myReaction: ChatReactionKey | null;
		/** Màn hẹp: tấm trượt từ đáy. */
		sheet: boolean;
		/** Lô 1C: mục "Giao việc từ tin này" (công ty có module Công việc, tin chữ, cuộc còn ghi được). */
		canAssign?: boolean;
	}>();

	const emit = defineEmits<{
		close: [];
		react: [key: ChatReactionKey | null];
		action: [action: ChatMessageAction];
	}>();

	const panel = ref<HTMLElement | null>(null);
	const MENU_W = 232;

	const items = computed(() => {
		if (props.mode === 'react') return [];
		const a = props.actions;
		const list: { action: ChatMessageAction; label: string; icon: string; danger?: boolean }[] = [];
		if (a.reply) list.push({ action: 'reply', label: 'Trả lời', icon: 'heroicons:arrow-uturn-left' });
		if (props.canAssign) list.push({ action: 'assign', label: 'Giao việc từ tin này', icon: 'heroicons:clipboard-document-check' });
		if (a.copy) list.push({ action: 'copy', label: 'Sao chép', icon: 'heroicons:document-duplicate' });
		if (a.pin) list.push({ action: 'pin', label: 'Ghim', icon: 'mdi:pin-outline' });
		if (a.unpin) list.push({ action: 'unpin', label: 'Bỏ ghim', icon: 'mdi:pin-off-outline' });
		if (a.edit) list.push({ action: 'edit', label: 'Sửa', icon: 'heroicons:pencil-square' });
		if (a.recall) list.push({ action: 'recall', label: 'Thu hồi', icon: 'heroicons:arrow-uturn-down', danger: true });
		return list;
	});

	const style = computed<Record<string, string>>(() => {
		if (props.sheet) return {};
		const r = props.anchor;
		const vw = typeof window === 'undefined' ? 1024 : window.innerWidth;
		const vh = typeof window === 'undefined' ? 768 : window.innerHeight;
		const height = 56 + items.value.length * 38;
		const left = Math.max(8, Math.min(r.left + r.width / 2 - MENU_W / 2, vw - MENU_W - 8));
		const above = r.top - height - 8;
		const top = above >= 8 ? above : Math.min(r.bottom + 8, vh - height - 8);
		return { position: 'fixed', top: `${Math.max(8, top)}px`, left: `${left}px`, width: `${MENU_W}px`, zIndex: '70' };
	});

	function pick(key: ChatReactionKey): void {
		emit('react', props.myReaction === key ? null : key);
	}

	function onPointerDown(e: PointerEvent): void {
		if (panel.value && e.target instanceof Node && !panel.value.contains(e.target)) emit('close');
	}

	function onScroll(e: Event): void {
		if (panel.value && e.target instanceof Node && panel.value.contains(e.target)) return;
		emit('close');
	}

	onMounted(() => {
		// Gắn sau lượt bấm đã mở menu, kẻo chính lượt đó đóng luôn.
		setTimeout(() => {
			document.addEventListener('pointerdown', onPointerDown, true);
			if (!props.sheet) window.addEventListener('scroll', onScroll, true);
		}, 0);
		window.addEventListener('resize', close);
	});
	onBeforeUnmount(() => {
		document.removeEventListener('pointerdown', onPointerDown, true);
		window.removeEventListener('scroll', onScroll, true);
		window.removeEventListener('resize', close);
	});

	function close(): void {
		emit('close');
	}

	useEscapeLayer(
		() => true,
		() => emit('close'),
	);
</script>

<template>
	<Teleport to="body">
		<div v-if="sheet" class="fixed inset-0 z-[70] bg-black/40" aria-hidden="true" />
		<div
			ref="panel"
			role="menu"
			aria-label="Thao tác với tin nhắn"
			data-chat-menu
			:style="style"
			:class="[
				'overflow-hidden border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800',
				sheet ? 'fixed inset-x-0 bottom-0 z-[71] rounded-t-2xl pb-[env(safe-area-inset-bottom)]' : 'rounded-2xl',
			]"
		>
			<div v-if="sheet" class="mx-auto mt-2 h-1 w-10 rounded-full bg-gray-300 dark:bg-gray-600" />
			<div
				v-if="actions.react"
				:class="['flex items-center justify-between gap-1 px-3', sheet ? 'py-3' : 'py-2', items.length ? 'border-b border-gray-100 dark:border-gray-700' : '']"
				data-chat-reaction-picker
			>
				<button
					v-for="key in CHAT_REACTION_KEYS"
					:key="key"
					type="button"
					role="menuitemradio"
					:aria-checked="myReaction === key"
					:title="EMOJI_MAP[key].label"
					:aria-label="EMOJI_MAP[key].label"
					:data-chat-react="key"
					:class="[
						'flex items-center justify-center rounded-full p-1 transition-transform hover:-translate-y-0.5 hover:scale-110',
						sheet ? 'h-11 w-11' : 'h-9 w-9',
						myReaction === key ? 'bg-[var(--color-nav-hover-bg)] ring-2 ring-[var(--color-accent)] dark:bg-gray-700' : '',
					]"
					@click="pick(key)"
				>
					<img :src="EMOJI_MAP[key].src" :alt="EMOJI_MAP[key].label" class="h-full w-full select-none" draggable="false" />
				</button>
			</div>
			<div v-if="items.length" class="py-1">
				<button
					v-for="item in items"
					:key="item.action"
					type="button"
					role="menuitem"
					:data-chat-action="item.action"
					:class="[
						'flex w-full items-center gap-3 px-4 text-left text-sm transition',
						sheet ? 'py-3' : 'py-2',
						item.danger
							? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20'
							: 'text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50',
					]"
					@click="emit('action', item.action)"
				>
					<Icon :name="item.icon" class="h-4 w-4 shrink-0" />
					{{ item.label }}
				</button>
			</div>
		</div>
	</Teleport>
</template>
