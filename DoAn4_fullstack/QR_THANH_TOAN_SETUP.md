# DoAn4: QR chuyển khoản VietQR

## 1. SQL
Sao lưu `doan4_shop_v2`. Trong HeidiSQL mở `backend/sql/upgrade_bank_transfer.sql`, chạy F9 MỘT LẦN. Không chạy lại `01_schema_shop_v2.sql` nếu đã có dữ liệu.

## 2. Cấu hình backend
Mở `backend/.env` (không phải `.env.example`), thêm:

```env
BANK_BIN=MA_BIN_NGAN_HANG_6_CHU_SO
BANK_ACCOUNT_NO=SO_TAI_KHOAN_NHAN_TIEN
BANK_ACCOUNT_NAME=TEN_CHU_TAI_KHOAN_KHONG_DAU
```

Các trường khác như `JWT_SECRET`, `DB_NAME=doan4_shop_v2`, `FRONTEND_ORIGIN` giữ nguyên. Không đưa `.env` lên git.

*BANK_BIN* là mã BIN của ngân hàng (6 chữ số). Tham khảo danh sách ngân hàng trên VietQR. KHÔNG dùng ví dụ số tài khoản giả để nhận tiền.

## 3. Khởi động
Backend: `cd backend`, `npm.cmd install`, `npm.cmd run dev`.
Frontend: mở Terminal thứ hai tại thư mục gốc, `npm.cmd install`, `npm.cmd run dev`.

## 4. Luồng sử dụng
1. Khách chọn hàng và chọn **Chuyển khoản ngân hàng bằng mã QR VietQR**.
2. Backend tính tổng tiền từ database, tạo đơn và dòng `payments` với `status='pending'` sau đó trả QR theo mã đơn.
3. Khách quét QR, xác nhận số tiền, STK và nội dung trước khi chuyển tiền.
4. Admin thực tế kiểm tra sao kê và chỉ sau đó nhấn **Xác nhận đã nhận tiền** tại trang quản lý đơn. Người mua không thể tự đánh dấu đã thanh toán.
5. Khách có thể mở lại QR ở **Lịch sử mua hàng** khi đơn chưa xác nhận thanh toán.

**Quan trọng:** Đây là QR chuyển khoản thủ công, KHÔNG phải cổng thanh toán tự động; hệ thống không biết được tiền đã đến tài khoản nếu không có đối soát thủ công hoặc tích hợp API/webhook ngân hàng riêng. Nếu chuyển khoản không thành công hoặc tiền không tới, liên hệ cửa hàng để xác minh.

VietQR Quick Link: https://www.vietqr.io/qr-dong
