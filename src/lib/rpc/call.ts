import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import type { Database } from "@/types/database";
import { parseRpcResult, reportRpcSystemError, SYSTEM_FAILURE, type RpcOutcome } from "./result";

type Functions = Database["public"]["Functions"];
export type RpcName = keyof Functions;
export type RpcArgs<N extends RpcName> = Functions[N]["Args"];
export type Db = SupabaseClient<Database>;

// 모든 RPC 호출이 지나는 한 곳. 예외(네트워크 등)도 시스템 오류로 바꾼다.
export async function callRpc<N extends RpcName, T>(
  client: Db,
  name: N,
  args: RpcArgs<N>,
  okSchema: z.ZodType<T>,
): Promise<RpcOutcome<T>> {
  try {
    const response = await client.rpc(name, args);
    return parseRpcResult(name, response, okSchema);
  } catch (cause) {
    reportRpcSystemError(name, cause instanceof Error ? cause.name : "thrown");
    return SYSTEM_FAILURE;
  }
}

// {ok} 형태가 아니라 행 배열을 반환하는 읽기 RPC(get_slot_social_links, list_my_blocks).
export async function callRowsRpc<N extends RpcName, T>(
  client: Db,
  name: N,
  args: RpcArgs<N>,
  rowsSchema: z.ZodType<T>,
): Promise<RpcOutcome<T>> {
  try {
    const { data, error } = await client.rpc(name, args);
    if (error) return parseRpcResult(name, { data, error }, rowsSchema);
    const parsed = rowsSchema.safeParse(data);
    if (parsed.success) return { ok: true, data: parsed.data };
    reportRpcSystemError(name, "response did not match the row schema");
  } catch (cause) {
    reportRpcSystemError(name, cause instanceof Error ? cause.name : "thrown");
  }
  return SYSTEM_FAILURE;
}
