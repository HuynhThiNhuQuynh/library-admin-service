-- =============================================================================
-- AdminDB (System Admin & Analytics Microservice) - MySQL 8.0.16+ / 8.4
-- Chuyển từ phiên bản SQL Server (T-SQL) trong hồ sơ sang MySQL:
--   IDENTITY(1,1)        -> AUTO_INCREMENT
--   NVARCHAR / MAX       -> VARCHAR / MEDIUMTEXT (utf8mb4, hỗ trợ tiếng Việt, emoji)
--   DATETIME2            -> DATETIME(6), mặc định (UTC_TIMESTAMP(6)) => luôn lưu giờ UTC
--   LEN(LTRIM(RTRIM(x))) -> CHAR_LENGTH(TRIM(x))
--   SYSUTCDATETIME()     -> UTC_TIMESTAMP(6)
-- Ghi chú:
--   * CHECK chỉ được MySQL thực thi từ 8.0.16 trở lên.
--   * Các cột UserId / UpdatedBy / MembershipTier là tham chiếu mềm sang UserDB,
--     KHÔNG tạo FOREIGN KEY (các service dùng CSDL độc lập).
--   * AuditLogs chỉ INSERT/SELECT, không có chức năng sửa hoặc xóa lịch sử.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS AdminDB
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE AdminDB;

-- -----------------------------------------------------------------------------
-- Bảng MembershipPackages: cấu hình gói FREE / VIP (mỗi hạng thẻ đúng 1 dòng)
-- Các service khác đọc qua GET /api/v1/admin/packages/{membershipTier}
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS MembershipPackages (
  Id                      INT           NOT NULL AUTO_INCREMENT,
  MembershipTier          VARCHAR(20)   NOT NULL,                       -- FREE | VIP
  PackageName             VARCHAR(100)  NOT NULL,                       -- Tên hiển thị
  Price                   DECIMAL(12,2) NOT NULL DEFAULT 0,             -- Giá gói (VNĐ); FREE = 0
  DurationDays            INT           NULL,                           -- FREE = NULL; VIP 1..365
  MaxBorrowBooks          INT           NOT NULL,                       -- 1..100
  MaxBorrowDays           INT           NOT NULL,                       -- 1..365
  DepositDiscountPercent  INT           NOT NULL DEFAULT 0,             -- 0..100
  FreeEbookPreviewPercent INT           NOT NULL DEFAULT 0,             -- 0..100
  OverdueFinePerDay       DECIMAL(12,2) NOT NULL DEFAULT 0,             -- VNĐ / ngày
  UpdatedAt               DATETIME(6)   NOT NULL DEFAULT (UTC_TIMESTAMP(6)),
  UpdatedBy               INT           NULL,                           -- UserId Admin (tham chiếu mềm)
  Version                 INT           NOT NULL DEFAULT 1,             -- Khóa lạc quan

  PRIMARY KEY (Id),
  UNIQUE KEY UQ_MembershipPackages_Tier (MembershipTier),

  CONSTRAINT CK_MembershipPackages_Tier          CHECK (MembershipTier IN ('FREE', 'VIP')),
  CONSTRAINT CK_MembershipPackages_PackageName   CHECK (CHAR_LENGTH(TRIM(PackageName)) > 0),
  CONSTRAINT CK_MembershipPackages_Price         CHECK (Price BETWEEN 0 AND 10000000),
  -- FREE: Price = 0 và DurationDays = NULL. VIP: DurationDays 1..365.
  -- Viết rõ IS NOT NULL vì CHECK cho qua khi biểu thức là UNKNOWN (NULL).
  CONSTRAINT CK_MembershipPackages_TierRules     CHECK (
    (MembershipTier = 'FREE' AND Price = 0 AND DurationDays IS NULL)
    OR (MembershipTier = 'VIP' AND DurationDays IS NOT NULL AND DurationDays BETWEEN 1 AND 365)
  ),
  CONSTRAINT CK_MembershipPackages_Version       CHECK (Version >= 1),
  CONSTRAINT CK_MembershipPackages_MaxBorrowBooks CHECK (MaxBorrowBooks BETWEEN 1 AND 100),
  CONSTRAINT CK_MembershipPackages_MaxBorrowDays CHECK (MaxBorrowDays BETWEEN 1 AND 365),
  CONSTRAINT CK_MembershipPackages_DepositDiscount CHECK (DepositDiscountPercent BETWEEN 0 AND 100),
  CONSTRAINT CK_MembershipPackages_EbookPreview  CHECK (FreeEbookPreviewPercent BETWEEN 0 AND 100),
  CONSTRAINT CK_MembershipPackages_OverdueFine   CHECK (OverdueFinePerDay BETWEEN 0 AND 1000000)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Bảng AuditLogs: lưu vết thao tác của Admin (append-only)
-- Action: ROLE_CHANGED, ACCOUNT_BANNED, ACCOUNT_UNBANNED, ACCOUNT_DELETED,
--         MEMBERSHIP_CHANGED, CONFIG_CHANGED
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS AuditLogs (
  Id         INT         NOT NULL AUTO_INCREMENT,
  UserId     INT         NOT NULL,                                      -- Admin thực hiện (tham chiếu mềm)
  Action     VARCHAR(50) NOT NULL,
  `Timestamp` DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),          -- UTC
  IpAddress  VARCHAR(50) NULL,
  Details    MEDIUMTEXT  NULL,                                          -- Đối tượng, giá trị cũ/mới, lý do

  PRIMARY KEY (Id),
  -- "Lịch sử thay đổi cấu hình" / lọc theo Action, mới nhất trước
  KEY IX_AuditLogs_Action_Timestamp (Action, `Timestamp` DESC),
  -- Lọc theo Admin thực hiện, mới nhất trước
  KEY IX_AuditLogs_UserId_Timestamp (UserId, `Timestamp` DESC)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
