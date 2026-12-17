import { invoke, type InvokeArgs } from "@tauri-apps/api/core";

/**
 * Invokes a Tauri command and retries briefly if Tauri state registration in `setup()`
 * has not finished yet when the webview mounts.
 */
export async function invokeWithStateRetry<T>(
  cmd: string,
  args?: InvokeArgs,
  maxRetries = 10,
  delayMs = 150
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await invoke<T>(cmd, args);
    } catch (err) {
      const msg = String(err);
      if (attempt < maxRetries && /state not managed/i.test(msg)) {
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
}
