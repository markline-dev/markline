// Types for scripts/asyncapi-core.mjs, which lib/asyncapi.ts and build-search import.
import type { AsyncChannel, AsyncDoc, Perspective } from "../lib/asyncapi";

export function normalizeAsyncApi(input: unknown, opts?: { perspective?: Perspective; hideExtensions?: readonly string[] }): AsyncDoc;

export type Resource = { name: string; paths: string[] };
export function attachChannels(
  channels: AsyncChannel[],
  resources: Resource[],
  /** A channel tag → the resource it files under (after `api.tags`), or null when hidden. */
  resourceOfTag?: (tag: string) => string | null,
): { byResource: Map<string, AsyncChannel[]>; rest: AsyncChannel[]; hidden: AsyncChannel[] };

export const WEBSOCKETS_TAG: "WebSockets";
export function joinUrl(server: string, address: string): string;
export function readYaml(text: string): { value?: unknown; error?: string };
export function hideChannelFields(c: AsyncChannel, exts: readonly string[]): AsyncChannel;
export function readAsyncApiFile(
  file: string,
  opts?: { perspective?: Perspective; showDeprecated?: boolean; hideExtensions?: readonly string[] },
): { channels: AsyncChannel[]; tags?: DeclaredTag[]; tagGroups?: unknown[]; warnings: string[] } | null;

/** A tag an AsyncAPI document declares (2.x `tags`, 3.0 `info.tags`). */
export type DeclaredTag = { name: string; description?: string; displayName?: string; hidden?: boolean };
