import type { IncomingMessage, ServerResponse } from "node:http";

export interface StateFile {
  revision: number;
  tasks: Record<string, Record<string, unknown>>;
}

export interface StateOp {
  reset?: boolean;
  tasks: Record<string, unknown>;
}

export interface StateStore {
  read(): Promise<StateFile>;
  apply(ops: StateOp[]): Promise<StateFile>;
}

export const STATE_FILE: string;
export class StateError extends Error {
  status: number;
}
export function validateTasks(tasks: unknown): StateFile["tasks"];
export function createStateStore(file?: string): StateStore;
export function createStateHandler(
  store?: StateStore,
): (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
