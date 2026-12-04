// Types for scripts/asyncapi-build.mjs, which build-search and lib/openapi.ts import.
import type { AsyncChannel } from "../lib/asyncapi";

/** What an AsyncAPI document adds to the reference's plan. */
export type ChannelExtras = {
  pages: string[];
  groups?: unknown[];
  known: string[];
  labels: Record<string, string>;
  /** Descriptions for the pages only channels make (a declared tag's). */
  descriptions?: Record<string, string>;
  warnings?: string[];
};

export function asyncApiFile(dir: string, api: unknown): string;
export function missingFileWarnings(dir: string, api: unknown): string[];
export function isStandIn(spec: unknown): boolean;
export function readApiSpec(dir: string, api: unknown): unknown | null;
export function channelExtras(
  dir: string,
  spec: unknown,
  api: unknown,
): {
  read: { channels: AsyncChannel[]; tags?: { name: string; description?: string; displayName?: string; hidden?: boolean }[]; tagGroups?: unknown[]; warnings: string[] } | null;
  /** Each page's channels, in the order placeChannels() gives them. */
  placed: Map<string, AsyncChannel[]>;
  extras: ChannelExtras;
};
export type ChannelPage = {
  channel: AsyncChannel;
  page: { name: string; slug: string; title: string; section: string | null };
  /** Its id on that page, and `/api-reference/<page>#<id>`. */
  id: string;
  url: string;
};
export function channelPages(dir: string, spec: unknown, api: unknown): ChannelPage[];
export function channelRecords(
  dir: string,
  spec: unknown,
  api: unknown,
  toPlainText?: (s: string) => string,
): { url: string; title: string; content: string; meta: string }[];
/** Example lines llms-full.txt shows before cutting. */
export const LLMS_EXAMPLE_LINES: number;
/** Items a list in llms-full.txt shows before "And N more on the page." */
export const LLMS_FIELDS: number;
/** Message names listed for a channel llms-full.txt's budget ran out in. */
export const LLMS_NAMES: number;
/** Bytes of llms-full.txt's channel section printed in full; later channels are links only. */
export const LLMS_CHANNEL_BUDGET: number;
export function channelLlms(
  dir: string,
  spec: unknown,
  api: unknown,
  abs?: (url: string) => string,
  /** For tests: the section's budget in bytes (LLMS_CHANNEL_BUDGET by default). */
  limits?: { budget: number },
): { index: string; full: string };
export function asyncApiReport(
  dir: string,
  spec: unknown,
  api: unknown,
): { warnings: string[]; pages: { name: string; slug: string; title: string; section: string | null }[] };
