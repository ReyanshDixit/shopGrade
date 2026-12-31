import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import type { AppRole } from "@/lib/auth/types";

export interface AccountProfile {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  hasPassword: boolean;
  createdAt: string;
}

export interface AddressDto {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

interface AddressRow {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddressWriteInput {
  label?: string;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country?: string;
  isDefault?: boolean;
}

export type AddressPatchInput = Partial<AddressWriteInput>;

function toAddressDto(row: AddressRow): AddressDto {
  return {
    id: row.id,
    label: row.label,
    fullName: row.fullName,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    country: row.country,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function normalizeLabel(label: string | undefined, fallback = "Home"): string {
  const trimmed = label?.trim();
  return trimmed ? trimmed : fallback;
}

function normalizeLine2(line2: string | null | undefined): string | null {
  const trimmed = line2?.trim();
  return trimmed ? trimmed : null;
}

export async function getAccountProfile(userId: string): Promise<AccountProfile | null> {
  const user = await db().user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      emailVerifiedAt: true,
      passwordHash: true,
      createdAt: true,
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as AppRole,
    emailVerified: Boolean(user.emailVerifiedAt),
    emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt.toISOString(),
  };
}

export async function listAddresses(userId: string): Promise<AddressDto[]> {
  const rows = await db().address.findMany({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(toAddressDto);
}

export async function createAddress(
  userId: string,
  input: AddressWriteInput,
): Promise<AddressDto> {
  return db().$transaction(async (tx) => {
    const existingCount = await tx.address.count({ where: { userId } });
    const makeDefault = input.isDefault === true || existingCount === 0;
    if (makeDefault) {
      await tx.address.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const created = await tx.address.create({
      data: {
        userId,
        label: normalizeLabel(input.label),
        fullName: input.fullName,
        phone: input.phone,
        line1: input.line1,
        line2: normalizeLine2(input.line2),
        city: input.city,
        state: input.state,
        postalCode: input.postalCode,
        country: input.country ?? "IN",
        isDefault: makeDefault,
      },
    });
    return toAddressDto(created);
  });
}

export async function updateAddress(
  userId: string,
  addressId: string,
  input: AddressPatchInput,
): Promise<AddressDto> {
  return db().$transaction(async (tx) => {
    const existing = await tx.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true, isDefault: true },
    });
    if (!existing) throw notFound("Address not found");

    const data: Prisma.AddressUpdateInput = {};
    if (input.label !== undefined) data.label = normalizeLabel(input.label);
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.line1 !== undefined) data.line1 = input.line1;
    if (input.line2 !== undefined) data.line2 = normalizeLine2(input.line2);
    if (input.city !== undefined) data.city = input.city;
    if (input.state !== undefined) data.state = input.state;
    if (input.postalCode !== undefined) data.postalCode = input.postalCode;
    if (input.country !== undefined) data.country = input.country;

    if (input.isDefault === true) {
      await tx.address.updateMany({
        where: { userId, isDefault: true, id: { not: addressId } },
        data: { isDefault: false },
      });
      data.isDefault = true;
    } else if (input.isDefault === false && !existing.isDefault) {
      data.isDefault = false;
    } else if (input.isDefault === false && existing.isDefault) {
      // Keep the current default in place so a user always has exactly one default address.
      data.isDefault = true;
    }

    const updated = await tx.address.update({
      where: { id: addressId },
      data,
    });
    return toAddressDto(updated);
  });
}

export async function deleteAddress(
  userId: string,
  addressId: string,
): Promise<{ deleted: true }> {
  return db().$transaction(async (tx) => {
    const existing = await tx.address.findFirst({
      where: { id: addressId, userId },
      select: { id: true, isDefault: true },
    });
    if (!existing) throw notFound("Address not found");

    await tx.address.delete({ where: { id: existing.id } });
    if (existing.isDefault) {
      const next = await tx.address.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (next) {
        await tx.address.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }
    return { deleted: true };
  });
}
