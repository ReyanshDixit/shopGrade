"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";
import { addressCreateSchema } from "@/lib/validation/auth";
import type { AddressDto } from "@/lib/services/account-service";

const COUNTRIES = [
  { code: "IN", name: "India" },
  { code: "US", name: "United States" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "SG", name: "Singapore" },
  { code: "AE", name: "United Arab Emirates" },
];

const ADDRESSES_QUERY_KEY = ["account", "addresses"] as const;

interface AddressFormValues {
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

function initialValues(address: AddressDto | null): AddressFormValues {
  return {
    label: address?.label ?? "",
    fullName: address?.fullName ?? "",
    phone: address?.phone ?? "",
    line1: address?.line1 ?? "",
    line2: address?.line2 ?? "",
    city: address?.city ?? "",
    state: address?.state ?? "",
    postalCode: address?.postalCode ?? "",
    country: address?.country ?? "IN",
    isDefault: address?.isDefault ?? false,
  };
}

function AddressForm({
  address,
  isFirstAddress,
  onDone,
  onCancel,
}: {
  address: AddressDto | null;
  isFirstAddress: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<AddressFormValues>(() => initialValues(address));
  const [error, setError] = useState<string | null>(null);
  const defaultLocked = Boolean(address?.isDefault);
  const editing = Boolean(address);

  const mutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (address) {
        return apiFetch<{ address: AddressDto }>(`/api/account/addresses/${address.id}`, {
          method: "PATCH",
          json: payload,
        });
      }
      return apiFetch<{ address: AddressDto }>("/api/account/addresses", {
        method: "POST",
        json: payload,
      });
    },
    onSuccess: () => {
      toast.success(editing ? "Address updated" : "Address saved");
      void queryClient.invalidateQueries({ queryKey: ADDRESSES_QUERY_KEY });
      onDone();
    },
    onError: (err: Error) => setError(err.message),
  });

  function update<K extends keyof AddressFormValues>(key: K, value: AddressFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = addressCreateSchema.safeParse({
      label: values.label.trim() || undefined,
      fullName: values.fullName,
      phone: values.phone,
      line1: values.line1,
      line2: values.line2,
      city: values.city,
      state: values.state,
      postalCode: values.postalCode,
      country: values.country,
      isDefault: defaultLocked ? true : values.isDefault,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the address details and try again.");
      return;
    }
    mutation.mutate(parsed.data);
  }

  const checkboxChecked = defaultLocked ? true : values.isDefault;

  return (
    <form
      id="address-form"
      onSubmit={submit}
      className="rounded-[28px] bg-white p-5 shadow-card sm:p-6"
      aria-label={editing ? "Edit address" : "Add a new address"}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-xl font-bold tracking-[-0.025em]">
            {editing ? "Edit address" : "Add a new address"}
          </h3>
          <p className="mt-1 text-sm text-muted">
            {editing ? "Update the details below and save your changes." : "Saved addresses are only visible to you."}
          </p>
        </div>
      </div>
      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry"
        >
          {error}
        </div>
      ) : null}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Input
          label="Label (optional)"
          placeholder="Home, Work"
          autoComplete="off"
          maxLength={40}
          value={values.label}
          onChange={(event) => update("label", event.target.value)}
          hint="A short name to recognise this address."
        />
        <Input
          label="Full name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          value={values.fullName}
          onChange={(event) => update("fullName", event.target.value)}
        />
        <Input
          label="Phone number"
          type="tel"
          autoComplete="tel"
          required
          placeholder="+91 98765 43210"
          value={values.phone}
          onChange={(event) => update("phone", event.target.value)}
        />
        <Input
          label="Postal code"
          autoComplete="postal-code"
          required
          maxLength={12}
          value={values.postalCode}
          onChange={(event) => update("postalCode", event.target.value)}
        />
        <div className="sm:col-span-2">
          <Input
            label="Address line 1"
            autoComplete="address-line1"
            required
            minLength={4}
            maxLength={200}
            value={values.line1}
            onChange={(event) => update("line1", event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <Input
            label="Address line 2 (optional)"
            autoComplete="address-line2"
            maxLength={200}
            value={values.line2}
            onChange={(event) => update("line2", event.target.value)}
          />
        </div>
        <Input
          label="City"
          autoComplete="address-level2"
          required
          minLength={2}
          maxLength={100}
          value={values.city}
          onChange={(event) => update("city", event.target.value)}
        />
        <Input
          label="State or region"
          autoComplete="address-level1"
          required
          minLength={2}
          maxLength={100}
          value={values.state}
          onChange={(event) => update("state", event.target.value)}
        />
        <Select
          label="Country"
          autoComplete="country"
          value={values.country}
          onChange={(event) => update("country", event.target.value)}
        >
          {COUNTRIES.map((country) => (
            <option key={country.code} value={country.code}>
              {country.name}
            </option>
          ))}
        </Select>
        <div className="sm:col-span-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-cream p-3.5 text-sm has-[:disabled]:cursor-default">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#0f3d2e]"
              checked={checkboxChecked}
              disabled={defaultLocked}
              onChange={(event) => update("isDefault", event.target.checked)}
            />
            <span>
              <span className="block font-medium text-ink">Set as default address</span>
              <span className="block text-xs text-muted">
                {defaultLocked
                  ? "This is your current default address."
                  : isFirstAddress
                    ? "Your first address becomes your default automatically."
                    : "Use this address first at checkout."}
              </span>
            </span>
          </label>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving..." : editing ? "Save changes" : "Save address"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AccountAddresses() {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AddressDto | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery<{ addresses: AddressDto[] }>({
    queryKey: ADDRESSES_QUERY_KEY,
    queryFn: () => apiFetch<{ addresses: AddressDto[] }>("/api/account/addresses"),
  });

  const addresses = data?.addresses ?? [];

  const defaultMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ address: AddressDto }>(`/api/account/addresses/${id}`, {
        method: "PATCH",
        json: { isDefault: true },
      }),
    onSuccess: () => {
      toast.success("Default address updated");
      void queryClient.invalidateQueries({ queryKey: ADDRESSES_QUERY_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ deleted: boolean }>(`/api/account/addresses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Address removed");
      setPendingDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ADDRESSES_QUERY_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
    setPendingDeleteId(null);
  }

  function openEdit(address: AddressDto) {
    setEditing(address);
    setFormOpen(true);
    setPendingDeleteId(null);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  return (
    <section aria-labelledby="addresses-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2
            id="addresses-heading"
            className="font-display text-2xl font-bold tracking-[-0.03em]"
          >
            Address book
          </h2>
          <p className="mt-1 text-sm text-muted">
            Save delivery addresses for faster checkout. Your default is used first.
          </p>
        </div>
        {!formOpen ? (
          <Button variant="secondary" size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add address
          </Button>
        ) : null}
      </div>

      {formOpen ? (
        <div className="mt-5">
          <AddressForm
            key={editing?.id ?? "new"}
            address={editing}
            isFirstAddress={addresses.length === 0}
            onDone={closeForm}
            onCancel={closeForm}
          />
        </div>
      ) : null}

      <div className="mt-5">
        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1].map((index) => (
              <div key={index} className="h-44 animate-pulse rounded-[28px] bg-white" />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-[28px] bg-white p-8 text-center">
            <p className="font-display text-lg font-bold">We could not load your addresses.</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className={buttonStyles({ size: "sm", className: "mt-3" })}
            >
              Try again
            </button>
          </div>
        ) : addresses.length === 0 ? (
          <div className="flex flex-col items-center rounded-[28px] bg-white px-6 py-12 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand text-moss">
              <MapPin className="h-6 w-6" aria-hidden="true" />
            </span>
            <h3 className="mt-4 font-display text-xl font-bold tracking-[-0.025em]">
              No saved addresses
            </h3>
            <p className="mt-2 max-w-sm text-sm text-muted">
              Add a home or work address and it will be ready the next time you check out.
            </p>
            {!formOpen ? (
              <Button className="mt-5" onClick={openCreate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add your first address
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {addresses.map((address) => {
              const confirming = pendingDeleteId === address.id;
              return (
                <article key={address.id} className="flex flex-col rounded-[28px] bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-bold tracking-[-0.02em]">
                      {address.label}
                    </span>
                    {address.isDefault ? (
                      <Badge tone="lime">
                        <Star className="h-3 w-3" aria-hidden="true" />
                        Default
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-3 text-sm font-semibold text-ink">{address.fullName}</p>
                  <address className="mt-1 text-sm not-italic text-muted">
                    <span className="block">{address.line1}</span>
                    {address.line2 ? <span className="block">{address.line2}</span> : null}
                    <span className="block">
                      {address.city}, {address.state} {address.postalCode}
                    </span>
                    <span className="block">{address.country}</span>
                  </address>
                  <p className="mt-2 text-sm text-muted">{address.phone}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-line pt-3">
                    {!address.isDefault ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="px-3"
                        onClick={() => defaultMutation.mutate(address.id)}
                        disabled={defaultMutation.isPending}
                      >
                        <Star className="h-4 w-4" aria-hidden="true" />
                        Set as default
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="px-3"
                      onClick={() => openEdit(address)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="px-3 text-berry hover:bg-[#f9dfe5]"
                      onClick={() => setPendingDeleteId(confirming ? null : address.id)}
                      aria-expanded={confirming}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Delete
                    </Button>
                  </div>
                  {confirming ? (
                    <div className="mt-3 rounded-2xl bg-[#f9dfe5] p-3.5" role="group" aria-label="Confirm address deletion">
                      <p className="text-sm font-medium text-berry">Delete this address?</p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => deleteMutation.mutate(address.id)}
                          disabled={deleteMutation.isPending}
                        >
                          {deleteMutation.isPending ? "Deleting..." : "Delete address"}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setPendingDeleteId(null)}
                          disabled={deleteMutation.isPending}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
