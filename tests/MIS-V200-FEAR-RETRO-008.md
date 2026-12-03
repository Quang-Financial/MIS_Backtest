# MIS-V200-FEAR-RETRO-008

**FEAR_RETRO_READY + SAVE + STOP**

Mốc `0c2047ff5f23549fcf569c11364e15bd17318913`. [Chính sách F01 được duyệt](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7376485678)

## Phạm vi và bằng chứng

- Research V2 Single và Auto dùng lịch sử Alternative.me theo chính sách `alternative-me-closed-utc-week-v1`. Mỗi mốc lấy đúng bảy giá trị ngày hợp lệ của tuần UTC đã đóng. Ngày thiếu, trùng, mâu thuẫn hoặc có điểm ngoài miền hợp lệ khiến tuần không tính được. Khoảng có tuần thiếu giữ cơ chế chặn của bộ chạy, kể cả Fear bật với trọng số 0 và Hard Filter tham chiếu.
- Snapshot schema 3 băm cả chính sách, thời điểm tải lại, dữ liệu ngày, các ngày lỗi và giá. Nhật ký lưu cùng ID snapshot, nguồn, chính sách, thời điểm tải, số ngày hợp lệ và cảnh báo hiệu chỉnh hồi cứu. Snapshot và lượt cũ đọc nguyên bằng thủ tục cũ. Lượt ghim dùng đúng chính sách của snapshot đã lưu. Cấu hình Research hồi cứu chọn được trên Overview kèm nhãn nguồn, còn điểm Confirmed và Live dùng chính sách bằng chứng đúng thời điểm.
- Ca BTC/CES-A 01/06/2022–01/03/2024 trước đổi báo thiếu bằng chứng 0/91 tuần. Sau đổi, 637/637 ngày cung cấp 91/91 điểm hữu hạn. Mốc 06/06/2022 dùng đúng 30/05 đến 05/06, với trung bình (10 + 16 + 17 + 13 + 10 + 14 + 10) / 7 = 12,857142857. Đổi dữ liệu từ 02/01/2023 trở đi giữ nguyên điểm tại các mốc đến 02/01 và giao dịch trong mẫu trước 02/01.
- Cấu hình mặc định hoàn tất Single và Auto, không phát sinh giao dịch. Ca đối chứng có giao dịch chạy Auto với trong mẫu đến 01/01/2023 và ngoài mẫu từ 02/01/2023. Kiểm định replay và prefix đạt. Ca xóa ngày 31/05/2022 khóa lưu ở Single và Auto. Kiểm tra dữ liệu trùng, mâu thuẫn, điểm sai miền, snapshot bị sửa hash, lưu/tải lại, dấu nguồn hồi cứu và đọc các snapshot cũ schema 1/2 đều đạt.
- Đo trên Chromium với bản ghi lịch sử trong repo. Yêu cầu trực tiếp đến Alternative.me đã hết thời gian kết nối trong executor. Thời điểm tải hiển thị trong ảnh thuộc đồng hồ của bộ thử. Node đạt 10/10 và kiểm thử hồi quy F01 chính sách cũ qua snapshot ghim cùng F03 PC/390 px đạt.

## Độ nhạy BTC/CES-A

Giữ cùng nến, phí, trượt giá và quy tắc giữa các biến thể trong mỗi cấu hình. Lùi cửa sổ bảy ngày một ngày và dịch điểm Fear tuần ±2, chặn tại 0–100. Các biến thể chỉ tồn tại trong bộ thử.

Cấu hình mặc định có 0 giao dịch trong cả bốn lượt. ΔROI, ΔCAGR, ΔMDD và ΔMAE đều là 0,00 điểm phần trăm.

Cấu hình đối chứng chỉ giữ Hard Filter Fear, ngưỡng Fear 13 và CES 0 để kiểm tra vùng nhạy quanh ngưỡng. Lượt cơ sở có ROI 106,29%, CAGR 51,27%, MDD −49,71%, MAE −48,32% và 2 giao dịch. MDD và MAE được ghi dưới dạng số âm. Số chênh trong bảng tính theo biến thể trừ cơ sở.

| Biến thể | ΔROI (điểm %) | ΔCAGR (điểm %) | ΔMDD (điểm %) | ΔMAE (điểm %) | Giao dịch | Vượt 2 điểm % |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Lùi cửa sổ 1 ngày | +19,84 | +8,15 | +9,03 | +6,56 | 2 (Δ0) | Cả bốn chỉ số |
| Fear +2 | +69,61 | +27,35 | +14,18 | +23,50 | 3 (Δ+1) | Cả bốn chỉ số |
| Fear −2 | 0,00 | 0,00 | 0,00 | 0,00 | 2 (Δ0) | Không |

Các số trên đo độ nhạy trên hai cấu hình và một bộ dữ liệu. Chưa có bộ quan sát đúng thời điểm cho khoảng này để đo sai khác giữa hồi cứu và PIT.

CP06 HOLD. Giữ Staging V21 và Production V1.9.1 ở `984afc7`. Engine giao dịch, bộ xác thực quy tắc Mua/Bán, F02, ngưỡng, trọng số và các hàm điểm Confirmed/Live giữ nguyên. Nghiệm thu iPhone thật là bước riêng.
