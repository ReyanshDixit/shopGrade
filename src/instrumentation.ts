export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { initObservability } = await import("@/lib/observability/otel");
    await initObservability();
  } catch (error) {
    console.warn(
      "Observability failed to initialise:",
      error instanceof Error ? error.message : String(error),
    );
  }
}
