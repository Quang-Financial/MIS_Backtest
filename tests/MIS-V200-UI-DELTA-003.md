# MIS-V200-UI-DELTA-003

**UI_DELTA_READY · SAVE + STOP**

Tiếp tục CP05 từ `9b3ce7685b0fbdbce31229bfb6d44e64692c366b` theo [lệnh tại Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7371622068).

| Hạng mục | Kết quả đối chiếu |
| --- | --- |
| D01 · Research | PASS · Chiến lược và Ngưỡng CES cùng hàng. Các dòng Hard Filter và chỉ báo có điều kiện, thao tác riêng và tổng trọng số. Hộp chi tiết dùng dải tiêu đề theo thứ hạng, bốn KPI và hai nút toàn chiều rộng. Đã đối chiếu nút và nhãn nguồn A01. |
| D02 · Modal | PASS · RSI theo thứ tự Loại/Khung, Chu kỳ/Điều kiện, Ngưỡng/Trọng số. Hộp thoại giữa màn hình, rộng tối đa 420 px. Các điều khiển hiện có cho những loại chỉ báo khác tiếp tục dùng cùng trình kiểm tra. |
| D03 · Overview Auto | PASS · Cột Chọn và Top tách riêng, một cấu hình được chọn theo ID. Tiêu đề ghi 15/25 cấu hình hợp lệ trong bộ thử. Mobile đưa thẻ nguồn lên đầu, giới hạn bảng 255 px và giữ tiêu đề khi cuộn. Dải xanh hiển thị lượt đang theo dõi. |
| D04 · Overview Single | PASS · Dải xanh dương, bốn KPI, trạng thái theo dõi riêng và nút Mở Research toàn chiều rộng. Mobile 390 px có bốn KPI một hàng, ở 320 px có hai hàng. Điểm thiếu dữ liệu có nền trung tính. |
| D05 · Nhật ký | PASS · Mặc định đóng ngay sau nút lưu. Mỗi lượt mở ra với thông tin, bốn ô KPI, bộ chọn và cụm thao tác tự xuống hàng. Có nhãn và bảo vệ xóa lượt đang theo dõi. |

## Đối chiếu và kiểm thử

- Bộ ảnh gốc REV2 có SHA-256 `f9d93eedd23275a3112ce0aba2b733bba01fa40f66dabcd54004be88feac3c27`. HTML tham chiếu có SHA-256 `ecc475283109fa447d58cb1bfcf0cc4b17bdb109ff18fcaaf656b82093a19d33`.
- Các bộ ảnh `before` và `after` dùng cùng dữ liệu thử lấy từ HTML REV2, với Auto Top 1 theo ROI/CES-A và Single CES-B, bốn chỉ báo, hai Hard Filter và hai lượt lưu. Thư mục `equivalent-rev2` thể hiện cùng trạng thái thiếu điểm xác nhận/Live để đối chiếu bố cục. Mã kiểm thử nạp dữ liệu vào cùng API lưu và đọc của ứng dụng. Bản HTML và 10 ảnh được duyệt giữ nguyên. Overview chạy logic dữ liệu thật của bộ thử nên hiển thị RISK ALERT khi thiếu Fear & Greed tại mốc xác nhận. Mẫu REV2 dùng thông báo WAIT cố định.
- Giữ cách hiển thị thời điểm và định dạng số của ứng dụng, biểu đồ và thông báo dữ liệu thật, trường và chức năng kế thừa, nội dung A01. Dấu cảnh báo bản mẫu, thời điểm mô phỏng và biểu đồ giữ chỗ thuộc HTML thiết kế.
- Kiểm thử bố cục Chromium ở 1536, 390, 320 và 414 px. Bộ ảnh chính dùng 1536×1000 và 390×844, có ảnh cắt theo D01–D05 và ảnh nguồn Top 3 bổ sung.
- Kiểm thử Node đạt 46/46. Kiểm thử Chromium hồi quy đạt cho A01, trường chỉ báo và legacy, lựa chọn Overview và thao tác Nhật ký. Đối chiếu byte các đường dẫn được bảo vệ gồm Engine, dữ liệu, biểu đồ và service worker theo mốc `9b3ce76`.

CP06 HOLD. Staging V21 tiếp tục là bản hiện hành. MIS QA độc lập và nghiệm thu trên iPhone thật là các bước sau checkpoint.
