-- Chạy MỘT LẦN trên doan4_shop_v2; SAO LƯU database trước khi chạy.
USE doan4_shop_v2;
-- API cũ chỉ cho phép COD; mở rộng enum theo cùng định dạng backend
ALTER TABLE orders MODIFY COLUMN method ENUM('COD','bank_transfer') NOT NULL DEFAULT 'COD';
-- Bảng payments đã tồn tại từ 01_schema_shop_v2.sql.
-- Nếu dùng phiên bản schema khác, kiểm tra bảng payments trước khi chạy ứng dụng.
SHOW COLUMNS FROM orders LIKE 'method';
SHOW TABLES LIKE 'payments';
