"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge, orderStatusTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";

interface AdminOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalMinor: number;
  currency: string;
  createdAt: string;
  customerEmail: string;
  customerName: string;
  itemCount: number;
  paymentStatus: string;
}

interface OrdersResponse {
  orders: AdminOrder[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "PAYMENT_PENDING", label: "Payment pending" },
  { value: "PAID", label: "Paid" },
  { value: "PROCESSING", label: "Processing" },
  { value: "SHIPPED", label: "Shipped" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "REFUNDED", label: "Refunded" },
];

const NEXT_STATUS: Record<string, { status: "PROCESSING" | "SHIPPED" | "DELIVERED"; label: string }> = {
  PAID: { status: "PROCESSING", label: "Start processing" },
  PROCESSING: { status: "SHIPPED", label: "Mark shipped" },
  SHIPPED: { status: "DELIVERED", label: "Mark delivered" },
};

export function AdminOrders() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const query = useQuery<OrdersResponse>({
    queryKey: ["admin", "orders", status, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (status) params.set("status", status);
      return apiFetch<OrdersResponse>(`/api/admin/orders?${params.toString()}`);
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, next }: { id: string; next: "PROCESSING" | "SHIPPED" | "DELIVERED" }) =>
      apiFetch(`/api/admin/orders/${id}/status`, {
        method: "PATCH",
        json: { status: next },
      }),
    onSuccess: () => {
      toast.success("Order status updated");
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const data = query.data;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Operations</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-[-0.035em]">Orders</h1>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm text-muted">
            <span className="sr-only">Filter by status</span>
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              className="h-11 rounded-[28px] bg-white px-4 text-sm font-semibold text-ink shadow-[inset_0_0_0_1px_var(--color-line)] focus:outline-none focus:shadow-[inset_0_0_0_2px_var(--color-forest)]"
            >
              {STATUS_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <Button variant="secondary" size="icon" aria-label="Refresh orders" onClick={() => void query.refetch()}>
            <RefreshCw className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="rounded-[28px] bg-white p-4 sm:p-6">
        {query.isLoading ? (
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-14 animate-pulse rounded-2xl bg-cream" />
            ))}
          </div>
        ) : query.isError ? (
          <div className="py-10 text-center">
            <p className="font-display text-lg font-bold">Could not load orders</p>
            <p className="mt-1 text-sm text-muted">{(query.error as Error).message}</p>
          </div>
        ) : !data || data.orders.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No orders match this filter yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.08em] text-muted">
                  <th className="pb-3 font-semibold">Order</th>
                  <th className="pb-3 font-semibold">Customer</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold">Payment</th>
                  <th className="pb-3 text-right font-semibold">Total</th>
                  <th className="pb-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.orders.map((order) => {
                  const next = NEXT_STATUS[order.status];
                  return (
                    <tr key={order.id}>
                      <td className="py-3.5 pr-4">
                        <p className="font-semibold">{order.orderNumber}</p>
                        <p className="text-xs text-muted">
                          {new Date(order.createdAt).toLocaleString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          · {order.itemCount} item{order.itemCount === 1 ? "" : "s"}
                        </p>
                      </td>
                      <td className="py-3.5 pr-4">
                        <p className="font-medium">{order.customerName}</p>
                        <p className="text-xs text-muted">{order.customerEmail}</p>
                      </td>
                      <td className="py-3.5 pr-4">
                        <Badge tone={orderStatusTone(order.status)}>
                          {order.status.replaceAll("_", " ")}
                        </Badge>
                      </td>
                      <td className="py-3.5 pr-4 text-xs font-semibold text-muted">
                        {order.paymentStatus.replaceAll("_", " ")}
                      </td>
                      <td className="py-3.5 pr-4 text-right font-semibold">
                        {formatMinor(order.totalMinor, order.currency)}
                      </td>
                      <td className="py-3.5 text-right">
                        {next ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={mutation.isPending}
                            onClick={() => mutation.mutate({ id: order.id, next: next.status })}
                          >
                            {next.label}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalPages > 1 ? (
          <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-sm">
            <p className="text-muted">
              Page {data.page} of {data.totalPages} · {data.total.toLocaleString("en-IN")} orders
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Prev
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= data.totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
