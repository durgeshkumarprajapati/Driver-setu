import argon2 from 'argon2';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 4,
} as const;

// Pre-computed dummy Argon2id hash used to equalize timing when a user is not found.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHRmb3JkdW1teQ$q4s6c/6P3q0+qZ+r9v7rX9eK9w8p2s7l4m1n0b8v6c4';

export async function hashPassword(plainText: string): Promise<string> {
  return argon2.hash(plainText, { ...ARGON2_OPTIONS });
}

export async function verifyPassword(
  hash: string | null | undefined,
  plainText: string
): Promise<boolean> {
  if (!hash) {
    // Run dummy verify to mitigate timing-based account enumeration.
    await argon2.verify(DUMMY_PASSWORD_HASH, plainText).catch(() => false);
    return false;
  }
  try {
    return await argon2.verify(hash, plainText);
  } catch {
    return false;
  }
}
