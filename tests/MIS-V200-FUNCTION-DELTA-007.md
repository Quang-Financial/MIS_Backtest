# MIS-V200-FUNCTION-DELTA-007

**BLOCKED + SAVE + STOP**

Mốc `b33e7bdc69647d42d9b9679513a52754e86ebe10`. [Phạm vi chủ dự án duyệt](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7375988053)

| Gate | Kết quả |
| --- | --- |
| F01 | **BLOCKED_POLICY cho Backtest lịch sử có Fear.** Chẩn đoán đã đạt kiểm thử trên Single và Auto. Bộ chạy tiếp tục chặn khi thiếu bằng chứng đúng thời điểm, kể cả khi trọng số Fear bằng 0 mà chỉ báo và Hard Filter tham chiếu vẫn bật. |
| F03 | **PASS.** Hai màn dùng lại đúng nút và hộp thoại Mua/Bán hiện có. Auto lấy chế độ của bản nháp chung, đồng nhất bộ quy tắc với Single. Đã kiểm tra mở bằng bàn phím PC và chạm tại 390 px, dữ liệu hợp lệ và không hợp lệ, lưu, tải lại và hủy. |

## F01

- Ca BTC/CES-A 01/06/2022–01/03/2024 có 640 nến trong khoảng và 391 tuần làm nóng. Single tải đủ 637/637 giá trị Fear ngày, nhưng xác minh được 0/91 tuần. Auto trong mẫu đến 01/01/2023 tải đủ 210/210 ngày và xác minh được 0/30 tuần. Thông báo phân biệt giá trị ngày đã tải với bằng chứng tại thời điểm xác nhận, giữ nguyên bản nháp và khóa lưu kết quả không đủ điều kiện.
- Lượt đối chứng chủ động tắt Fear và Hard Filter tham chiếu hoàn tất bằng cùng dữ liệu nến. Lượt bật Fear với snapshot ghim mô phỏng nguồn quan sát đúng thời điểm cũng hoàn tất. Bộ thử xây thời điểm từ đồng hồ mô phỏng của nguồn kiểm thử. Dữ liệu mô phỏng chỉ xác minh đường đọc, kiểm hash và tính toán của snapshot ghim.
- Đường đọc snapshot có sẵn yêu cầu đúng tài sản và ngày kết thúc rồi kiểm lại SHA-256. Không có snapshot đúng thời điểm của khoảng lỗi trong hồ sơ thử hoặc dữ liệu repo đã kiểm tra. Hồ sơ iPhone của chủ dự án chưa được kiểm tra. Nhánh `e341d00` đã được đọc để đối chiếu. Phần bổ sung của nhánh đó lưu quan sát đúng kỳ khi phát sinh, nên không cung cấp bằng chứng lịch sử cho các tuần đã qua trong ca này. [Đường khôi phục snapshot](https://github.com/Quang-Financial/MIS_Backtest/blob/b33e7bdc69647d42d9b9679513a52754e86ebe10/ces_optimizer_data.js#L262) · [Nhánh đối chiếu](https://github.com/Quang-Financial/MIS_Backtest/commit/e341d002cf9a1fdfefe83ed977503e7895bb470a)
- Dùng một snapshot đã ghim hoặc khoảng có bằng chứng đúng thời điểm sẽ giữ nguyên ý nghĩa của phép Backtest. Tắt Fear và Hard Filter tham chiếu là lựa chọn có chủ ý và thay đổi chiến lược. Nếu cần dùng chuỗi hồi cứu cho cùng khoảng mà thiếu bằng chứng, chế độ đó cần quyết định chính sách riêng và nhãn phân biệt rõ nguồn hồi cứu với bằng chứng đúng thời điểm.

## F03

- Cờ ẩn được gỡ sau khi nút Mua/Bán chuyển vào đúng vùng cài đặt của Single hoặc Auto. Kiểm thử nhận diện thêm sai lệch chế độ của Auto khi tải mới. Auto nay lấy chế độ từ bản nháp đã chọn qua đường đọc hiện có.
- Hai viewport lưu CES-B với tỷ lệ Mua 35/30/35, tỷ lệ TP 27/40 và trailing 18 sau khi chỉnh từ cả hai màn. Ca thử từ chối tổng vốn Mua sai, tổng tỷ lệ Bán vượt 100% và trailing vượt giới hạn. Hủy giữ dữ liệu cũ. CES-A và quy tắc tài sản khác giữ nguyên. Hai kết quả đã lưu dùng cùng bộ quy tắc CES-B.

Kiểm thử Node tập trung đạt 10/10. Chỉ ba tệp runtime thay đổi. Đối chiếu byte Engine, mô-đun dữ liệu, xác thực quy tắc, F02, Overview, Nhật ký và service worker đạt. CP06 HOLD. Staging V21 và Production V1.9.1 giữ nguyên. Nghiệm thu trên iPhone thật vẫn là bước riêng.
