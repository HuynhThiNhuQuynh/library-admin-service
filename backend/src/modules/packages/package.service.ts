import { AppError, Errors } from '../../common/errors';
import { logger } from '../../common/logger';
import { packageRepository, type UpdateResult } from './package.repository';
import { parseTier, validatePackageUpdate } from './package.validation';
import type { PackageDto } from './package.types';

export const packageService = {
  list: () => packageRepository.findAll(),

  async get(rawTier: unknown): Promise<PackageDto> {
    const tier = parseTier(rawTier);
    const pkg = await packageRepository.findByTier(tier);
    if (!pkg) throw Errors.packageNotFound();
    return pkg;
  },

  async update(
    rawTier: unknown,
    body: unknown,
    admin: { id: number; ip: string | null },
  ): Promise<UpdateResult & { membershipTier: string }> {
    const tier = parseTier(rawTier);
    const { version, fields } = validatePackageUpdate(tier, body);
    try {
      const result = await packageRepository.updateWithAudit(tier, version, fields, admin);
      return { membershipTier: tier, ...result };
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Lỗi kết nối/ghi AdminDB (kể cả ghi AuditLogs): giao dịch đã hủy, giữ nguyên giá trị cũ.
      logger.error({ err, tier }, 'Lưu cấu hình gói thất bại');
      throw new AppError(503, 'CONFIG_SAVE_FAILED', 'Không thể lưu cấu hình, vui lòng thử lại sau');
    }
  },
};
