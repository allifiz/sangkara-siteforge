export function waitForEventWrite(pending: Promise<void>, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(new Error("Event persistence interrupted"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    void pending
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
