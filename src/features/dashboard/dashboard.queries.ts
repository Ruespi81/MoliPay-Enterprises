import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { STALE } from "@/app/query-client";
import { privateScope } from "@/shared/lib/query-scope";
import { getClientSummary } from "./dashboard.supabase";
import type { DateRange } from "./dashboard.types";

export const dashboardKeys = {
  summary: (userId: string, legajo: string, range: DateRange) =>
    [
      ...privateScope(userId),
      legajo,
      "dashboard",
      "summary",
      range.start.toISOString(),
      range.end.toISOString(),
    ] as const,
};

export const dashboardQueries = {
  summary: (userId: string, legajo: string, range: DateRange) =>
    queryOptions({
      placeholderData: keepPreviousData,
      queryKey: dashboardKeys.summary(userId, legajo, range),
      queryFn: ({ signal }) => getClientSummary(range, { signal }),
      staleTime: STALE.short,
    }),
};
