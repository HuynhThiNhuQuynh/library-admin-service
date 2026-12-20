const REDIRECTS = {
  '/src/db/pool.ts': './pool.fake.ts',
  '/src/modules/audit/audit.repository.ts': './audit.repository.fake.ts',
  '/src/modules/packages/package.repository.ts': './package.repository.fake.ts',
};

export async function resolve(specifier, context, nextResolve) {
  const resolved = await nextResolve(specifier, context);
  for (const [suffix, fake] of Object.entries(REDIRECTS)) {
    if (resolved.url.endsWith(suffix)) return { ...resolved, url: new URL(fake, import.meta.url).href };
  }
  return resolved;
}
