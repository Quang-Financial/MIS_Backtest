# MIS-V200-LEAN-EXEC-002

**CP05 BLOCKED · CP06 chưa triển khai · SAVE + STOP**

| Checkpoint | Kết quả | Bằng chứng |
| --- | --- | --- |
| CP01 | PASS | Nhánh tích hợp từ `1605ab1`, lấy chọn lọc Research UI từ `e341d00`. [Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7370705446) |
| CP02 | PASS | Bản nháp chung và A01, xác nhận hoặc hủy, lưu chế độ và nguồn, giữ kết quả lịch sử. [Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7370820648) |
| CP03 | PASS | Nhật ký IndexedDB, bộ lọc, lưu tường minh, chọn để theo dõi và bảo vệ lượt đang theo dõi. [Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7370854116) |
| CP04 | PASS | Overview theo nguồn và lượt, Auto Top 15 và Single không xếp hạng, giữ ID khi đổi tiêu chí, dữ liệu thiếu hiển thị N/A. [Issue #7](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7370927742) |
| CP05 | BLOCKED | Kiểm thử chức năng đạt. Đối chiếu ảnh còn sai khác so với REV2 ở cả PC và mobile sau hai vòng chỉnh. |
| CP06 | Chưa triển khai | Cổng UI MATCH 100% chưa đạt. |

## Kiểm thử

- `node --test tests/*.test.cjs` đạt 46/46.
- `tests/mis-v200-browser.cjs` kiểm tra trên Chromium ở 1536, 390, 320 và 414 px. Kiểm tra lựa chọn Single/Auto, Top 15 của Overview, lưu tường minh, bảo vệ lượt đang theo dõi, dữ liệu thiếu hoặc cũ, lưu và khôi phục lựa chọn, A01 và chiều ngang tài liệu.
- `tests/mis-v200-rev2-copy.cjs` đạt ở 1536 và 390 px. Bao phủ trường chỉ báo, legacy, hủy và xác nhận A01, lịch sử bất biến và nguồn bản nháp sau khi tải lại.
- `tests/mis-v200-rollback.cjs` đạt với V1.9.1 → V2 → V1.9.1 → V2 trên cùng origin và hồ sơ Chromium. Khóa lưu trữ cũ giữ nguyên, lượt và lựa chọn V2 khôi phục khi mở lại V2. Phạm vi kiểm thử là cục bộ.
- Đối chiếu byte giữa baseline `1605ab1` và ứng viên đạt cho `ces_engine.js`, `ces_dynamic.js`, `ces_auto_core.js`, `mis_indicators.js`, `mis_v190_data.js`, `ces_optimizer_data.js`, `ces_rules139.js`, `mis_datahub.js`, `mis_overview_chart_data.js`, `mis_overview_interaction.js`, `mis_overview_live.js` và `mis_overview_live_data.js`.

## Đối chiếu REV2 + A01

10 ảnh ứng viên chụp bằng Chromium ở 1536×1000 và 390×844. Ảnh tham chiếu trong `MIS_UI_REV2_review.zip` có SHA-256 `f9d93eedd23275a3112ce0aba2b733bba01fa40f66dabcd54004be88feac3c27`. Dữ liệu trong ảnh ứng viên đến từ bộ kiểm thử. Nghiệm thu trên iPhone thật và kiểm tra của MIS độc lập chưa thực hiện.

| Cặp ảnh PC và iPhone | Sai khác còn lại |
| --- | --- |
| Overview Auto | REV2 có cột Chọn riêng và chỉ báo lựa chọn bên dưới bảng. Ứng viên đặt hộp chọn trong cột Top. |
| Overview Single | Thẻ cấu hình đang theo dõi và nút Mở Research khác kiểu hiển thị đã duyệt. |
| Research | Chiến lược và Ngưỡng CES xếp dọc. REV2 đặt hai trường cùng hàng. Phần A01 có nút đã duyệt và nhãn Top 3, nguồn Auto, tiêu chí và thời điểm lưu. |
| Modal chỉ báo | Modal RSI đảo vị trí Chu kỳ và Điều kiện so với REV2. |
| Nhật ký mở | KPI hiển thị dưới dạng văn bản gộp và nhóm thao tác khác bố cục thẻ KPI và nút trong REV2. |

Staging V21 tiếp tục phục vụ bản hiện hành. SHA GitHub chính xác của V21 chưa được xác minh. Các nhánh baseline vẫn trỏ đến các SHA đã khóa. Production V1.9.1 ở `984afc72d2b30262b62bb235b1a6d1aaa8985f1c`.
