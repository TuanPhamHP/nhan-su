/** Màn từ mốc `md` của Tailwind (768px) trở lên mới có cửa sổ chat nổi (thiết kế `20-chat.md` mục 22, chỗ chốt 39). */
export const CHAT_DOCK_MIN_WIDTH = 768;

/** Trang Nhắn tin hoặc trang con của nó (`/nhan-tin/:id`). */
export function isChatPath(path: string): boolean {
	return path === '/nhan-tin' || path.startsWith('/nhan-tin/');
}

/**
 * Chỗ hiện tại có dùng cửa sổ chat nổi được không (chỗ chốt 38, 39). Ở màn Nhắn tin, hay màn hẹp dưới 768px, cửa sổ không
 * hiện và bấm một dòng ở khung nhắn nhanh là chuyển `/nhan-tin/:id`. Theo cả khi đổi cỡ cửa sổ trình duyệt hay xoay máy.
 *
 * Trước khi gắn vào trang `wide` là `false`, nên phía máy chủ và lúc vừa dựng không vẽ cửa sổ.
 */
export function useChatDockPlace() {
	const route = useRoute();
	const wide = ref(false);
	let mq: MediaQueryList | null = null;
	const update = () => {
		wide.value = !!mq?.matches;
	};
	onMounted(() => {
		mq = window.matchMedia(`(min-width: ${CHAT_DOCK_MIN_WIDTH}px)`);
		update();
		mq.addEventListener('change', update);
	});
	onBeforeUnmount(() => mq?.removeEventListener('change', update));

	const onChatPage = computed(() => isChatPath(route.path));
	const canDock = computed(() => wide.value && !onChatPage.value);
	return { wide, onChatPage, canDock };
}
