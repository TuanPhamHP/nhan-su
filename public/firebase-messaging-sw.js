// firebase-messaging-sw.js
// FCM Service Worker — chỉ khởi tạo Firebase Messaging và xử lý click vào notification.
//
// Lưu ý: KHÔNG cài onBackgroundMessage handler. Server gửi cả `notification` field
// nên Firebase tự render notification ở background — gắn thêm onBackgroundMessage sẽ
// tạo ra noti trùng lặp. Xem docs/backend/bridges/fcm-notifications.md mục 3.
//
// SETUP: Firebase config bên dưới là client config (public), an toàn để commit.

importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

const firebaseConfig = {
	apiKey: 'AIzaSyAUzbzRnn253hdZFtpiY_lNLsOyxUZ-JFE',
	authDomain: 'sth-hrm-dev.firebaseapp.com',
	projectId: 'sth-hrm-dev',
	storageBucket: 'sth-hrm-dev.firebasestorage.app',
	messagingSenderId: '992587795574',
	appId: '1:992587795574:web:1ee7c2ed84e75e0eaee357',
};

// Push Nhắn tin (`category: 'CHAT'`, docs/backend/bridges/chat.md mục 4): bấm vào mở đúng cuộc `/nhan-tin/{refId}`,
// không mở /notifications (tin nhắn không có dòng thông báo).
//
// PHẢI đăng ký TRƯỚC `firebase.messaging()`: thư viện Firebase gắn listener `notificationclick` của nó khi khởi tạo,
// và với push do nó tự hiện (có `data.FCM_MSG`) thì nó gọi `stopImmediatePropagation()`, nên listener đăng ký sau không
// bao giờ chạy. Chỉ chặn tiếp với push CHAT; loại khác để nguyên đường cũ.
self.addEventListener('notificationclick', event => {
	const raw = event.notification.data || {};
	const data = (raw.FCM_MSG && raw.FCM_MSG.data) || raw;
	if (!data || data.category !== 'CHAT') return;
	const id = Number(data.refId);
	if (!Number.isInteger(id) || id <= 0) return;
	event.stopImmediatePropagation();
	event.notification.close();
	const targetUrl = `/nhan-tin/${id}`;

	event.waitUntil(
		clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
			for (const client of clientList) {
				if ('focus' in client) {
					// Tab đã mở: tab tự chuyển trang khi nhận tin này (plugins/fcm.client.ts).
					client.postMessage({ type: 'fcm-notification-click', data });
					return client.focus();
				}
			}
			return clients.openWindow(targetUrl);
		}),
	);
});

firebase.initializeApp(firebaseConfig);
firebase.messaging();

// Khi user click notification (background/killed) → focus tab hiện có hoặc mở /notifications.
// SW không biết role nên không tự navigate đến trang chi tiết — danh sách /notifications
// sẽ tự dùng resolveNotificationRoute() để đi đúng URL theo role khi user click item.
self.addEventListener('notificationclick', event => {
	event.notification.close();
	const targetUrl = '/notifications';

	event.waitUntil(
		clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
			for (const client of clientList) {
				if ('focus' in client) {
					client.postMessage({ type: 'fcm-notification-click', data: event.notification.data ?? {} });
					return client.focus();
				}
			}
			return clients.openWindow(targetUrl);
		}),
	);
});
