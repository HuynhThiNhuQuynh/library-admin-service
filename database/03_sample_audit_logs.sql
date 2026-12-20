-- (Tùy chọn) Nhật ký mẫu để thử giao diện. UserId = 1 là Admin theo seed chung.
-- Chạy bằng: npm run db:init -- --sample
USE AdminDB;

INSERT INTO AuditLogs (UserId, Action, `Timestamp`, IpAddress, Details)
VALUES
  (1, 'CONFIG_CHANGED',     UTC_TIMESTAMP(6), '192.168.1.1', 'MembershipTier=VIP; Price=79000->99000'),
  (1, 'ACCOUNT_BANNED',     UTC_TIMESTAMP(6), '192.168.1.1', 'TargetUserId=3; Reason=Quá hạn trả sách nhiều lần'),
  (1, 'MEMBERSHIP_CHANGED', UTC_TIMESTAMP(6), '192.168.1.1', 'TargetUserId=4; OldTier=FREE; NewTier=VIP; DurationDays=30; Reason=Tặng gói VIP khuyến mãi');
