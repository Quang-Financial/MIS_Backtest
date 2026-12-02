# MIS-V200-VISUAL-REVIEW-001 — VISUAL LOCK V1.0

Baseline `51af40f`, Staging V17. Kế thừa lớp Fear & Greed point-in-time tại `3a41ee7`. Chỉ đạo đã khóa ở [Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7350652340).

Bằng chứng Chromium tại 1536 px và 390 px. Luồng Research sử dụng OHLC đã ghi nhận và cấu hình RSI kiểm thử có dữ liệu đầy đủ. Trường hợp Fear thiếu dữ liệu được kiểm thử riêng bằng dữ liệu lịch sử thực. Ảnh không phải kết quả giao dịch thực tế.

| Mã | Bằng chứng |
| --- | --- |
| VIS-01 | Overview toàn màn hình và nguồn dữ liệu |
| VIS-02 | CES xác nhận, CES Live, readiness và Hard Filter |
| VIS-03 | Hai cột card chỉ báo, ô kỳ xác nhận và Live |
| VIS-04 | Research với cấu hình chung, kết quả và chi tiết |
| VIS-05 | Single Test với kết quả và trạng thái lưu |
| VIS-06 | Auto Research Top 20, mục tiêu hiển thị và Save |
| VIS-07 | Nhật ký mặc định đóng |
| VIS-08 | Nhật ký mở và thao tác theo từng lượt đã lưu |
| VIS-09 | Mở lại cấu hình Single Test đã lưu |
| VIS-10 | Đổi Top 2 trong bảng Overview, trong ca nguồn thị trường gián đoạn |
| VIS-11 | Biểu đồ và các điều khiển hiện có |
| VIS-12 | Bố cục Overview responsive |

## Kiểm thử

46/46 kiểm thử Node đạt. Chromium ở cả hai kích thước xác nhận Auto thử 25 cấu hình, giới hạn Overview Top 15, lưu bằng thao tác rõ ràng, bảo vệ lượt đang theo dõi, mở lại Single, chọn và khôi phục cấu hình. Ca Fear & Greed xác nhận từ chối dữ liệu tải sau cutoff, đọc lại ngoại tuyến, gộp bản sao và giữ trạng thái thiếu khi hai giá trị xung đột. 59 tệp runtime khớp với gói triển khai. Các tệp Backtest Core, Sell/DCA, bộ tính chỉ báo, quy tắc BUY và Data Hub giữ nguyên so với V17.

## Điều kiện dữ liệu và nghiệm thu

CES xác nhận dùng tuần đã đóng gần nhất từ dữ liệu đã tải cho cấu hình đang xem. Kỳ Fear & Greed lịch sử thiếu thời điểm quan sát xác minh vẫn báo N/A. Bộ ảnh do Chromium tạo, nghiệm thu iPhone thật thuộc chủ dự án.
