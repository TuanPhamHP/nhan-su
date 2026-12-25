/** Từ bề rộng này thanh bên nằm cố định cạnh nội dung, thu gọn thì còn cột icon; hẹp hơn thì là lớp phủ trượt ra. */
const DESKTOP_MIN_WIDTH = 1024;

export function useSidebar() {
	const isOpen = useState('sidebar-open', () => false);
	/**
	 * Thanh bên đang mở hay thu ngay trước khi vào trang tự thu gọn (màn Nhắn tin), để rời trang thì trả lại đúng như cũ.
	 * `null`: không có trang nào đang thu.
	 */
	const openBeforePage = useState<boolean | null>('sidebar-open-before-page', () => null);

	function toggle() {
		isOpen.value = !isOpen.value;
	}

	function open() {
		isOpen.value = true;
	}

	function close() {
		isOpen.value = false;
	}

	/**
	 * Layout gọi mỗi khi đổi trang, với `collapse` lấy từ `definePageMeta({ collapseSidebar: true })` (chủ dự án yêu cầu
	 * 25/12/2026). Máy tính: vào trang đó thì nhớ trạng thái đang có rồi thu về cột icon; rời trang thì trả lại (đang mở thì
	 * mở lại, đang thu thì giữ thu). Chuyển giữa các trang con của cùng trang (`/nhan-tin` sang `/nhan-tin/:id`) không đổi
	 * gì. Điện thoại, máy tính bảng thanh bên là lớp phủ, đã tự đóng khi chuyển trang, nên giữ như cũ.
	 */
	function followPage(collapse: boolean) {
		if (collapse) {
			if (window.innerWidth < DESKTOP_MIN_WIDTH) return;
			if (openBeforePage.value === null) openBeforePage.value = isOpen.value;
			isOpen.value = false;
			return;
		}
		if (openBeforePage.value === null) return;
		if (window.innerWidth >= DESKTOP_MIN_WIDTH) isOpen.value = openBeforePage.value;
		openBeforePage.value = null;
	}

	return { isOpen: readonly(isOpen), toggle, open, close, followPage };
}
