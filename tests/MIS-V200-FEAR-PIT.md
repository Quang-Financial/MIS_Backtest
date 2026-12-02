# MIS V2.0.0 — Fear & Greed point-in-time

Bản thử nghiệm dữ liệu trên baseline Staging V17, commit `51af40f`. Overview và Research lưu các quan sát Alternative.me thực sự nhận trong tuần UTC vào IndexedDB riêng trên thiết bị. Lưu thời điểm quan sát sớm nhất cho từng cặp ngày và giá trị, giữ xung đột để bộ tính tiếp tục trả thiếu dữ liệu khi nguồn bất nhất. Đọc lại bằng chứng đã lưu khi mạng lỗi. Dữ liệu tải sau cutoff không được dùng để lấp các tuần đã qua. Các lượt lưu cũ giữ snapshot hiện hữu.

46/46 kiểm thử Node đạt. Chromium 1536 và 390 px kiểm tra Research, nhật ký và đồng bộ Overview. Kiểm thử riêng xác nhận bản ghi tải sau cutoff không đủ điều kiện, lịch sử quan sát giữ qua reload khi offline, bản sao được gộp và dữ liệu xung đột vẫn bị chặn. Ca thời gian dùng giá trị thật từ fixture Alternative.me và đồng hồ trình duyệt kiểm thử, không tạo quan sát lịch sử trong ứng dụng.

Backtest Core, bộ tính chỉ báo, CES, BUY, Sell/DCA và Data Hub khớp byte với baseline. Bản thử nghiệm không thêm lịch nền hoặc nguồn dữ liệu trả phí. Trình duyệt chỉ tạo bằng chứng khi luồng cập nhật đang dùng tải được dữ liệu trước cutoff. Tính khả dụng của một tuần phụ thuộc vào đủ 7 quan sát hợp lệ trên thiết bị.

Triển khai VISUAL LOCK và bộ ảnh sau triển khai chưa hoàn tất. Không triển khai branch dữ liệu này lên Sites.
