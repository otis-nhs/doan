-- Sao lưu trước khi chạy. Chạy MỘT lần trên doan4_shop_v2.
USE doan4_shop_v2;
ALTER TABLE orders
 ADD COLUMN subtotal DECIMAL(14,0) NOT NULL DEFAULT 0,
 ADD COLUMN shipping_fee DECIMAL(14,0) NOT NULL DEFAULT 0;
-- Giữ đúng số tiền lịch sử, không áp lại chính sách mới cho đơn đã đặt.
UPDATE orders SET subtotal=total, shipping_fee=0 WHERE subtotal=0;
