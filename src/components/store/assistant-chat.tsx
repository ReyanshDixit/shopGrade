"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ExternalLink,
  FileText,
  GraduationCap,
  Loader2,
  LogIn,
  Package,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import { cn } from "@/lib/utils";
import { GradeAvatar, GradeLogo } from "@/components/store/grade-identity";
import { SafeImage } from "@/components/store/safe-image";
import { RatingStars } from "@/components/store/rating-stars";
import { buttonStyles } from "@/components/ui/button";
import type {
  AssistantAction,
  AssistantHistoryMessage,
  AssistantOrder,
  AssistantPolicy,
  AssistantProduct,
  AssistantResponse,
} from "@/lib/ai/types";
import type { CartDto } from "@/lib/services/cart-service";

const STORAGE_KEY = "shopgrade_grade_thread_v1";
const MAX_STORED_MESSAGES = 24;
const MAX_HISTORY_MESSAGES = 8;

const STARTER_PROMPTS = [
  "Show me headphones under ₹2,000",
  "Show girls dresses",
  "Show grocery snacks",
  "Estimate delivery to 560001 for a sofa",
  "Where is my last order?",
];

interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  response?: AssistantResponse;
  failed?: boolean;
}

function createMessageId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isStoredMessage(value: unknown): value is ThreadMessage {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<ThreadMessage>;
  return (
    typeof record.id === "string" &&
    (record.role === "user" || record.role === "assistant") &&
    typeof record.content === "string"
  );
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function orderStatusClasses(status: string): string {
  if (status === "SHIPPED") return "bg-lime text-ink";
  if (["DELIVERED", "PAID", "PROCESSING"].includes(status)) return "bg-[#e8f3ec] text-forest";
  return "bg-sand text-ink/75";
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function actionIcon(type: AssistantAction["type"]) {
  switch (type) {
    case "login":
      return <LogIn className="h-4 w-4" aria-hidden="true" />;
    case "open_cart":
      return <ShoppingBag className="h-4 w-4" aria-hidden="true" />;
    case "open_checkout":
      return <Send className="h-4 w-4" aria-hidden="true" />;
    case "open_policy":
      return <FileText className="h-4 w-4" aria-hidden="true" />;
    case "open_account":
      return <UserRound className="h-4 w-4" aria-hidden="true" />;
    default:
      return <ArrowRight className="h-4 w-4" aria-hidden="true" />;
  }
}

function AssistantProductRow({ product, index }: { product: AssistantProduct; index: number }) {
  const queryClient = useQueryClient();
  const [added, setAdded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      if (!product.variant) throw new Error("This product is not available right now");
      return apiFetch<{ cart: CartDto }>("/api/cart/items", {
        method: "POST",
        json: { variantId: product.variant.id, quantity: 1 },
      });
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data.cart);
      setAdded(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setAdded(false), 1800);
      toast.success(`${product.name} added to bag`, {
        action: {
          label: "View bag",
          onClick: () => {
            window.location.href = "/cart";
          },
        },
      });
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not add this item to your bag");
    },
  });

  const canAdd = Boolean(product.variant && product.variant.inStock && product.purchasable);
  const variantIsSizeOnly =
    product.variant && product.variant.name !== "Default" && product.availableSizes.length > 1;
  const addLabel = variantIsSizeOnly
    ? `Add size ${product.variant!.name} to bag`
    : "Add to bag";
  const discount =
    product.compareAtPriceMinor && product.compareAtPriceMinor > product.priceMinor
      ? Math.round(
          ((product.compareAtPriceMinor - product.priceMinor) / product.compareAtPriceMinor) * 100,
        )
      : null;
  const reasons = product.reasons
    .filter((reason) => !reason.startsWith("Rated "))
    .slice(0, 2);

  return (
    <article
      className={cn(
        "flex min-w-0 gap-3 rounded-2xl border p-3",
        index === 0 ? "border-forest/25 bg-[#fbfdf7]" : "border-[#e6e1d6] bg-white",
      )}
    >
      <Link
        href={product.href}
        aria-label={`View ${product.name}`}
        className="relative block h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[#eee9de] bg-white p-1.5 sm:h-24 sm:w-24"
      >
        <SafeImage
          src={product.image}
          alt={product.imageAlt}
          className="h-full w-full object-contain"
        />
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-bold uppercase tracking-[0.1em] text-moss">
              {product.brand} · {product.categoryName}
            </p>
            <Link
              href={product.href}
              className="mt-0.5 line-clamp-2 text-sm font-bold leading-snug tracking-[-0.01em] text-ink transition-colors hover:text-moss"
            >
              {product.name}
            </Link>
          </div>
          {index === 0 ? (
            <span className="shrink-0 rounded-full bg-lime px-2 py-0.5 text-[10px] font-bold text-ink">
              Top pick
            </span>
          ) : null}
        </div>

        <RatingStars rating={product.rating} reviewCount={product.reviewCount} className="mt-1" />

        <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className="text-lg font-extrabold tracking-[-0.03em] text-ink">
            {formatMinor(product.priceMinor, product.currency)}
          </span>
          {product.compareAtPriceMinor ? (
            <span className="text-xs text-muted line-through">
              {formatMinor(product.compareAtPriceMinor, product.currency)}
            </span>
          ) : null}
          {discount ? <span className="text-xs font-bold text-berry">-{discount}%</span> : null}
        </div>

        {product.availableSizes.length > 1 ? (
          <div
            className="mt-2 flex flex-wrap items-center gap-1.5"
            aria-label={`Available sizes: ${product.availableSizes.join(", ")}`}
          >
            {product.availableSizes.map((size) => (
              <span
                key={size}
                className={cn(
                  "inline-flex h-6 min-w-6 items-center justify-center rounded-lg px-1.5 text-[11px] font-bold",
                  product.variant?.name === size
                    ? "bg-forest text-lime"
                    : "bg-cream text-ink/70",
                )}
              >
                {size}
              </span>
            ))}
            {product.variant && product.variant.name !== "Default" ? (
              <span className="text-[11px] text-muted">Size {product.variant.name} selected</span>
            ) : null}
          </div>
        ) : product.variant && product.variant.name !== "Default" ? (
          <p className="mt-1.5 text-[11px] font-medium text-muted">
            Size {product.variant.name} · {product.variant.available} in stock
          </p>
        ) : null}

        {reasons.length > 0 || !product.purchasable ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {!product.purchasable ? (
              <span className="rounded-md bg-sand px-2 py-0.5 text-[10px] font-semibold text-ink/70">
                Not for sale
              </span>
            ) : null}
            {reasons.map((reason) => (
              <span
                key={reason}
                className="rounded-md bg-cream px-2 py-0.5 text-[10px] font-semibold text-moss"
              >
                {reason}
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canAdd ? (
            <button
              type="button"
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending}
              className={cn(
                buttonStyles({
                  variant: added ? "primary" : "accent",
                  size: "sm",
                  className: "h-9 px-3.5 text-xs",
                }),
              )}
            >
              {mutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : added ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {mutation.isPending ? "Adding..." : added ? "Added to bag" : addLabel}
            </button>
          ) : null}
          <Link
            href={product.href}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold text-moss transition-colors hover:bg-cream"
          >
            View details
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}

function PolicyCard({ policy, index }: { policy: AssistantPolicy; index: number }) {
  return (
    <Link
      href={policy.href}
      className={cn(
        "group flex min-w-0 items-start gap-3 rounded-2xl border p-3.5 transition-colors",
        index === 0
          ? "border-forest/25 bg-[#fbfdf7] hover:border-forest/50"
          : "border-[#e6e1d6] bg-white hover:border-moss/40",
      )}
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream text-moss">
        <FileText className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-moss">
          {policy.category}
        </span>
        <span className="mt-0.5 block text-sm font-bold leading-snug text-ink">
          {policy.title}
          {policy.heading ? (
            <span className="font-semibold text-ink/70"> · {policy.heading}</span>
          ) : null}
        </span>
        <span className="mt-1 line-clamp-3 block text-xs leading-5 text-muted">
          {policy.excerpt}
        </span>
        <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-moss group-hover:text-forest">
          Read this section
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

function OrderCard({ order }: { order: AssistantOrder }) {
  const itemText = order.items
    .slice(0, 3)
    .map((item) => {
      const variant =
        item.variantName && item.variantName !== "Default" ? ` (${item.variantName})` : "";
      return `${item.name}${variant} ×${item.quantity}`;
    })
    .join(", ");
  const more = order.items.length > 3 ? ` +${order.items.length - 3} more` : "";

  return (
    <div className="min-w-0 rounded-2xl border border-[#e6e1d6] bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-moss">
            <Package className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-bold tracking-[-0.01em] text-ink">{order.orderNumber}</p>
            <p className="text-[11px] text-muted">
              Placed {formatOrderDate(order.createdAt)} · {order.itemCount}{" "}
              {order.itemCount === 1 ? "item" : "items"}
            </p>
          </div>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-[11px] font-bold",
            orderStatusClasses(order.status),
          )}
        >
          {order.statusLabel}
        </span>
      </div>
      <p className="mt-2.5 text-sm font-extrabold tracking-[-0.02em] text-ink">
        {formatMinor(order.totalMinor, order.currency)}
        {order.paymentStatus ? (
          <span className="ml-2 text-xs font-medium text-muted">{order.paymentStatus}</span>
        ) : null}
      </p>
      {itemText ? (
        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
          {itemText}
          {more}
        </p>
      ) : null}
      <Link
        href={order.href}
        className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-moss hover:text-forest"
      >
        Open in your account
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

function ResponseActions({ actions }: { actions: AssistantAction[] }) {
  const visible = actions.filter(
    (action) =>
      action.type !== "add_to_cart" &&
      action.type !== "open_product" &&
      (action.href || action.query),
  );
  if (visible.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {visible.map((action) => {
        const href = action.href ?? `/products?q=${encodeURIComponent(action.query ?? "")}`;
        const classes = buttonStyles({
          variant: action.primary ? "primary" : "secondary",
          size: "sm",
          className: cn(
            "h-auto min-h-9 max-w-full shrink whitespace-normal py-2 text-left text-xs leading-5",
            !action.primary && "border border-[#e6e1d6] bg-white hover:bg-cream",
          ),
        });
        return (
          <Link key={`${action.type}-${action.label}`} href={href} className={classes}>
            {actionIcon(action.type)}
            {action.label}
          </Link>
        );
      })}
    </div>
  );
}

function GroundingBadges({ response }: { response: AssistantResponse }) {
  const badges: { icon: React.ReactNode; label: string }[] = [];
  if (response.products.length > 0) {
    badges.push({
      icon: <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />,
      label: "Live catalog data",
    });
  }
  if (response.policies.length > 0) {
    badges.push({
      icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
      label: "ShopGrade policy documents",
    });
  }
  if (response.orders.length > 0) {
    badges.push({
      icon: <UserRound className="h-3.5 w-3.5" aria-hidden="true" />,
      label: "Your account orders",
    });
  }
  if (response.toolCalls && response.toolCalls.length > 0) {
    const names = [...new Set(response.toolCalls.map((call) => call.name))];
    badges.push({
      icon: <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />,
      label: `Grade tools: ${names.join(", ")}`,
    });
  }
  if (response.aiGenerated) {
    badges.push({
      icon: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />,
      label: "AI-assisted wording, grounded facts",
    });
  }
  if (badges.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#f0ece2] pt-2.5 text-[11px] font-medium text-muted">
      {badges.map((badge) => (
        <span key={badge.label} className="inline-flex items-center gap-1">
          {badge.icon}
          {badge.label}
        </span>
      ))}
    </div>
  );
}

function AssistantBubble({
  message,
  isLatest,
  disabled,
  compact,
  onSuggestion,
}: {
  message: ThreadMessage;
  isLatest: boolean;
  disabled: boolean;
  compact: boolean;
  onSuggestion: (text: string) => void;
}) {
  const response = message.response;

  return (
    <div className="flex min-w-0 gap-2.5">
      <span
        className={cn(
          "mt-0.5 h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest text-lime",
          compact ? "hidden" : "hidden sm:inline-flex",
        )}
        aria-hidden="true"
      >
        <GradeAvatar size={32} />
      </span>
      <div className="min-w-0 max-w-full flex-1 rounded-[24px] rounded-tl-lg border border-[#e6e1d6] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(20,32,26,0.03)]">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-moss">
          Grade · ShopGrade Concierge
        </p>

        {message.failed ? (
          <p className="mt-1.5 flex items-start gap-2 text-sm leading-6 text-ink/90">
            <AlertCircle className="mt-1 h-4 w-4 shrink-0 text-berry" aria-hidden="true" />
            <span>{message.content}</span>
          </p>
        ) : (
          <div className="mt-1.5 space-y-2 text-sm leading-6 text-ink/90">
            {message.content.split(/\n{2,}/).map((paragraph, index) => (
              <p key={index} className="whitespace-pre-line break-words">
                {paragraph}
              </p>
            ))}
          </div>
        )}

        {response && response.products.length > 0 ? (
          <div className="mt-3 grid grid-cols-1 gap-2.5">
            {response.products.map((product, index) => (
              <AssistantProductRow key={product.id} product={product} index={index} />
            ))}
          </div>
        ) : null}

        {response && response.policies.length > 0 ? (
          <div className="mt-3 grid grid-cols-1 gap-2">
            {response.policies.map((policy, index) => (
              <PolicyCard key={`${policy.slug}-${policy.heading ?? ""}`} policy={policy} index={index} />
            ))}
          </div>
        ) : null}

        {response && response.orders.length > 0 ? (
          <div className="mt-3 grid grid-cols-1 gap-2">
            {response.orders.map((order) => (
              <OrderCard key={order.id} order={order} />
            ))}
          </div>
        ) : null}

        {response ? <ResponseActions actions={response.actions} /> : null}
        {response ? <GroundingBadges response={response} /> : null}

        {response && isLatest && response.suggestions.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {response.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={disabled}
                onClick={() => onSuggestion(suggestion)}
                className="max-w-full whitespace-normal break-words rounded-full border border-[#dcd6c8] bg-white px-3 py-1.5 text-left text-xs font-semibold leading-5 text-moss transition-colors hover:border-moss hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50"
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function thinkingLabel(prompt: string): string {
  const text = prompt.toLowerCase();
  if (/where.*order|order status|track/.test(text)) return "Checking order status…";
  if (/order|buy|checkout/.test(text)) return "Placing your order…";
  if (/ship|deliver|pincode/.test(text)) return "Estimating shipping…";
  if (/policy|return|refund/.test(text)) return "Checking policies…";
  return "Searching catalog…";
}

function TypingBubble({ compact, prompt = "" }: { compact: boolean; prompt?: string }) {
  return (
    <div className="flex min-w-0 gap-2.5" role="status" aria-live="polite">
      <span
        className={cn(
          "mt-0.5 h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest text-lime",
          compact ? "hidden" : "hidden sm:inline-flex",
        )}
        aria-hidden="true"
      >
        <GradeAvatar size={32} />
      </span>
      <div className="inline-flex items-center gap-2 rounded-[24px] rounded-tl-lg border border-[#e6e1d6] bg-white px-4 py-3 text-xs font-medium text-muted">
        <span className="flex items-center gap-1" aria-hidden="true">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-moss [animation-delay:-0.2s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-moss [animation-delay:-0.1s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-moss" />
        </span>
        {thinkingLabel(prompt)}
      </div>
    </div>
  );
}

function EmptyState({
  mode,
  disabled,
  onPick,
}: {
  mode: "page" | "widget";
  disabled: boolean;
  onPick: (prompt: string) => void;
}) {
  const prompts = mode === "widget" ? STARTER_PROMPTS.slice(0, 3) : STARTER_PROMPTS;
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-1 py-5 text-center sm:py-8">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-forest text-lime">
        <GradeAvatar size={64} />
      </span>
      <h2 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.035em] text-ink">
        Hi, I&apos;m Grade. What can I help you find?
      </h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-muted">
        I&apos;m the ShopGrade Concierge. Ask in English or Hinglish for anything in our
        2,000-product catalog — fashion, electronics, grocery, furniture, home, beauty and
        more — plus delivery estimates, policy answers or a demo order. I can check your
        real orders when you are signed in.
      </p>
      <div className="mt-5 flex w-full flex-col gap-2">
        {prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={disabled}
            onClick={() => onPick(prompt)}
            className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[#e6e1d6] bg-white px-4 py-3 text-left text-sm font-semibold text-ink transition-colors hover:border-moss/40 hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{prompt}</span>
            <ArrowRight
              className="h-4 w-4 shrink-0 text-moss transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      <p className="mt-4 inline-flex items-center gap-1.5 text-[11px] leading-4 text-muted">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Grounded in the live catalog, shipping rules, policies and your account orders. Grade never asks for OTPs, UPI PINs or card details.
      </p>
    </div>
  );
}

export interface AssistantChatProps {
  initialQuery?: string;
  mode?: "page" | "widget";
  onClose?: () => void;
  className?: string;
}

export function AssistantChat({
  initialQuery,
  mode = "page",
  onClose,
  className,
}: AssistantChatProps) {
  const inputId = useId();
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const messagesRef = useRef<ThreadMessage[]>([]);
  const conversationIdRef = useRef<string | undefined>(undefined);
  const loadingRef = useRef(false);
  const initialSentRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Restore the thread for this browser tab so the page and widget share context.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          conversationId?: unknown;
          messages?: unknown;
        };
        if (typeof parsed.conversationId === "string") {
          conversationIdRef.current = parsed.conversationId;
          setConversationId(parsed.conversationId);
        }
        if (Array.isArray(parsed.messages)) {
          const restored = parsed.messages
            .filter(isStoredMessage)
            .slice(-MAX_STORED_MESSAGES);
          messagesRef.current = restored;
          setMessages(restored);
        }
      }
    } catch {
      // Corrupt or unavailable session storage simply starts a fresh thread.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const persistable = messages
        .filter((message) => !message.failed)
        .slice(-MAX_STORED_MESSAGES);
      if (persistable.length === 0) {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ conversationId: conversationIdRef.current, messages: persistable }),
        );
      }
    } catch {
      // Storage may be blocked or full; the chat still works in memory.
    }
  }, [hydrated, messages, conversationId]);

  const scrollToLatest = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({
      top: element.scrollHeight,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, []);

  useEffect(() => {
    scrollToLatest();
  }, [messages, loading, scrollToLatest]);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim().replace(/\s+/g, " ").slice(0, 1000);
    if (!text || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    const current = messagesRef.current;
    const history: AssistantHistoryMessage[] = current
      .filter((message) => !message.failed)
      .slice(-MAX_HISTORY_MESSAGES)
      .map((message) => ({
        role: message.role,
        content: message.content.slice(0, 2000),
      }));

    const userMessage: ThreadMessage = { id: createMessageId(), role: "user", content: text };
    const nextMessages = [...current, userMessage];
    messagesRef.current = nextMessages;
    setMessages(nextMessages);

    try {
      const requestAgent = () =>
        apiFetch<AssistantResponse>("/api/agent", {
          method: "POST",
          json: {
            message: text,
            ...(conversationIdRef.current ? { conversationId: conversationIdRef.current } : {}),
            history,
          },
        });
      let response: AssistantResponse;
      try {
        response = await requestAgent();
      } catch (error) {
        const status = (error as { status?: number }).status;
        // An expired token or a browser that switched accounts should recover
        // cleanly: drop the stale token and continue as a fresh, verified
        // conversation instead of stranding the thread.
        if (status === 403 && conversationIdRef.current) {
          conversationIdRef.current = undefined;
          setConversationId(undefined);
          response = await requestAgent();
        } else {
          throw error;
        }
      }
      if (response.conversationId) {
        conversationIdRef.current = response.conversationId;
        setConversationId(response.conversationId);
      }
      const assistantMessage: ThreadMessage = {
        id: createMessageId(),
        role: "assistant",
        content: response.reply,
        response,
      };
      const withReply = [...messagesRef.current, assistantMessage];
      messagesRef.current = withReply;
      setMessages(withReply);
    } catch (error) {
      const detail =
        error instanceof Error && error.message ? ` (${error.message})` : "";
      const failure: ThreadMessage = {
        id: createMessageId(),
        role: "assistant",
        content: `I couldn't reach Grade just now${detail}. Please try again in a moment.`,
        failed: true,
      };
      const withFailure = [...messagesRef.current, failure];
      messagesRef.current = withFailure;
      setMessages(withFailure);
    } finally {
      loadingRef.current = false;
      setLoading(false);
      window.setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || initialSentRef.current) return;
    const query = initialQuery?.trim();
    if (!query) return;
    initialSentRef.current = true;
    void send(query);
  }, [hydrated, initialQuery, send]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(input);
    }
  }

  function handleInputChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    setInput(event.target.value);
    const element = event.target;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }

  function clearConversation() {
    messagesRef.current = [];
    conversationIdRef.current = undefined;
    setMessages([]);
    setConversationId(undefined);
    setInput("");
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    textareaRef.current?.focus();
  }

  const showClear = messages.length > 0 || loading;

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-hidden bg-white",
        mode === "widget"
          ? "h-full"
          : "h-[min(760px,calc(100dvh-120px))] min-h-[540px] rounded-[28px] border border-[#e6e1d6] shadow-[0_1px_2px_rgba(20,32,26,0.04)]",
        className,
      )}
    >
      {mode === "widget" ? (
        <div className="flex items-center gap-3 bg-forest px-4 py-3.5 text-cream">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime text-ink">
            <GradeLogo size={24} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-base font-extrabold leading-tight tracking-[-0.03em] text-white">
              Grade
            </p>
            <p className="text-[11px] text-cream/70">ShopGrade Concierge · catalog, delivery, orders</p>
          </div>
          <Link
            href="/assistant"
            aria-label="Open full-page Grade chat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cream transition-colors hover:bg-white/20"
            onClick={onClose}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
          <button
            type="button"
            aria-label="Close Grade"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cream transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {mode === "page" && showClear ? (
        <div className="flex items-center justify-between gap-3 border-b border-[#eee9de] bg-white px-4 py-2.5 sm:px-5">
          <p className="inline-flex items-center gap-2 text-xs font-semibold text-moss">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full rounded-full bg-moss/40" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-moss" />
            </span>
            Conversation saved for this tab
          </p>
          <button
            type="button"
            onClick={clearConversation}
            className="rounded-full px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-cream hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            New conversation
          </button>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="Conversation with Grade, the ShopGrade Concierge"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-[#faf8f2] px-3.5 py-4 sm:px-5"
      >
        {messages.length === 0 && !loading ? (
          <EmptyState
            mode={mode}
            disabled={loading}
            onPick={(prompt) => void send(prompt)}
          />
        ) : null}

        {messages.map((message, index) =>
          message.role === "user" ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[88%] break-words rounded-[24px] rounded-br-lg bg-forest px-4 py-2.5 text-sm leading-6 text-white">
                <span className="sr-only">You: </span>
                {message.content}
              </div>
            </div>
          ) : (
            <AssistantBubble
              key={message.id}
              message={message}
              isLatest={index === messages.length - 1}
              disabled={loading}
              compact={mode === "widget"}
              onSuggestion={(text) => void send(text)}
            />
          ),
        )}

        {loading ? <TypingBubble compact={mode === "widget"} prompt={[...messages].reverse().find((message) => message.role === "user")?.content ?? ""} /> : null}
      </div>

      {mode === "widget" && messages.length > 0 ? (
        <div className="flex items-center justify-between border-t border-[#eee9de] bg-white px-4 py-1.5">
          <Link
            href="/assistant"
            onClick={onClose}
            className="text-[11px] font-semibold text-moss hover:text-forest"
          >
            Open full-page Grade chat
          </Link>
          <button
            type="button"
            onClick={clearConversation}
            className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted hover:bg-cream hover:text-ink"
          >
            New chat
          </button>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="border-t border-[#e6e1d6] bg-white p-3 sm:p-4">
        <div className="flex items-end gap-2 rounded-[24px] border border-[#dcd6c8] bg-cream/60 p-1.5 transition-colors focus-within:border-forest focus-within:bg-white focus-within:ring-2 focus-within:ring-forest/15">
          <label htmlFor={inputId} className="sr-only">
            Message Grade, the ShopGrade Concierge
          </label>
          <textarea
            id={inputId}
            ref={textareaRef}
            rows={1}
            value={input}
            maxLength={1000}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder="Ask Grade about any product, delivery, a demo order or your order status..."
            className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-sm leading-6 text-ink placeholder:text-muted/80 focus:outline-none"
            autoComplete="off"
            enterKeyHint="send"
          />
          <button
            type="submit"
            aria-label="Send message"
            disabled={!input.trim() || loading}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-forest text-lime transition-colors hover:bg-moss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2">
          <p className="text-[11px] leading-4 text-muted">
            Grounded answers from ShopGrade data. Never share OTPs, UPI PINs or card details.
          </p>
          <p className="hidden text-[11px] text-muted/80 sm:block">Enter to send</p>
        </div>
      </form>
    </div>
  );
}
