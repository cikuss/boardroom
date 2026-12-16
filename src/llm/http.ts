import { RunnerError } from './runner.js';

const REQUEST_TIMEOUT_MS = 120_000;

export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new RunnerError(`Request to ${url} failed`, { cause: error });
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new RunnerError(
      `Request to ${url} failed with ${response.status}: ${detail.slice(0, 300)}`,
    );
  }
  return response.json();
}
