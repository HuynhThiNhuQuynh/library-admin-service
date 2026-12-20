export const getPool = () => ({}) as never;
export const withTransaction = async <T>(fn: (c: never) => Promise<T>) => fn({} as never);
export const pingDb = async () => true;
export const closePool = async () => {};
