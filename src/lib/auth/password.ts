import { hash, verify } from "@node-rs/argon2";

const ARGON2ID = 2;

const ARGON_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password, {
      algorithm: ARGON2ID,
    });
  } catch {
    return false;
  }
}

export function passwordPolicyIssues(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 10) issues.push("at least 10 characters");
  if (!/[a-z]/.test(password)) issues.push("one lowercase letter");
  if (!/[A-Z]/.test(password)) issues.push("one uppercase letter");
  if (!/[0-9]/.test(password)) issues.push("one number");
  return issues;
}
