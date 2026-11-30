# DoAn4 – Địa chỉ Việt Nam và phí ship

## Chính sách
- Tổng giá trị tiền sản phẩm **trên 499.000đ**: miễn phí vận chuyển.
- Tổng giá trị tiền sản phẩm **bằng hoặc dưới 499.000đ**: phí vận chuyển 30.000đ/đơn.
- Backend tự lấy giá từ MySQL, tính `subtotal`, `shipping_fee`, `total`. COD và QR VietQR đều dùng `total`.
- Các đơn lịch sử giữ nguyên tổng tiền, có `shipping_fee=0` theo migration.

## Cập nhật
1. Sao lưu database `doan4_shop_v2` trong HeidiSQL.
2. Chạy duy nhất một lần `backend/sql/upgrade_shipping.sql` trên MySQL. Nếu lệnh báo trùng cột, kiểm tra schema trước khi chạy lại.
3. Giữ nguyên file `backend/.env` của máy bạn. Mở VS Code trong thư mục `DoAn4_fullstack`.
4. Backend: `cd backend`, `npm.cmd install`, `npm.cmd run dev`.
5. Terminal thứ hai tại thư mục gốc: `npm.cmd install`, `npm.cmd run dev`.
6. Mở trang thanh toán, chọn tỉnh/thành, phường/xã, nhập số nhà/đường.

## API
- `GET /api/locations/provinces`
- `GET /api/locations/provinces/:code/wards`
- `GET /api/shipping/policy`
- `POST /api/orders` nhận thêm `provinceCode` và `wardCode`.

Danh mục tỉnh và phường/xã lấy từ https://provinces.open-api.vn/api/v2/ (dữ liệu sau sáp nhập tháng 7/2025). Backend cache 24 giờ; dịch vụ cần có Internet để tải địa chỉ lần đầu. Nếu dịch vụ địa chỉ ngưng hoạt động, việc chọn/tạo đơn mới sẽ bị ảnh hưởng. Khi dùng thương mại nên lưu danh mục địa phương về máy chủ của mình làm dữ liệu dự phòng.

## Lưu ý
- Chưa tích hợp API vận chuyển thực tế hoặc tạo vận đơn; đây là biểu phí cố định do cửa hàng đặt ra.
- Địa chỉ nhận hàng được lưu dạng text bao gồm số nhà, phường/xã, tỉnh/thành.
- Không công khai `.env`, mật khẩu admin, hoặc khóa JWT.
