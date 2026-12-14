/**
 * Câu "Khoảng thời gian" trên form tạo đơn nghỉ, dựng theo `form` của loại phép (hotfix 14/12/2026).
 *
 * Điều đáng kiểm là form không còn tự đếm ngày và không rẽ nhánh theo mã loại phép: loại có
 * `countsDays` lấy đúng `totalDays` của preview, kể cả khi người gửi có ca thứ Bảy, Chủ nhật, và
 * khoảng không có ngày nào có ca thì nói thẳng ra chứ không hiện số 0 trơ trọi. Loại có ô số phút
 * thì hiện số phút đã nhập.
 */
import { describe, expect, it } from 'vitest';
import { leaveDurationText } from '~/utils/leave.utils';
import type { LeaveMinutesField } from '~/types/leave.types';

const COUNTS_DAYS = { countsDays: true, minutes: null };
const LATE_MINUTES: LeaveMinutesField = { field: 'lateMinutes', label: 'Số phút đi muộn', min: 1, max: 120 };
const BY_MINUTES = { countsDays: false, minutes: LATE_MINUTES };

describe('leaveDurationText — loại tính ngày nghỉ', () => {
	it('lấy đúng số ngày của preview, không tự đếm', () => {
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: 2 })).toBe('2 ngày nghỉ (tính theo ca)');
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: 7 })).toBe('7 ngày nghỉ (tính theo ca)');
	});

	it('khoảng không có ngày nào có ca thì nói rõ vì sao bằng không', () => {
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: 0 })).toBe(
			'0 ngày: khoảng này không có ngày nào bạn có ca',
		);
	});

	it('đang chờ máy chủ tính thì báo đang tính', () => {
		expect(leaveDurationText({ form: COUNTS_DAYS, previewLoading: true, totalDays: null })).toBe('Đang tính số ngày…');
		// Số cũ không được hiện lại trong lúc đang tính lại cho khoảng ngày mới.
		expect(leaveDurationText({ form: COUNTS_DAYS, previewLoading: true, totalDays: 3 })).toBe('Đang tính số ngày…');
	});

	it('chưa có preview hoặc preview lỗi thì không hiện gì', () => {
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: null })).toBeNull();
		expect(leaveDurationText({ form: COUNTS_DAYS })).toBeNull();
	});

	it('số lẻ của máy chủ giữ nguyên, kể cả nửa ngày', () => {
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: 1.5 })).toBe('1.5 ngày nghỉ (tính theo ca)');
		expect(leaveDurationText({ form: COUNTS_DAYS, totalDays: 0.5 })).toBe('0.5 ngày nghỉ (tính theo ca)');
	});
});

describe('leaveDurationText — loại nhập số phút, loại không tính ngày', () => {
	it('hiện số phút đã nhập', () => {
		expect(leaveDurationText({ form: BY_MINUTES, minutes: 30 })).toBe('30 phút');
		expect(leaveDurationText({ form: BY_MINUTES, minutes: 45 })).toBe('45 phút');
	});

	it('chưa nhập số phút thì chưa hiện gì', () => {
		expect(leaveDurationText({ form: BY_MINUTES })).toBeNull();
		expect(leaveDurationText({ form: BY_MINUTES, minutes: 0 })).toBeNull();
	});

	it('loại không tính ngày và không có ô phút thì không hiện số ngày', () => {
		expect(leaveDurationText({ form: { countsDays: false, minutes: null }, totalDays: 4 })).toBeNull();
	});

	it('chưa chọn loại phép thì không hiện gì', () => {
		expect(leaveDurationText({ form: null })).toBeNull();
		expect(leaveDurationText({ form: undefined, totalDays: 5 })).toBeNull();
	});
});
