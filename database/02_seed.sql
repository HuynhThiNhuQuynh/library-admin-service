-- Dữ liệu mặc định theo hồ sơ mục 6.3. Chạy lại nhiều lần an toàn: không ghi đè dữ liệu đã chỉnh sửa.
USE AdminDB;

-- FREE: mượn 2 sách / 14 ngày, không giảm cọc, đọc thử Ebook 10%, phạt 5.000đ/ngày
-- VIP : 99.000đ / 30 ngày, mượn 5 sách / 30 ngày, giảm cọc 50%, đọc Ebook 100%, phạt 5.000đ/ngày
INSERT INTO MembershipPackages
  (MembershipTier, PackageName, Price, DurationDays, MaxBorrowBooks, MaxBorrowDays,
   DepositDiscountPercent, FreeEbookPreviewPercent, OverdueFinePerDay)
VALUES
  ('FREE', 'Gói miễn phí', 0,     NULL, 2, 14, 0,  10,  5000),
  ('VIP',  'Gói VIP',      99000, 30,   5, 30, 50, 100, 5000)
ON DUPLICATE KEY UPDATE Id = Id;
