# MIS-V200-UI-FINAL-004

**UI_FINAL_READY · SAVE + STOP**

Mốc bắt đầu `f17d11f5fd46630c753bc36962b561abd78ef7fd`. [Phạm vi được duyệt trên Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7372406638)

| Mục | Kiểm tra |
| --- | --- |
| U01 | PASS · Hai bảng Mua/Bán nằm cạnh nhau ở Overview Auto và Single. Nội dung tỷ lệ giữ nguyên. Văn bản xuống dòng trong ô và tài liệu không tràn ngang ở 1536, 390, 320 và 414 px. |
| U02 | PASS · Tiêu đề xanh và trạng thái chiến lược bên trái lấy chế độ từ lượt Single đang theo dõi. Kiểm tra chuyển CES-B → CES-A → CES-B → CES-A qua lựa chọn lượt đã lưu. |
| U03 | PASS · Research Auto đặt hai mục mở rộng Đường vốn và Danh sách giao dịch trước OOS và hai nút theo dõi/sao chép. Single giữ bảng giao dịch và kiểm toán hiện có, dùng chung trình vẽ một biểu đồ từ kết quả của lượt hiện hành. Lượt thiếu dữ liệu hiển thị thông báo tương ứng. |

## Bằng chứng

- Các ảnh cắt trước/sau được chụp trên Chromium ở 1536×1000 và 390×844. Overview dùng lại cấu hình và dữ liệu mẫu REV2. Chi tiết Research dùng kết quả do bộ chạy V2 trả về từ bộ dữ liệu thị trường kiểm thử. Trong lượt Auto kiểm tra, kết quả gồm 122 điểm đường vốn và một giao dịch.
- Kiểm tra mở chi tiết bằng bàn phím, đóng hộp thoại chỉ báo giao dịch và khôi phục tiêu điểm, mở lại lượt Auto đã lưu, xuất ứng viên, theo dõi, xác nhận/hủy sao chép và mở cấu hình trong Single Test. Ảnh Single sau sửa chụp với bảng giao dịch đang mở và đã cuộn trong bảng tới cột chỉ báo.
- Đối chiếu byte với commit cha cho các tệp Engine, dữ liệu, biểu đồ, chiến lược, Nhật ký và service worker. Các thay đổi runtime thuộc phần trình bày Overview và Research.

CP05 chờ MIS QA độc lập và nghiệm thu riêng trên iPhone thật. CP06 HOLD. Staging V21 và Production V1.9.1 giữ nguyên.
