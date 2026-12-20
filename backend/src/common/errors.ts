/** Lỗi nghiệp vụ có mã HTTP + errorCode theo bảng Validation_Auth trong hồ sơ thiết kế API. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly errorCode: string,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  tokenInvalid: () => new AppError(401, 'TOKEN_INVALID', 'Token không hợp lệ hoặc đã hết hạn'),
  forbidden: () => new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập'),
  internalKeyInvalid: () =>
    new AppError(401, 'INTERNAL_KEY_INVALID', 'Thiếu hoặc sai khóa xác thực nội bộ'),
  selfOperation: () =>
    new AppError(403, 'SELF_OPERATION', 'Bạn không thể thao tác trên tài khoản của chính mình'),
  userNotFound: () => new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng phù hợp'),
  packageNotFound: () => new AppError(404, 'PACKAGE_NOT_FOUND', 'Không tìm thấy gói thành viên'),
  serviceUnavailable: () =>
    new AppError(503, 'SERVICE_UNAVAILABLE', 'Không thể xử lý yêu cầu, vui lòng thử lại sau'),
  methodNotAllowed: () => new AppError(405, 'METHOD_NOT_ALLOWED', 'Không hỗ trợ thao tác này'),
  bodyInvalid: () => new AppError(400, 'BODY_INVALID', 'Dữ liệu cập nhật không hợp lệ'),
};
