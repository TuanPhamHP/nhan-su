<script setup lang="ts">
	import { useEscapeLayer } from '~/composables/useEscapeKey';
	import type { ChatConversationItem, ChatMuteOption, ChatSettingsBody } from '~/types/chat.types';
	import { isMuted } from '~/utils/chat.utils';

	/**
	 * Menu cài đặt riêng của một cuộc (lô 1B, bridge mục 2.9): Ghim hay Bỏ ghim cuộc, Tắt thông báo trong 1 giờ, 8 giờ, đến khi
	 * bật lại, hay Bật thông báo. Mở từ nút "…" hoặc chuột phải trên dòng danh sách, và từ nút Tắt thông báo ở khung thông
	 * tin (`only: 'mute'`). Hộp nổi neo theo vị trí nút, đặt ở `body` để không bị khung cuộn cắt.
	 */
	const props = defineProps<{
		conversation: Pick<ChatConversationItem, 'id' | 'pinnedAt' | 'mutedUntil'>;
		anchor: DOMRect;
		only?: 'mute';
	}>();

	const emit = defineEmits<{ close: []; settings: [body: ChatSettingsBody] }>();

	const MUTE_OPTIONS: { value: ChatMuteOption; label: string }[] = [
		{ value: '1h', label: 'Trong 1 giờ' },
		{ value: '8h', label: 'Trong 8 giờ' },
		{ value: 'forever', label: 'Đến khi bật lại' },
	];

	const panel = ref<HTMLElement | null>(null);
	const WIDTH = 220;
	const muted = computed(() => isMuted(props.conversation));

	const style = computed(() => {
		const r = props.anchor;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const height = props.only ? 160 : 210;
		const left = Math.max(8, Math.min(r.right - WIDTH, vw - WIDTH - 8));
		const below = r.bottom + 4;
		const top = below + height > vh - 8 ? Math.max(8, r.top - height - 4) : below;
		return { position: 'fixed', top: `${top}px`, left: `${left}px`, width: `${WIDTH}px`, zIndex: '72' } as Record<string, string>;
	});

	function pick(body: ChatSettingsBody): void {
		emit('settings', body);
		emit('close');
	}

	function onPointerDown(e: PointerEvent): void {
		if (panel.value && e.target instanceof Node && !panel.value.contains(e.target)) emit('close');
	}

	onMounted(() => setTimeout(() => document.addEventListener('pointerdown', onPointerDown, true), 0));
	onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true));
	useEscapeLayer(
		() => true,
		() => emit('close'),
	);
</script>

<template>
	<Teleport to="body">
		<div
			ref="panel"
			role="menu"
			aria-label="Cài đặt cuộc trò chuyện"
			data-chat-conversation-menu
			:style="style"
			class="overflow-hidden rounded-xl border border-gray-200 bg-white py-1 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-800"
		>
			<button
				v-if="!only"
				type="button"
				role="menuitem"
				class="flex w-full items-center gap-3 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
				data-chat-setting="pin"
				@click="pick({ pinned: !conversation.pinnedAt })"
			>
				<Icon :name="conversation.pinnedAt ? 'mdi:pin-off-outline' : 'mdi:pin-outline'" class="h-4 w-4 shrink-0" />
				{{ conversation.pinnedAt ? 'Bỏ ghim cuộc trò chuyện' : 'Ghim cuộc trò chuyện' }}
			</button>
			<template v-if="muted">
				<button
					type="button"
					role="menuitem"
					class="flex w-full items-center gap-3 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
					data-chat-setting="unmute"
					@click="pick({ mute: null })"
				>
					<Icon name="heroicons:bell" class="h-4 w-4 shrink-0" />
					Bật thông báo
				</button>
			</template>
			<template v-else>
				<p class="flex items-center gap-3 px-3 pt-2 pb-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
					<Icon name="heroicons:bell-slash" class="h-4 w-4 shrink-0" />
					Tắt thông báo
				</p>
				<button
					v-for="opt in MUTE_OPTIONS"
					:key="opt.value"
					type="button"
					role="menuitem"
					class="flex w-full items-center py-2 pr-3 pl-10 text-left text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700/50"
					:data-chat-setting="`mute-${opt.value}`"
					@click="pick({ mute: opt.value })"
				>
					{{ opt.label }}
				</button>
			</template>
		</div>
	</Teleport>
</template>
