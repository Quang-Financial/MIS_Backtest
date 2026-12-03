# MIS-V200-VISUAL-REVIEW-001 — Cài đặt Research

Baseline Staging V20, commit `98cab80ca788c996374dfebd1e1c416ab82fedd5`. [VISUAL LOCK bổ sung](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7362518458)

- Hard Filter và Bộ chỉ báo CES có tiêu đề, nút Thêm và các hàng riêng. Checkbox, điều kiện và thao tác Sửa/Xóa giữ vị trí ổn định. CES hiển thị tỷ phần chuẩn hóa. Khi tắt, tỷ phần bằng 0 và trọng số gốc được giữ.
- RSI, MFI, Fear & Greed và các chỉ báo so sánh dùng cách diễn giải theo đúng tham số. Legacy nhận dạng theo ID. Hiển thị nội suy, điểm hai đầu và ngưỡng đạt riêng với điểm. ID legacy ngoài bảng được báo rõ và chặn mở trình sửa.
- Cả hai trình sửa dùng hộp thoại kiểu modal. Hủy, nút đóng hoặc bấm/chạm ngoài hủy bản nháp. Lỗi nhập liệu giữ hộp mở. Áp dụng hợp lệ ghi bản cấu hình dùng chung theo tài sản, không ghi Nhật ký.
- Nhóm Mua/Bán, Dữ liệu/Chi phí và Phạm vi tối ưu mở theo yêu cầu. Hai luồng dùng chung bản nháp, bảng kết quả đã lưu tiếp tục dùng cấu hình của lượt chạy.

Kiểm thử Chromium 1536 px và cấu hình giả lập iPhone 13 xác nhận hiển thị legacy thiếu nhãn, MFI, chuẩn hóa trọng số, Hard Filter độc lập, Hủy và đóng ngoài, khôi phục focus, mở lại, xác thực đầu vào và chia sẻ bản nháp. Chrome mobile mô phỏng, chưa thử trên thiết bị iPhone thật. Các mô-đun Engine, công thức chỉ báo, Sell/DCA, BUY và Data Hub giữ nguyên từng byte so với V20.
