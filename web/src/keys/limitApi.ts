// web/src/keys/limitApi.ts - the key search's time limit (GET / PUT /api/setup/keys/limit), one per
// workspace: Suggest keys, Auto and both Profiles stop at it and list what they found by then.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";

export type KeyLimit = { seconds: number; default: number; min: number; max: number };
export const LIMIT_KEY = ["keys", "limit"] as const;

export const useKeyLimit = () => useQuery({ queryKey: LIMIT_KEY, queryFn: () => api.get<KeyLimit>("/api/setup/keys/limit") });

export function useSetKeyLimit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (seconds: number) => api.send<KeyLimit>("PUT", "/api/setup/keys/limit", { seconds }),
    onSuccess: (d) => qc.setQueryData(LIMIT_KEY, d),
  });
}
