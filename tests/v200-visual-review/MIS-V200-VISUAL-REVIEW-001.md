# MIS-V200-VISUAL-REVIEW-001 — BLOCKED + SAVE + STOP

Baseline Staging V17, GitHub `51af40fc0376040d9e8af7ed69198f46f48a8ca0`. Đã đối chiếu 59 tệp runtime với commit. Đọc chỉ đạo VISUAL LOCK V1.0 và các checkpoint REV3, RELEASE HOLD. Fallback xác minh qua GitHub được áp dụng. Runtime guard vẫn paused. [Chỉ đạo](https://github.com/Quang-Financial/MIS_Backtest/issues/7#issuecomment-7350652340)

## Nguyên nhân thiếu điểm CES_Top N

| Bằng chứng | Mốc chốt tuần UTC | Fear & Greed nguồn | Hợp lệ tại mốc chốt | Kết quả |
| --- | --- | --- | --- | --- |
| Response Alternative.me lấy ngày 02/12/2026 | 30/11/2026 00:00 | 7 ngày từ 23/11 đến 29/11 | 0/7 với mốc nhận response thực tế | API có ngày của giá trị. Các dòng lịch sử thiếu thời điểm quan sát đã được xác thực trước mốc chốt |
| Phát lại dữ liệu thật được lưu trong repo, BTC Bitstamp và Alternative.me | 23/11/2026 00:00 | 7 ngày từ 16/11 đến 22/11 | 0/7 kể cả khi dùng thời điểm sớm nhất của ngày mới nhất trong response replay | Với CES-B mặc định của BTC, Fear có trọng số 15, `score=null`, `valid=false`, lý do “Thiếu dữ liệu” |

`fearDaily()` điền `observedAt` bằng thời điểm tải response cho toàn bộ lịch sử. `weeklyFear()` loại giá trị có `observedAt` sau cutoff và yêu cầu đủ 7 ngày. CES giữ `null` khi thiếu chỉ báo có trọng số. Các kết quả trên tái hiện cơ chế bằng dữ liệu nguồn thật. Phiên lưu Top N trên thiết bị của chủ dự án chưa được đọc, nên chưa xác minh ID và tham số của chính cấu hình đó.

V19 còn lấy điểm trái từ ngày kết thúc snapshot backtest đã lưu. VISUAL LOCK yêu cầu lấy kỳ tuần xác nhận mới nhất của cấu hình đang xem. Việc sửa nguồn hiển thị này không bổ sung được bằng chứng Fear & Greed point-in-time. Cần phê duyệt riêng cho lớp dữ liệu Fear & Greed có dấu thời gian xác minh. Thu thập thời điểm thực có thể hỗ trợ các kỳ sau. Khôi phục các kỳ đã qua phụ thuộc vào nguồn lưu trữ có bằng chứng công bố đúng thời điểm. Backfill chỉ từ trường `timestamp` hiện có sẽ thay đổi ý nghĩa point-in-time.

## Đối chiếu VISUAL LOCK

Ảnh chụp từ runtime V17 chính xác trong Chromium 1536 px và 390 px. Single/Auto dùng dữ liệu thị trường đã ghi trong repo, cấu hình CES-B mặc định và phạm vi 01/06/2022–01/03/2024. Auto chỉ lưu bản chẩn đoán trên profile kiểm thử cô lập.

| VIS | Khu vực | Kết quả đối chiếu |
| --- | --- | --- |
| 01 | Overview toàn màn hình | V17 có ba khu vực chính. Thiếu bố cục CES và metadata nguồn/lượt theo khóa mới |
| 02 | CES và readiness | Nhãn cũ. Chưa có thanh readiness riêng và cách trình bày N/A theo khóa mới |
| 03 | Bộ chỉ báo | V17 dùng bảng dọc. V19 dùng hai cụm bảng, VISUAL LOCK yêu cầu hai cột card, mỗi card có hai ô giá trị |
| 04 | Research toàn màn hình | V17 có các công cụ nhúng riêng. Chưa có ba cột cấu hình chung, kết quả và chi tiết |
| 05 | Single Test | Dữ liệu Fear thiếu theo cutoff. Chưa có ca Single CES-B đủ dữ liệu để nghiệm thu kết quả |
| 06 | Auto Research | Lượt CES-B hoàn tất nhưng không có ứng viên hợp lệ. Bảng Top 20 theo thiết kế mới còn chờ |
| 07 | Nhật ký đóng | Mặc định đóng như yêu cầu. Vị trí ngay dưới kết quả ở cột giữa còn chờ |
| 08 | Nhật ký mở | Mở được lượt chẩn đoán đã lưu. Chưa nghiệm thu lại DELETE và bảo vệ lượt đang theo dõi trong thiết kế mới |
| 09 | Chi tiết lượt đã lưu | Mở được báo cáo chẩn đoán. Thiếu ứng viên hợp lệ để kiểm thử chi tiết bất biến và theo dõi Overview |
| 10 | Đổi Top N | Screenshot ghi trạng thái không có ứng viên hợp lệ. Ca đổi Top N chưa đạt điều kiện thực hiện |
| 11 | Biểu đồ | Đã chụp biểu đồ và bộ điều khiển gốc để làm mốc so sánh |
| 12 | Responsive Mobile | Đã chụp bố cục V17 ở 390 px. Chưa có bản thiết kế đích và nghiệm thu iPhone thực |

## Kiểm thử và trạng thái phát hành

- 46/46 kiểm thử Node hiện có đạt. 12 mục đối chiếu trước thay đổi, mỗi mục có ảnh desktop và mobile. Các ảnh không phải bằng chứng nghiệm thu VISUAL LOCK mới.
- Diff runtime của nhiệm vụ rỗng. Các tệp Backtest Core, công thức chỉ báo, lớp dữ liệu, Sell/DCA và Data Hub khớp byte giữa V17 và V19. Không thay đổi staging hoặc Production. Sites xác nhận staging đang V19 và Production đang V1.9.1/Sites V5.
- Nhánh review chỉ lưu bằng chứng. Cần phê duyệt xử lý nguồn Fear & Greed point-in-time trước khi tiếp tục theo điều kiện dừng của chỉ đạo.

Chạy lại bằng chứng số từ checkout mã nguồn: `node verify-fear-cutoff.cjs /đường-dẫn/MIS_Backtest`.

Tái chụp ảnh từ đúng baseline V17 bằng `bash run-baseline.sh /đường-dẫn/MIS_Backtest /đường-dẫn/V17/dist` trong môi trường đã cài Playwright và @sparticuz/chromium.

## Kết quả máy đọc

```jsonl
{
  "observedAt": "2026-11-26T00:00:00.000Z",
  "weeklyCutoff": "2026-11-23T00:00:00.000Z",
  "rawWeekRows": [
    {
      "day": "2026-11-22",
      "value": 11
    },
    {
      "day": "2026-11-21",
      "value": 12
    },
    {
      "day": "2026-11-20",
      "value": 12
    },
    {
      "day": "2026-11-19",
      "value": 10
    },
    {
      "day": "2026-11-18",
      "value": 11
    },
    {
      "day": "2026-11-17",
      "value": 12
    },
    {
      "day": "2026-11-16",
      "value": 10
    }
  ],
  "pointInTimeRows": 0,
  "requiredRows": 7,
  "fearWeight": 15,
  "fearValue": null,
  "fearPredicate": null,
  "cesScore": null,
  "buyAllowed": false,
  "reason": "Thiếu dữ liệu",
  "buyLegs": 3,
  "candidate": "CES-B with the default V2 BTC draft; the owner’s saved candidate was unavailable",
  "responseRows": 3217,
  "ohlcRows": 5578,
  "ohlcSource": "Bitstamp BTC/USD",
  "utcDayMilliseconds": 86400000
}
{
  "endpoint": "https://api.alternative.me/fng/?limit=30&format=json",
  "observed_at_utc": "2026-12-02T15:42:23.246696+00:00",
  "http_date": "Wed, 02 Dec 2026 15:42:23 GMT",
  "cutoff_utc": "2026-11-30T00:00:00+00:00",
  "response_sha256": "c245c26246346a0e4c6c3c40e5c359143cf6b4a8c168e191129f940dc98416dd",
  "rows_in_closed_week": 7,
  "accepted_with_current_observation_timestamp": 0,
  "rows": [
    {
      "day": "2026-11-29",
      "value": 11,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-28",
      "value": 10,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-27",
      "value": 12,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-26",
      "value": 11,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-25",
      "value": 13,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-24",
      "value": 11,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    },
    {
      "day": "2026-11-23",
      "value": 11,
      "source_fields": [
        "timestamp",
        "value",
        "value_classification"
      ],
      "point_in_time_eligible_at_fetch": false
    }
  ]
}
```
