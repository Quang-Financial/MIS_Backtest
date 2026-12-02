# MIS V2.0.0 Staging V19

## Kết quả nghiệm thu kỹ thuật

- Sites xác nhận triển khai thành công phiên bản 19, deployment `appgdep_6b1033d6566c8191955f61d5c060d6a2`, bản nguồn Sites `edcfffdfec0ed4671ce2ee83c567816c96c26547`.
- Nhánh `develop/v2.0.0` ở commit `1605ab12b299afa851b5f22142b038fab31c8148`. Cả 59 tệp runtime trong gói Staging khớp từng byte với cây mã nguồn. SHA-256 gói Staging là `4ebc09c2afcf3fdb5004556820bbaf0bedb12781030577b59a917ddbaeea3849`.
- 46/46 kiểm thử Node đạt. Chromium xác nhận hai nhóm chỉ báo ở 1536 px và 390 px, tự xếp dọc ở 320 px. Kiểm tra Top 1/Top 2, Live hết hạn, lỗi cập nhật và tải lại đạt với dữ liệu kiểm thử. [Desktop](Overview-V2.0.0-cot-desktop.png) · [Mobile](Overview-V2.0.0-cot-mobile.png)
- Kiểm thử PWA trên cùng origin và hồ sơ đi qua V1.9.1 → Staging V18 → V19 → V1.9.1 → V19. Cache chuyển đúng phiên bản, dữ liệu V1.9.1 giữ nguyên và lượt Research cùng lựa chọn V2 được khôi phục.
- Đối chiếu SHA-256 gói rollback V1.9.1 đạt `fe089672ab4c5e8fd8ea8ff7b07b432bc634de88d2ffb65d96d1b7939d0ffd78`. Production hiện tại là V1.9.1, Sites V5, deployment `appgdep_6b0ee5bfc4088191b3d98b617709ddce`.

## Điều kiện còn lại

GitHub Actions chưa có lượt chạy cho commit này. Các kết quả ở trên đến từ kiểm thử gói triển khai trong Chromium. Phiên kiểm tra trực tiếp trên Staging gặp màn hình đăng nhập. Nghiệm thu trên phiên người dùng và phê duyệt phát hành Production đang chờ chủ dự án.
