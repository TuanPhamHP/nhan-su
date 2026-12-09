/**
 * Link đính kèm của việc (bridge mục 4 "Link", 09/12/2026): giao diện chỉ gắn `href` cho link http(s), tên miền ghi nhỏ
 * cạnh tên link bỏ `www.`.
 */
import { describe, expect, it } from 'vitest';
import { linkHost, safeLinkHref } from '~/utils/tasks.utils';

describe('safeLinkHref', () => {
	it('nhận http, https', () => {
		expect(safeLinkHref('https://drive.google.com/drive/folders/abc')).toBe('https://drive.google.com/drive/folders/abc');
		expect(safeLinkHref('HTTP://example.com')).toBe('HTTP://example.com');
	});

	it('không gắn href cho link không phải http(s) hay trống', () => {
		expect(safeLinkHref('javascript:alert(1)')).toBeNull();
		expect(safeLinkHref(' javascript:alert(1)')).toBeNull();
		expect(safeLinkHref('data:text/html,<b>x</b>')).toBeNull();
		expect(safeLinkHref('drive.google.com/abc')).toBeNull();
		expect(safeLinkHref(null)).toBeNull();
		expect(safeLinkHref('')).toBeNull();
	});
});

describe('linkHost', () => {
	it('tên miền bỏ www.', () => {
		expect(linkHost('https://www.figma.com/file/abc')).toBe('figma.com');
		expect(linkHost('https://drive.google.com/x')).toBe('drive.google.com');
	});

	it('link không đọc được thì rỗng', () => {
		expect(linkHost('khong phai link')).toBe('');
		expect(linkHost(null)).toBe('');
	});
});
